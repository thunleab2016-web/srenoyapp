import express from 'express';
import fs from 'fs';
import http from 'node:http';
import path from 'path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomBytes } from 'node:crypto';
import {
  loadDb,
  loadDbForYear,
  saveDb,
  saveDbForYear,
  flushLocalDiskWrites,
  runWithAcademicYear,
  getCurrentAcademicYear,
  getAcademicYearSummaries,
  copyDataBetweenAcademicYears,
  registerOnDbSavedListener,
  hydrateYearFromCloudSnapshot,
  mergeParsedWithSeedDefaults,
  getExistingLocalYears,
  createRecoveryBackup,
  clearOldBackups,
  listRecoveryBackups,
  loadRecoveryBackupById,
  buildUserSession,
  syncInforRecordToEmployee,
  computeMonthlyPersonalSummary,
  computeDailyAdminSummary,
  computeStudentScopeStats,
  getCambodiaDayOfWeek,
  getTodayYMD,
  getNowHHMMSS,
  getNowDateTime,
  haversineMeters,
  timeToMins,
  normalizeName,
  parseClassList,
  normalizeHomeroomClassCode,
  getTeacherTeachingClasses,
} from './server/store.ts';
import {
  getVapidPublicKey,
  savePushSubscription,
  removePushSubscription,
  getPushSubscriptionCountForUser,
  sendWebPushToRecipients,
  sendWebPushToUser,
} from './server/push.ts';
import {
  cleanKhmerText,
  getAttachedCsvInfo,
  importAttachedV52Csv,
  importMasterRows,
  parseCsvToMasterRows,
} from './server/masterImport.ts';
import { importInforSheetRows, parseInforSheetText } from './server/inforImport.ts';
import { importStudentSheetRows, parseStudentTsvText } from './server/studentImport.ts';
import {
  discoverTabsFromStudentLink,
  extractGidFromUrl,
  startStudentSheetBackgroundPoller,
  syncStaffLiveSheetForYear,
  syncStudentLiveSheetForYear,
  validateStudentSheetUrl,
} from './server/studentSheetSync.ts';
import {
  suggestPeriodMappingsForTabs,
  syncExamTabsFromLink,
} from './server/examSheetSync.ts';
import { computeSecSchoolAutoData } from './server/secSchoolAutoFill.ts';
import { CURATED_DIGITAL_BOOKS, DIGITAL_LIBRARY_PORTALS } from './src/utils/digitalLibraryPortals.ts';
import { ASSIGNABLE_SYSTEM_FEATURES, normalizeRoleName } from './src/utils/rolePermissions.ts';
import {
  getPoorCardPool,
  importMjjExcelRows,
  syncPoorCardStudentsToScholarship,
  syncScholarshipStudentsFromInfor,
} from './server/scholarshipHelper.ts';
import {
  formatCambodiaAddress,
  hasAnyAddressPart,
  parseCambodiaAddress,
  sanitizeStructuredAddress,
} from './src/utils/cambodiaAddress.ts';
import { inspectIdPhotoWithGemini } from './server/idPhotoAi.ts';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import {
  assessEnrollmentFaceWithGemini,
  checkBiometricRateLimit,
  clearBiometricFailures,
  consumeFaceLivenessChallenge,
  consumeWebAuthnChallenge,
  createFaceLivenessChallenge,
  createWebAuthnChallenge,
  findPasskeyOwner,
  getOrCreateUserBiometricProfile,
  hydrateBiometricsFromSql,
  issueAuthSessionToken,
  loadBiometricsStore,
  parseValidatedImageDataUrl,
  recordBiometricFailure,
  resolveWebAuthnContext,
  saveBiometricsStore,
  toPasskeySummaries,
  verifyAuthSessionToken,
  verifyFaceLoginWithGemini,
} from './server/biometrics.ts';
import {
  TEACHER_SELF_EVAL_81_MAX_SCORE,
  TEACHER_SELF_EVAL_89_MAX_SCORE,
  computeTeacherSelf89Summary,
  findMatching89SelfEvalForMonths,
  parseYmdYearMonth,
} from './src/utils/staffMonthlySelfInspection.ts';
import {
  TI_89_NON_HOMEROOM_MAX_SCORE,
  TI_89_TOTAL_SCORE,
  isHomeroomTeacherFromEmp,
} from './src/utils/inspectionTool89.ts';
import {
  fetchSafeSignatureImageFromLink,
  sanitizeSignatureDataOrUrl,
} from './server/signatureFetch.ts';
import type {
  AttendanceRecord,
  BiometricKind,
  Employee,
  InforRecord,
  LeaveRecord,
  LeaveSettings,
  LinkFieldEntry,
  MasterImportRowInput,
  MissionRecord,
  StudentRecord,
  StudentLiveSheetConfig,
  StaffReport,
  SuggestionRecord,
  UsageLogRecord,
  WeeklyActivityItem,
} from './src/types.ts';
import { normalizeGenderValue } from './src/utils/khmer.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { isSqlConfigured } from './src/db/index.ts';
import {
  createSavedReportRangeForUser,
  deleteSavedReportRangeByUid,
  getSnapshotUpdatedAtFromSql,
  listSavedReportRangesByUid,
  loadAllSnapshotsFromSql,
  loadLatestSnapshotFromSql,
  loadYearSnapshotFromSql,
  persistSnapshotToSql,
  persistYearSnapshotToSql,
} from './src/db/repository.ts';
import { DEFAULT_ACADEMIC_YEAR, type AcademicYear } from './src/utils/academicYear.ts';

const isProduction =
  process.env.NODE_ENV === 'production' ||
  Boolean(process.env.VERCEL) ||
  (process.env.NODE_ENV !== 'development' &&
    process.env.npm_lifecycle_event !== 'dev' &&
    (process.env.npm_lifecycle_event === 'start' || Boolean(process.env.K_SERVICE)));

function resolvePort(): number {
  const portFlagIdx = process.argv.indexOf('--port');
  if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
    const argPort = Number(process.argv[portFlagIdx + 1]);
    if (Number.isFinite(argPort) && argPort > 0) return argPort;
  }
  const eqFlag = process.argv.find((arg) => arg.startsWith('--port='));
  if (eqFlag) {
    const argPort = Number(eqFlag.slice('--port='.length));
    if (Number.isFinite(argPort) && argPort > 0) return argPort;
  }
  return Number(process.env.PORT) || 3000;
}

const PORT = resolvePort();

function calcDaysInclusive(start: string, end: string): number {
  if (!start || !end) return 1;
  if (start === end) return 1; // v6: 1 session/same-day = 1 day
  const d1 = new Date(`${start}T00:00:00`);
  const d2 = new Date(`${end}T00:00:00`);
  const diff = Math.round((d2.getTime() - d1.getTime()) / 86400000);
  return diff >= 0 ? diff + 1 : 1;
}

function calcLeaveDays(start: string, returnDate: string): number {
  if (!start || !returnDate) return 1;
  if (start === returnDate) return 1; // v6: same-day session (ពេលព្រឹក/ពេលរសៀល/ពេញមួយថ្ងៃ) = 1 day
  const d1 = new Date(`${start}T00:00:00`);
  const d2 = new Date(`${returnDate}T00:00:00`);
  const diff = Math.round((d2.getTime() - d1.getTime()) / 86400000);
  return diff >= 1 ? diff : 1; // returnDate is the return-to-work date
}

function effectiveLeaveEndYMD(start: string, returnDate: string): string {
  if (!returnDate || returnDate <= start) return start;
  const d = new Date(`${returnDate}T12:00:00`);
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function extractQrTokenServer(raw: unknown): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    if (/^https?:\/\//i.test(s) || s.includes('?qr=') || s.includes('&qr=')) {
      const url = new URL(s.startsWith('http') ? s : `https://local.app/${s.replace(/^\//, '')}`);
      const q = url.searchParams.get('qr');
      if (q && q.trim()) return q.trim();
    }
  } catch {
    // fallback to raw
  }
  return s;
}

function createAppWithLifecycle() {
  const app = express();
  app.get('/healthz', (_req, res) => {
    res.status(200).json({ ok: true });
  });
  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true });
  });
  app.use(express.json({ limit: '20mb' }));
  app.use(express.urlencoded({ extended: true, limit: '20mb' }));
  function decodeHeaderActor(raw: unknown): string {
    const str = String(raw || '').trim();
    if (!str) return '';
    try {
      return decodeURIComponent(str)
        .replace(/[\u0000-\u001F\u007F]/g, '')
        .trim()
        .slice(0, 120);
    } catch {
      return str
        .replace(/[\u0000-\u001F\u007F]/g, '')
        .trim()
        .slice(0, 120);
    }
  }

  function describeApiOperation(
    method: string,
    cleanPath: string,
    body: Record<string, any>,
    headerActor = ''
  ): { module: string; actor: string; summary: string } {
    const p = cleanPath.toLowerCase();
    let module = 'ប្រព័ន្ធទូទៅ';
    if (p.startsWith('/api/attendance')) module = 'វត្តមានបុគ្គលិក';
    else if (p.startsWith('/api/leaves')) module = 'ច្បាប់ឈប់សម្រាក';
    else if (p.startsWith('/api/missions')) module = 'បេសកកម្ម';
    else if (p.startsWith('/api/requests')) module = 'សំណើថវិកា-សម្ភារៈ';
    else if (p.startsWith('/api/reports')) module = 'របាយការណ៍បុគ្គលិក';
    else if (p.startsWith('/api/suggestions')) module = 'មតិកែលម្អ';
    else if (p.startsWith('/api/meetings')) module = 'កិច្ចប្រជុំ';
    else if (p.startsWith('/api/infor')) module = 'ព័ត៌មានបុគ្គលិក (INFOR)';
    else if (p.startsWith('/api/timetable') || p.startsWith('/api/schedule')) module = 'កាលវិភាគបង្រៀន';
    else if (p.startsWith('/api/homeroom')) module = 'គ្រូបន្ទុកថ្នាក់-សិស្ស';
    else if (p.startsWith('/api/scholarship') || p.startsWith('/api/mjj')) module = 'អាហារូបករណ៍ មជជ';
    else if (p.startsWith('/api/sec-school')) module = 'SEC School';
    else if (
      p.startsWith('/api/tech-inspect') ||
      p.startsWith('/api/inspections') ||
      p.startsWith('/api/directives')
    )
      module = 'អធិការកិច្ច-ដីកា';
    else if (p.startsWith('/api/library')) module = 'បណ្ណាល័យ';
    else if (p.startsWith('/api/notifications')) module = 'សេចក្ដីជូនដំណឹង';
    else if (p.startsWith('/api/settings') || p.startsWith('/api/holidays')) module = 'ការកំណត់ប្រព័ន្ធ';
    else if (p.startsWith('/api/master-data')) module = 'ទិន្នន័យមេ (Master Data)';
    else if (p.startsWith('/api/sheets-archive')) module = 'Google Sheets ឃ្លាំងមេ';
    else if (p.startsWith('/api/academic-years')) module = 'ឆ្នាំសិក្សា';
    else if (p.startsWith('/api/auth/')) module = 'សុវត្ថិភាពគណនី (ជីវមាត្រ)';

    const actor =
      String(
        body?.actor ||
          body?.userName ||
          body?.empName ||
          body?.employee ||
          body?.staffName ||
          body?.requesterName ||
          body?.reporterName ||
          body?.senderName ||
          body?.studentName ||
          body?.handledBy ||
          body?.reviewedBy ||
          body?.approver ||
          body?.createdBy ||
          body?.updatedBy ||
          headerActor ||
          (body?.isAdmin ? 'Admin' : 'អ្នកប្រើប្រាស់')
      )
        .trim()
        .slice(0, 120) || 'អ្នកប្រើប្រាស់';

    const hint = String(
      body?.title ||
        body?.missionName ||
        body?.itemName ||
        body?.leaveType ||
        body?.bookTitle ||
        body?.bookCode ||
        body?.studentName ||
        body?.nameKh ||
        body?.className ||
        body?.status ||
        body?.action ||
        body?.type ||
        ''
    ).trim();

    const actionVerb =
      method === 'DELETE'
        ? 'លុបទិន្នន័យ'
        : method === 'PUT' || method === 'PATCH'
        ? 'កែប្រែទិន្នន័យ'
        : 'កត់ត្រា/ធ្វើបច្ចុប្បន្នភាព';

    let summary = hint
      ? `${actionVerb}: ${hint.slice(0, 90)}`
      : `${actionVerb} (${cleanPath.replace('/api/', '')})`;

    if (p === '/api/settings' && method === 'POST') {
      summary = 'កែប្រែការកំណត់ប្រព័ន្ធ (QR ទីតាំង / អង្គភាព / ថ្ងៃឈប់សម្រាក / ច្បាប់)';
    } else if (p === '/api/master-data/settings' && method === 'POST') {
      summary = 'កែប្រែការកំណត់ Master Data ប្រព័ន្ធ';
    }

    return { module, actor, summary };
  }

  // ---------------- DURABLE CLOUD SQL WRITE-THROUGH & STARTUP HYDRATION ----------------
  const requestDirtyYearsStore = new AsyncLocalStorage<Set<AcademicYear>>();
  type CloudYearQueueState = {
    running: Promise<void> | null;
    pendingDb: import('./src/types').DatabaseSchema | null;
    lastPersistedAt: number;
    lastError: string | null;
  };
  const cloudPersistQueueByYear = new Map<AcademicYear, CloudYearQueueState>();

  function getOrCreateYearQueue(year: AcademicYear): CloudYearQueueState {
    let st = cloudPersistQueueByYear.get(year);
    if (!st) {
      st = { running: null, pendingDb: null, lastPersistedAt: 0, lastError: null };
      cloudPersistQueueByYear.set(year, st);
    }
    return st;
  }

 const lastSqlUpdatedAtMsByYear = new Map<AcademicYear, number>();
  const lastSqlCheckAtMsByYear = new Map<AcademicYear, number>();
  const sqlRefreshInFlightByYear = new Map<AcademicYear, Promise<void>>();

  async function syncYearFromCloudIfStale(
    year: AcademicYear,
    forceCheck = false
  ): Promise<void> {
    if (!process.env.VERCEL || !isSqlConfigured()) return;
    const nowMs = Date.now();
    const lastCheck = lastSqlCheckAtMsByYear.get(year) || 0;
    if (!forceCheck && nowMs - lastCheck < 1500) return;

    const existing = sqlRefreshInFlightByYear.get(year);
    if (existing) {
      await existing;
      return;
    }

    const job = (async () => {
      try {
        lastSqlCheckAtMsByYear.set(year, Date.now());
        const cloudUpdatedAt = await getSnapshotUpdatedAtFromSql(year);
        if (!cloudUpdatedAt) return;
        const cloudMs = cloudUpdatedAt.getTime();
        const knownMs = lastSqlUpdatedAtMsByYear.get(year) || 0;
        if (cloudMs > knownMs) {
          const snap = await loadYearSnapshotFromSql(year);
          if (snap?.payload) {
            hydrateYearFromCloudSnapshot(year, snap.payload, snap.updatedAt);
            lastSqlUpdatedAtMsByYear.set(year, snap.updatedAt.getTime());
          }
        }
      } catch (err) {
        console.warn(`[CloudSQL] Freshness sync warning (${year}):`, err);
      } finally {
        sqlRefreshInFlightByYear.delete(year);
      }
    })();

    sqlRefreshInFlightByYear.set(year, job);
    await job;
  }

  async function persistYearWithRetry(
    year: AcademicYear,
    snapshot: import('./src/types').DatabaseSchema
  ): Promise<Date | null> {
    const retryDelays = [0, 800, 2000, 4500];
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < retryDelays.length; attempt++) {
      if (retryDelays[attempt] > 0) {
        await new Promise((r) => setTimeout(r, retryDelays[attempt]));
      }
      try {
        return await persistYearSnapshotToSql(year, snapshot);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr;
  }

  function queueCloudSqlPersist(
    year: AcademicYear,
    db: import('./src/types').DatabaseSchema,
    options: { skipHydrationWait?: boolean } = {}
  ): Promise<void> {
    if (!isSqlConfigured()) return Promise.resolve();
    const st = getOrCreateYearQueue(year);
    st.pendingDb = db;

    if (!st.running) {
      st.running = (async () => {
        try {
          if (!options.skipHydrationWait && !cloudHydrationDone) {
            await ensureCloudSqlHydrated(8000);
          }
          if (!process.env.VERCEL) {
            await new Promise((r) => setTimeout(r, 60));
          }
          while (st.pendingDb) {
            const nextSnapshot = st.pendingDb;
            st.pendingDb = null;
            try {
              const savedAt = await persistYearWithRetry(year, nextSnapshot);
              if (savedAt instanceof Date) {
                lastSqlUpdatedAtMsByYear.set(year, savedAt.getTime());
              }
              st.lastPersistedAt = Date.now();
              st.lastError = null;
            } catch (err: any) {
              st.lastError = String(err?.message || 'Cloud SQL write failed');
              console.error(`[CloudSQL] Durable persist failed for ${year}:`, err);
            }
          }
        } finally {
          st.running = null;
          if (st.pendingDb) {
            const leftover = st.pendingDb;
            st.pendingDb = null;
            void queueCloudSqlPersist(year, leftover, options);
          }
        }
      })();
    }
    return st.running;
  }
  async function awaitCloudSqlYears(years: Iterable<AcademicYear>, timeoutMs = 6000): Promise<void> {
    if (!isSqlConfigured()) return;
    const promises: Promise<void>[] = [];
    for (const year of years) {
      const st = cloudPersistQueueByYear.get(year);
      if (st?.running) promises.push(st.running);
    }
    if (promises.length === 0) return;
    await Promise.race([
      Promise.allSettled(promises),
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  }

  const auditFlushTimers = new Map<AcademicYear, ReturnType<typeof setTimeout>>();

  function scheduleAuditFlush(year: AcademicYear): void {
    const existing = auditFlushTimers.get(year);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      auditFlushTimers.delete(year);
      try {
        saveDbForYear(year, loadDbForYear(year));
      } catch {
        // Ignore audit flush failure
      }
    }, 2500);
    timer.unref?.();
    auditFlushTimers.set(year, timer);
  }

  async function flushAllCloudSqlWrites(timeoutMs = 10000): Promise<void> {
    for (const [year, timer] of auditFlushTimers.entries()) {
      clearTimeout(timer);
      auditFlushTimers.delete(year);
      try {
        saveDbForYear(year, loadDbForYear(year));
      } catch {
        // Ignore shutdown audit flush failure
      }
    }
    if (!isSqlConfigured()) return;
    const active = Array.from(cloudPersistQueueByYear.keys());
    await awaitCloudSqlYears(active, timeoutMs);
  }

  let cloudHydrationDone = false;
  let cloudHydrationGateReleased = false;
  let cloudHydrationPromise: Promise<void> = Promise.resolve();

  async function hydrateAllYearsFromCloudSql(): Promise<void> {
    if (!isSqlConfigured()) {
      cloudHydrationDone = true;
      cloudHydrationGateReleased = true;
      return;
    }
    const retryDelays = [0, 1200, 3000];
    let snapshots: Awaited<ReturnType<typeof loadAllSnapshotsFromSql>> | null = null;
    for (let attempt = 0; attempt < retryDelays.length; attempt++) {
      if (retryDelays[attempt] > 0) {
        await new Promise((r) => setTimeout(r, retryDelays[attempt]));
      }
      try {
        snapshots = await loadAllSnapshotsFromSql();
        break;
      } catch (err) {
        cloudHydrationGateReleased = true;
        console.warn(`[CloudSQL] Startup hydration attempt ${attempt + 1} failed:`, err);
      }
    }

    if (snapshots) {
      const cloudYears = new Set<AcademicYear>();
     for (const snap of snapshots) {
        cloudYears.add(snap.year);
        const result = hydrateYearFromCloudSnapshot(snap.year, snap.payload, snap.updatedAt);
        lastSqlUpdatedAtMsByYear.set(snap.year, snap.updatedAt.getTime());
        if (result.applied) {
          console.log(
            `[CloudSQL] Restored durable snapshot for academic year ${snap.year} (updated ${snap.updatedAt.toISOString()})`
          );
        } else if (result.localNewer) {
          console.log(`[CloudSQL] Local data newer for ${snap.year}; syncing up to Cloud SQL`);
          void queueCloudSqlPersist(snap.year, result.db, { skipHydrationWait: true });
        }
      }

      // Ensure any initialized local year not yet stored in Cloud SQL is pushed immediately
      for (const localYear of getExistingLocalYears()) {
        if (!cloudYears.has(localYear)) {
          const localDb = loadDbForYear(localYear);
          void queueCloudSqlPersist(localYear, localDb, { skipHydrationWait: true });
        }
      }
    } else {
      console.warn('[CloudSQL] Could not hydrate from Cloud SQL during startup; using local cache');
    }
    cloudHydrationGateReleased = true;
    await hydrateBiometricsFromSql();
    cloudHydrationDone = true;
  }

  async function ensureCloudSqlHydrated(timeoutMs = 3500): Promise<void> {
    if (cloudHydrationDone || cloudHydrationGateReleased) return;
    await Promise.race([
      cloudHydrationPromise,
      new Promise<void>((resolve) =>
        setTimeout(() => {
          cloudHydrationGateReleased = true;
          resolve();
        }, timeoutMs)
      ),
    ]);
  }

  // Register immediate Cloud SQL write-through listener for ALL academic years
  registerOnDbSavedListener((savedDb, targetYear) => {
    requestDirtyYearsStore.getStore()?.add(targetYear);
    void queueCloudSqlPersist(targetYear, savedDb);
  });

  let cloudHydrationStarted = false;
  const startCloudHydrationIfNeeded = () => {
    if (cloudHydrationStarted) return;
    cloudHydrationStarted = true;
    cloudHydrationPromise = hydrateAllYearsFromCloudSql();
  };
  if (process.env.VERCEL) {
    startCloudHydrationIfNeeded();
  }

  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    const cleanPath = (req.originalUrl || req.url || '').split('?')[0];
    const proceed = () => {
      const yearHeader = String(
        req.headers['x-academic-year'] || req.query.academicYear || ''
      ).trim();
      const headerActor = decodeHeaderActor(req.headers['x-actor-name']);
      const dirtyYears = new Set<AcademicYear>();

      requestDirtyYearsStore.run(dirtyYears, () => {
        runWithAcademicYear(yearHeader, () => {
          const method = req.method.toUpperCase();
          const isMutation =
            method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';

          // Durable Cloud SQL writes run asynchronously in the background queue & flush on shutdown;
          // only block the HTTP response on critical bulk restore/copy or explicit ?sync=1 requests.
          const requireSyncCommit =
            Boolean(process.env.VERCEL) ||
            req.query.sync === '1' ||
            cleanPath === '/api/admin/restore' ||
            cleanPath === '/api/academic-years/copy';
          if (isMutation && isSqlConfigured() && requireSyncCommit) {
            const origJson = res.json.bind(res);
            res.json = ((body: any) => {
              if (dirtyYears.size > 0) {
                void awaitCloudSqlYears(dirtyYears, 6000).finally(() => {
                  origJson(body);
                });
                return res;
              }
              return origJson(body);
            }) as typeof res.json;
          }

          const shouldAudit =
            isMutation &&
            !cleanPath.startsWith('/api/usage-logs') &&
            !cleanPath.startsWith('/api/sheets-archive/config') &&
            !cleanPath.startsWith('/api/sheets-archive/auto-sync-now') &&
            !cleanPath.startsWith('/api/library/digital-visit') &&
            !cleanPath.startsWith('/api/push') &&
            !cleanPath.startsWith('/api/login') &&
            !cleanPath.startsWith('/api/auth/biometric/login') &&
            !cleanPath.startsWith('/api/auth/face/login') &&
            !cleanPath.startsWith('/api/auth/face/challenge') &&
            !cleanPath.startsWith('/api/auth/session/') &&
            !cleanPath.startsWith('/api/auth/logout') &&
            !cleanPath.startsWith('/api/notifications/read') &&
            !cleanPath.startsWith('/api/ai/') &&
            !cleanPath.startsWith('/api/homeroom/live-sheet/poll') &&
            !cleanPath.startsWith('/api/health');

          if (shouldAudit) {
            const bodySnapshot = req.body && typeof req.body === 'object' ? { ...req.body } : {};
            res.on('finish', () => {
              if (res.statusCode < 200 || res.statusCode >= 400) return;
              try {
                runWithAcademicYear(yearHeader, () => {
                  const targetYear = getCurrentAcademicYear();
                  const db = loadDbForYear(targetYear);
                  if (!Array.isArray(db.operationLogs)) db.operationLogs = [];
                  const { module, actor, summary } = describeApiOperation(
                    method,
                    cleanPath,
                    bodySnapshot,
                    headerActor
                  );
                  db.operationLogs.unshift({
                    id: `OP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    timestamp: getNowDateTime(),
                    module,
                    method,
                    path: cleanPath,
                    actor,
                    summary,
                  });
                  if (db.operationLogs.length > 2000) {
                    db.operationLogs = db.operationLogs.slice(0, 2000);
                  }
                  scheduleAuditFlush(targetYear);
                });
              } catch {
                // Audit failure must never interrupt API responses
              }
            });
          }
          next();
        });
      });
    };

    const isSessionProbeWithoutToken =
      cleanPath === '/api/auth/session/me' && !verifyAuthSessionToken(resolveSessionTokenFromRequest(req));

    const runWithFreshness = () => {
      if (
        process.env.VERCEL &&
        isSqlConfigured() &&
        cleanPath !== '/api/health' &&
        cleanPath !== '/healthz' &&
        cleanPath !== '/api/proxy/image' &&
        !cleanPath.startsWith('/api/usage-logs') &&
        !isSessionProbeWithoutToken
      ) {
        const yearHdr = String(
          req.headers['x-academic-year'] || req.query.academicYear || ''
        ).trim();
        const targetYear = runWithAcademicYear(yearHdr, () => getCurrentAcademicYear());
        const m = req.method.toUpperCase();
        const isMut = m === 'POST' || m === 'PUT' || m === 'PATCH' || m === 'DELETE';
        void syncYearFromCloudIfStale(targetYear, isMut || cleanPath === '/api/init').finally(proceed);
      } else {
        proceed();
      }
    };

    if (
      cleanPath === '/api/health' ||
      cleanPath === '/healthz' ||
      cloudHydrationDone ||
      cloudHydrationGateReleased ||
      isSessionProbeWithoutToken
    ) {
      runWithFreshness();
    } else {
      startCloudHydrationIfNeeded();
      void ensureCloudSqlHydrated(3500).finally(runWithFreshness);
    }
  });

  function escapeTelegramHtml(raw: unknown): string {
    return String(raw ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function validateOutboundWebhookUrl(rawUrl: string): { valid: boolean; url?: string; reason?: string } {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) {
      return { valid: false, reason: 'មិនទាន់បានកំណត់តំណ Webhook URL ទេ!' };
    }
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return { valid: false, reason: 'ទម្រង់តំណ Webhook URL មិនត្រឹមត្រូវ!' };
    }
    if (parsed.protocol !== 'https:') {
      return { valid: false, reason: 'តំណ Webhook ត្រូវតែប្រើ https:// ប៉ុណ្ណោះ!' };
    }
    if (parsed.username || parsed.password) {
      return { valid: false, reason: 'មិនអនុញ្ញាតឱ្យភ្ជាប់ username/password ក្នុងតំណ Webhook ទេ!' };
    }
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80') ||
      host.startsWith('::ffff:127.') ||
      host.startsWith('::ffff:10.') ||
      host.startsWith('::ffff:192.168.') ||
      host.startsWith('::ffff:169.254.')
    ) {
      return { valid: false, reason: 'តំណ Webhook មិនអនុញ្ញាតឱ្យចង្អុលទៅអាសយដ្ឋានបណ្ដាញផ្ទៃក្នុង (Private/Localhost) ទេ!' };
    }
    const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4Match) {
      const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
      const isPrivateOrReserved =
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 100 && b >= 64 && b <= 127);
      if (isPrivateOrReserved) {
        return { valid: false, reason: 'តំណ Webhook មិនអនុញ្ញាតឱ្យប្រើ Private/Metadata IP ទេ!' };
      }
    }
    return { valid: true, url: parsed.toString() };
  }

  async function dispatchTelegramAdminAlert(params: {
    event:
      | 'LATE_ATTENDANCE'
      | 'NEW_LEAVE_REQUEST'
      | 'TEST'
      | 'LIBRARY_OVERDUE'
      | 'PARENT_ALERT'
      | 'SCHOOL_ANNOUNCEMENT';
    textHtml: string;
    data: Record<string, unknown>;
    forceTest?: boolean;
    overrideWebhookUrl?: string;
    overrideChatId?: string;
    academicYear?: string;
  }): Promise<{ ok: boolean; message: string; sentAt?: string }> {
    const db = loadDb();
    const settings = db.settings;
    if (!params.forceTest && !settings.telegramEnabled) {
      return { ok: false, message: 'ការជូនដំណឹង Telegram ត្រូវបានបិទ' };
    }

    const webhookCandidate = String(
      params.overrideWebhookUrl ?? settings.telegramWebhookUrl ?? process.env.TELEGRAM_WEBHOOK_URL ?? ''
    ).trim();
    const chatId = String(
      params.overrideChatId ?? settings.telegramChatId ?? process.env.TELEGRAM_CHAT_ID ?? ''
    ).trim();
    const envBotToken = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
    const sentAt = getNowDateTime();
    const orgName = settings.orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ';

    let targetUrl = '';
    let payloadBody: Record<string, unknown>;

    if (webhookCandidate) {
      const check = validateOutboundWebhookUrl(webhookCandidate);
      if (!check.valid || !check.url) {
        return { ok: false, message: check.reason || 'តំណ Webhook មិនត្រឹមត្រូវ!' };
      }
      targetUrl = check.url;
      payloadBody = {
        event: params.event,
        orgName,
        timestamp: sentAt,
        ...(chatId ? { chat_id: chatId } : {}),
        parse_mode: 'HTML',
        text: params.textHtml,
        data: params.data,
      };
    } else if (envBotToken && chatId) {
      targetUrl = `https://api.telegram.org/bot${envBotToken}/sendMessage`;
      payloadBody = {
        chat_id: chatId,
        text: params.textHtml,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      };
    } else {
      return {
        ok: false,
        message: 'សូមបញ្ចូលតំណ HTTPS Webhook URL ជាមុនសិន មុនពេលផ្ញើសារជូនដំណឹង Telegram!',
      };
    }

    try {
      const resp = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadBody),
        redirect: 'manual',
        signal: AbortSignal.timeout(7000),
      });

      const ok = resp.status >= 200 && resp.status < 400;
      const statusText = ok
        ? params.forceTest
          ? 'ជោគជ័យ (សាកល្បង)'
          : 'បានផ្ញើជោគជ័យ'
        : `HTTP ${resp.status}`;

      try {
        runWithAcademicYear(params.academicYear || '', () => {
          const freshDb = loadDb();
          freshDb.settings.telegramLastSentAt = sentAt;
          freshDb.settings.telegramLastStatus = statusText;
          saveDb(freshDb);
        });
      } catch {
        // Non-fatal metadata update
      }

      if (!ok) {
        return {
          ok: false,
          message: `Webhook ឆ្លើយតបមិនជោគជ័យ (HTTP ${resp.status})! សូមពិនិត្យតំណ Webhook ឡើងវិញ។`,
        };
      }
      return {
        ok: true,
        message: 'បានផ្ញើសារជូនដំណឹងទៅ Telegram Webhook ជោគជ័យ!',
        sentAt,
      };
    } catch (err: any) {
      const errMsg = err?.name === 'TimeoutError' ? 'ការតភ្ជាប់ Webhook អស់ពេល (Timeout)' : 'មិនអាចតភ្ជាប់ទៅ Webhook បានទេ';
      try {
        runWithAcademicYear(params.academicYear || '', () => {
          const freshDb = loadDb();
          freshDb.settings.telegramLastSentAt = sentAt;
          freshDb.settings.telegramLastStatus = errMsg;
          saveDb(freshDb);
        });
      } catch {
        // ignore
      }
      return { ok: false, message: `${errMsg}! សូមពិនិត្យតំណ Webhook និងការតភ្ជាប់អ៊ីនធឺណិត។` };
    }
  }

  // (/healthz and /api/health are registered at the top of createAppWithLifecycle)

  // ---------------- AUTH & INIT ----------------
  app.get('/api/init', (_req, res) => {
    const db = loadDb();
    const today = getTodayYMD();
    const staffList = db.employees.map((e) => {
      const onLeaveToday = db.leaveHistory.find(
        (l) =>
          normalizeName(l.employee) === normalizeName(e.nameKh) &&
          l.status === 'APPROVED' &&
          (l.returnDate && l.returnDate > l.startDate
            ? today >= l.startDate && today < l.returnDate
            : today === l.startDate)
      );
      const onMissionToday = db.missions.find(
        (m) =>
          normalizeName(m.employee) === normalizeName(e.nameKh) &&
          m.fromDate <= today &&
          m.toDate >= today
      );
      return {
        ...e,
        password: '', // Never leak passwords to client bootstrap
        onLeaveToday: onLeaveToday || null,
        onMissionToday: onMissionToday || null,
      };
    });

    const todayMeetings = db.meetings.filter((m) => m.date === today);
    const { masterPass: _mp, telegramToken: _tt, ...safeSettings } = db.settings;
    const publicAnnouncements = db.notifications
      .filter((n) => n.targetUser === 'ALL' && n.type !== 'MISSION')
      .slice(0, 20);
    const todayHoliday = (db.holidays || []).find((h) => h.startsWith(today)) || '';
    const studentStats = computeStudentScopeStats(db, true, []);
    const activeMissions = db.missions
      .filter((m) => (m.toDate || m.fromDate) >= today)
      .sort((a, b) => (a.fromDate || '').localeCompare(b.fromDate || ''))
      .slice(0, 25);

    // Compute current Monday..Sunday week range in Cambodia time
    const [tY, tM, tD] = today.split('-').map(Number);
    const todayUtc = new Date(Date.UTC(tY, (tM || 1) - 1, tD || 1));
    const dow = todayUtc.getUTCDay(); // 0=Sun..6=Sat
    const diffToMon = dow === 0 ? -6 : 1 - dow;
    const weekStartDate = new Date(todayUtc.getTime() + diffToMon * 86400000);
    const weekEndDate = new Date(weekStartDate.getTime() + 6 * 86400000);
    const fmtUtc = (d: Date) =>
      `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    const weekStartYmd = fmtUtc(weekStartDate);
    const weekEndYmd = fmtUtc(weekEndDate);
    const inWeek = (startYmd?: string, endYmd?: string) => {
      const s = String(startYmd || '').slice(0, 10);
      const e = String(endYmd || startYmd || '').slice(0, 10);
      if (!s) return false;
      return e >= weekStartYmd && s <= weekEndYmd;
    };

    const weeklyActivities: WeeklyActivityItem[] = [];
    for (const m of db.missions || []) {
      if (inWeek(m.fromDate, m.toDate)) {
        weeklyActivities.push({
          id: `wk-ms-${m.id}`,
          date: m.fromDate,
          endDate: m.toDate,
          timeLabel: m.sessionPeriod || 'បេសកកម្ម',
          category: 'MISSION',
          title: m.missionName || 'បេសកកម្ម',
          subtitle: m.employee,
          location: m.location,
        });
      }
    }
    for (const mt of db.meetings || []) {
      if (inWeek(mt.date, mt.date)) {
        weeklyActivities.push({
          id: `wk-mt-${mt.meetingId}`,
          date: mt.date,
          timeLabel: [mt.shift, mt.timeIn ? `${mt.timeIn}${mt.timeOut ? `-${mt.timeOut}` : ''}` : '']
            .filter(Boolean)
            .join(' · '),
          category: 'MEETING',
          title: mt.title,
          subtitle: mt.chairPerson ? `ដឹកនាំ៖ ${mt.chairPerson}` : mt.purpose || '',
          location: mt.locName,
        });
      }
    }
    for (const pl of db.inspectionPlans || []) {
      if (inWeek(pl.date, pl.date)) {
        weeklyActivities.push({
          id: `wk-pl-${pl.id}`,
          date: pl.date,
          timeLabel: pl.timeSlot || '',
          category: 'INSPECTION',
          title: `អធិការកិច្ច៖ ${pl.subject} (${pl.gradeClass})`,
          subtitle: `គ្រូ៖ ${pl.teacherName}`,
          participants: Array.isArray(pl.inspectors) ? pl.inspectors.join(', ') : '',
          location: pl.inspectGroup,
        });
      }
    }
    for (const ev of db.schoolEvents || []) {
      if (inWeek(ev.startDate, ev.endDate || ev.startDate)) {
        weeklyActivities.push({
          id: `wk-ev-${ev.id}`,
          date: ev.startDate,
          endDate: ev.endDate,
          category: ev.type === 'HOLIDAY' ? 'HOLIDAY' : ev.type === 'MEETING' ? 'MEETING' : 'EVENT',
          title: ev.title,
          subtitle: ev.description,
        });
      }
    }
    for (const hol of db.holidays || []) {
      const hDate = String(hol || '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(hDate) && inWeek(hDate, hDate)) {
        const label = String(hol).replace(/^\d{4}-\d{2}-\d{2}\s*[-–:]?\s*/, '').trim() || 'ថ្ងៃឈប់សម្រាក';
        weeklyActivities.push({
          id: `wk-hl-${hDate}`,
          date: hDate,
          category: 'HOLIDAY',
          title: label,
        });
      }
    }
    weeklyActivities.sort((a, b) => (a.date || '').localeCompare(b.date || ''));

    res.json({
      success: true,
      settings: safeSettings,
      orgInfo: db.settings.orgInfo,
      staffList,
      todayMeetings,
      activeMissions,
      weeklyActivities,
      weeklyRange: { start: weekStartYmd, end: weekEndYmd },
      leaveSettings: db.leaveSettings,
      holidays: db.holidays,
      todayHoliday,
      publicAnnouncements,
      studentStats,
      mapsApiKey: process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '',
    });
  });

  // Safe image proxy for Google Drive / external staff signatures & photos so html2canvas exports do not taint canvases
  const imageProxyCache = new Map<string, { contentType: string; buf: Buffer; ts: number }>();
  app.get('/api/proxy/image', async (req, res) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
      res.status(400).send('Invalid image URL');
      return;
    }
    const cached = imageProxyCache.get(rawUrl);
    if (cached && Date.now() - cached.ts < 30 * 60_000) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.send(cached.buf);
      return;
    }
    const fetched = await fetchSafeSignatureImageFromLink(rawUrl);
    if (!fetched.ok) {
      res.status(404).send(fetched.message || 'Image unavailable');
      return;
    }
    const base64Part = fetched.dataUrl.split(',')[1] || '';
    const buf = Buffer.from(base64Part, 'base64');
    if (imageProxyCache.size > 150) {
      const oldestKey = imageProxyCache.keys().next().value;
      if (oldestKey) imageProxyCache.delete(oldestKey);
    }
    imageProxyCache.set(rawUrl, { contentType: fetched.mimeType, buf, ts: Date.now() });
    res.setHeader('Content-Type', fetched.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.send(buf);
  });

  function isLeadershipUser(db: ReturnType<typeof loadDb>, userName: string): boolean {
    const norm = normalizeName(userName);
    if (!norm) return false;
    if (norm === 'admin') return true;
    if (norm.replace(/\s+/g, '') === 'ធន់លាប') return true;
    const emp = db.employees.find((e) => normalizeName(e.nameKh) === norm);
    if (!emp) return false;
    return /នាយក/.test(emp.duty || '');
  }

  function isFinanceOrLeadershipActor(db: ReturnType<typeof loadDb>, actorName: string): boolean {
    const norm = normalizeName(actorName);
    if (!norm) return false;
    if (norm === 'admin' || isLeadershipUser(db, actorName)) return true;
    const session = buildUserSession(db, actorName, false);
    if (session.isAdmin || session.allowedTabs?.includes('finance')) return true;
    const duty = String(session.duty || '');
    return /នាយក|គណនេយ្យ|បេឡា|ហិរញ្ញវត្ថុ|ហេរញ្ញិក/.test(duty);
  }

  function canApproveLeaveRecord(
    db: ReturnType<typeof loadDb>,
    approverName: string,
    applicantName: string
  ): { allowed: boolean; reason?: string } {
    const approverNorm = normalizeName(approverName);
    if (!approverNorm) {
      return { allowed: false, reason: '⛔ មិនស្គាល់អត្តសញ្ញាណអ្នកអនុម័ត!' };
    }
    if (approverNorm === 'admin') return { allowed: true };

    const approverSession = buildUserSession(db, approverName, false);
    if (!approverSession.isApprover) {
      return { allowed: false, reason: '⛔ គណនីរបស់អ្នកមិនមានសិទ្ធិអនុម័តពាក្យសុំច្បាប់ទេ!' };
    }

    const approverDuty = approverSession.duty || '';
    const approverIsDirector = /នាយក/.test(approverDuty) && !/នាយករង/.test(approverDuty);
    if (approverIsDirector) return { allowed: true };

    const applicantNorm = normalizeName(applicantName);
    const applicantEmp = db.employees.find((e) => normalizeName(e.nameKh) === applicantNorm);
    const applicantDuty = applicantEmp?.duty || '';
    const approverIsDeputy = /នាយករង/.test(approverDuty);

    if (approverNorm === applicantNorm) {
      return {
        allowed: false,
        reason: approverIsDeputy
          ? '⛔ នាយករងមិនអាចអនុម័តពាក្យសុំច្បាប់របស់ខ្លួនឯងបានទេ! មានតែ នាយក ឬ Admin ប៉ុណ្ណោះដែលអាចអនុម័តបាន។'
          : '⛔ អ្នកមិនអាចអនុម័តពាក្យសុំច្បាប់របស់ខ្លួនឯងបានទេ! សូមរង់ចាំ នាយក ឬ Admin អនុម័ត។',
      };
    }

    if (/នាយក/.test(applicantDuty) || applicantNorm.replace(/\s+/g, '') === 'ធន់លាប') {
      return {
        allowed: false,
        reason: '⛔ ពាក្យសុំច្បាប់របស់នាយក ឬនាយករង មានតែ នាយក ឬ Admin ប៉ុណ្ណោះដែលអាចអនុម័តបាន!',
      };
    }

    return { allowed: true };
  }

  app.post('/api/login', (req, res) => {
    const { username, password, deviceInfo, screenSize, lat, lon } = req.body || {};
    const db = loadDb();
    const u = (username || '').trim();
    const p = (password || '').trim();

    if (!u || !p) {
      res.status(400).json({ success: false, message: 'សូមបញ្ចូលឈ្មោះគណនី និងលេខសម្ងាត់!' });
      return;
    }

    const adminNames = (db.settings.adminNames || '')
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const isAdminName =
      normalizeName(u) === 'admin' || adminNames.some((a) => normalizeName(a) === normalizeName(u));

    const recordLoginUsageLog = (entry: import('./src/types').UsageLogRecord) => {
      const writeLog = () => {
        try {
          const latestDb = loadDb();
          latestDb.usageLogs.unshift(entry);
          if (latestDb.usageLogs.length > 500) latestDb.usageLogs = latestDb.usageLogs.slice(0, 500);
          saveDb(latestDb);
        } catch {
          // Non-fatal login audit write
        }
      };
      if (process.env.VERCEL) {
        writeLog();
      } else {
        setImmediate(writeLog);
      }
    };

    if (normalizeName(u) === 'admin') {
      if (p !== db.settings.masterPass) {
        res.status(401).json({ success: false, message: 'លេខសម្ងាត់ Admin មិនត្រឹមត្រូវ!' });
        return;
      }
      const session = buildUserSession(db, 'Admin', true);
      const authToken = issueAuthSessionToken(session.nameKh, Boolean(session.isAdmin));
      setBrowserSessionCookie(req, res, authToken);
      res.json({ success: true, user: session, authToken });
      recordLoginUsageLog({
        id: `LOG-${Date.now()}`,
        timestamp: `${getTodayYMD()} ${getNowHHMMSS()}`,
        userName: session.nameKh,
        userRole: 'Admin',
        feature: 'ចូលប្រព័ន្ធ',
        action: 'Login ចូលប្រព័ន្ធ (Admin)',
        locationText: lat != null && lon != null ? `${Number(lat).toFixed(4)}, ${Number(lon).toFixed(4)}` : 'មិនបានបើក GPS',
        lat: lat ?? null,
        lon: lon ?? null,
        deviceInfo: deviceInfo || 'Web Browser',
        screenSize: screenSize || '',
      });
      return;
    }

    const emp = db.employees.find((e) => normalizeName(e.nameKh) === normalizeName(u));
    if (!emp) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញគណនីបុគ្គលិកនេះទេ!' });
      return;
    }

    const masterPass = String(db.settings.masterPass || '').trim();
    const empPass = String(emp.password || '').trim();
    const isMasterPassLogin = Boolean(masterPass) && p === masterPass;
    const isPersonalPassLogin = Boolean(empPass) && p === empPass;

    if (emp.isDenied && !isMasterPassLogin) {
      res.status(403).json({ success: false, message: 'គណនីនេះត្រូវបានបិទជាបណ្ដោះអាសន្ន!' });
      return;
    }

    if (!isPersonalPassLogin && !isMasterPassLogin) {
      res.status(401).json({ success: false, message: 'លេខសម្ងាត់មិនត្រឹមត្រូវ!' });
      return;
    }

    const session = buildUserSession(db, emp.nameKh, false);
    const authToken = issueAuthSessionToken(session.nameKh, Boolean(session.isAdmin));
    setBrowserSessionCookie(req, res, authToken);
    res.json({ success: true, user: session, authToken });
    recordLoginUsageLog({
      id: `LOG-${Date.now()}`,
      timestamp: `${getTodayYMD()} ${getNowHHMMSS()}`,
      userName: session.nameKh,
      userRole: session.isSuperAdmin ? 'Admin' : session.duty || 'បុគ្គលិក',
      feature: 'ចូលប្រព័ន្ធ',
      action:
        isMasterPassLogin && !isPersonalPassLogin
          ? 'Login ចូលប្រព័ន្ធ (ដោយលេខសម្ងាត់រួម Admin)'
          : 'Login ចូលប្រព័ន្ធ',
      locationText: lat != null && lon != null ? `${Number(lat).toFixed(4)}, ${Number(lon).toFixed(4)}` : 'មិនបានបើក GPS',
      lat: lat ?? null,
      lon: lon ?? null,
      deviceInfo: deviceInfo || 'Web Browser',
      screenSize: screenSize || '',
    });
  });

  // ---------------- BIOMETRIC & FACIAL RECOGNITION AUTH ----------------
  const SESSION_COOKIE_NAME = 'sraenoy_session';

  function parseCookieValue(req: express.Request, name: string): string {
    const raw = String(req.headers.cookie || '');
    if (!raw) return '';
    for (const part of raw.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const k = part.slice(0, idx).trim();
      if (k === name) {
        try {
          return decodeURIComponent(part.slice(idx + 1).trim());
        } catch {
          return part.slice(idx + 1).trim();
        }
      }
    }
    return '';
  }

  function buildSessionCookieAttrs(req: express.Request): string {
    const isHttps =
      req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
    const isCrossSite = String(req.headers['sec-fetch-site'] || '').trim() === 'cross-site';
    if (isHttps) {
      return isCrossSite ? 'Path=/; HttpOnly; Secure; SameSite=None' : 'Path=/; HttpOnly; Secure; SameSite=Lax';
    }
    return 'Path=/; HttpOnly; SameSite=Lax';
  }

  function setBrowserSessionCookie(req: express.Request, res: express.Response, token: string): void {
    const attrs = buildSessionCookieAttrs(req);
    res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; ${attrs}`);
  }

  function clearBrowserSessionCookie(req: express.Request, res: express.Response): void {
    const attrs = buildSessionCookieAttrs(req);
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; ${attrs}`
    );
  }

  function resolveSessionTokenFromRequest(req: express.Request): string {
    const headerToken = String(req.headers['x-app-session'] || '').trim();
    if (headerToken) return headerToken;
    return parseCookieValue(req, SESSION_COOKIE_NAME);
  }

  function verifyAccountPasswordForBiometrics(
    db: import('./src/types').DatabaseSchema,
    targetUserName: string,
    rawPassword: string
  ): { ok: boolean; canonicalName: string; isAdmin: boolean; message?: string } {
    const cleanTarget = String(targetUserName || '').trim();
    const p = String(rawPassword || '').trim();
    if (!cleanTarget || !p) {
      return { ok: false, canonicalName: '', isAdmin: false, message: 'សូមបញ្ចូលលេខសម្ងាត់បច្ចុប្បន្ន!' };
    }
    if (normalizeName(cleanTarget) === 'admin') {
      if (p !== String(db.settings.masterPass || '').trim()) {
        return { ok: false, canonicalName: 'Admin', isAdmin: true, message: 'លេខសម្ងាត់ Admin មិនត្រឹមត្រូវ!' };
      }
      return { ok: true, canonicalName: 'Admin', isAdmin: true };
    }
    const emp = db.employees.find((e) => normalizeName(e.nameKh) === normalizeName(cleanTarget));
    if (!emp) {
      return { ok: false, canonicalName: '', isAdmin: false, message: 'រកមិនឃើញគណនីបុគ្គលិកនេះទេ!' };
    }
    if (emp.isDenied) {
      return { ok: false, canonicalName: emp.nameKh, isAdmin: false, message: 'គណនីនេះត្រូវបានបិទជាបណ្ដោះអាសន្ន!' };
    }
    const empPass = String(emp.password || '').trim();
    const masterPass = String(db.settings.masterPass || '').trim();
    if ((empPass && p === empPass) || (masterPass && p === masterPass)) {
      const session = buildUserSession(db, emp.nameKh, false);
      return { ok: true, canonicalName: emp.nameKh, isAdmin: Boolean(session.isAdmin) };
    }
    return { ok: false, canonicalName: emp.nameKh, isAdmin: false, message: 'លេខសម្ងាត់មិនត្រឹមត្រូវ!' };
  }

  function resolveVerifiedBiometricActor(
    req: express.Request,
    db: import('./src/types').DatabaseSchema,
    currentPassword?: string
  ):
    | { ok: true; userName: string; isAdmin: boolean; freshToken?: string }
    | { ok: false; status: number; message: string } {
    const sessionTokenRaw = resolveSessionTokenFromRequest(req);
    const tokenPayload = verifyAuthSessionToken(sessionTokenRaw);
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);

    if (tokenPayload) {
      if (
        headerActor &&
        normalizeName(headerActor) !== normalizeName(tokenPayload.userName)
      ) {
        return { ok: false, status: 403, message: 'សិទ្ធិគណនីមិនត្រូវគ្នាទេ!' };
      }
      if (normalizeName(tokenPayload.userName) === 'admin') {
        return { ok: true, userName: 'Admin', isAdmin: true };
      }
      const emp = db.employees.find(
        (e) => normalizeName(e.nameKh) === normalizeName(tokenPayload.userName)
      );
      if (!emp || emp.isDenied) {
        return { ok: false, status: 403, message: 'គណនីមិនមានសុពលភាព ឬត្រូវបានបិទ!' };
      }
      const s = buildUserSession(db, emp.nameKh, false);
      return { ok: true, userName: emp.nameKh, isAdmin: Boolean(s.isAdmin) };
    }

    const fallbackUser = headerActor || String(req.body?.userName || '').trim();
    if (!fallbackUser) {
      return { ok: false, status: 401, message: 'សូមចូលប្រើគណនីជាមុនសិន!' };
    }
    if (!currentPassword || !String(currentPassword).trim()) {
      return {
        ok: false,
        status: 401,
        message: 'សូមបញ្ជាក់លេខសម្ងាត់បច្ចុប្បន្នជាមុនសិន ដើម្បីកែប្រែសុវត្ថិភាពជីវមាត្រ!',
      };
    }
    const check = verifyAccountPasswordForBiometrics(db, fallbackUser, currentPassword);
    if (!check.ok) {
      return { ok: false, status: 401, message: check.message || 'លេខសម្ងាត់មិនត្រឹមត្រូវ!' };
    }
    return {
      ok: true,
      userName: check.canonicalName,
      isAdmin: check.isAdmin,
      freshToken: issueAuthSessionToken(check.canonicalName, check.isAdmin),
    };
  }

  function finalizeBiometricLoginSession(
    db: import('./src/types').DatabaseSchema,
    userName: string,
    methodLabel: string,
    meta: { deviceInfo?: string; screenSize?: string; lat?: unknown; lon?: unknown }
  ) {
    const isRootAdmin = normalizeName(userName) === 'admin';
    const session = buildUserSession(db, isRootAdmin ? 'Admin' : userName, isRootAdmin);
    const authToken = issueAuthSessionToken(session.nameKh, Boolean(session.isAdmin));
    const entry: import('./src/types').UsageLogRecord = {
      id: `LOG-${Date.now()}`,
      timestamp: `${getTodayYMD()} ${getNowHHMMSS()}`,
      userName: session.nameKh,
      userRole: session.isSuperAdmin ? 'Admin' : session.duty || 'បុគ្គលិក',
      feature: 'ចូលប្រព័ន្ធ',
      action: methodLabel,
      locationText:
        meta.lat != null && meta.lon != null
          ? `${Number(meta.lat).toFixed(4)}, ${Number(meta.lon).toFixed(4)}`
          : 'មិនបានបើក GPS',
      lat: (meta.lat as number | null | undefined) ?? null,
      lon: (meta.lon as number | null | undefined) ?? null,
      deviceInfo: String(meta.deviceInfo || 'Web Browser').slice(0, 120),
      screenSize: String(meta.screenSize || '').slice(0, 40),
    };
    const writeLog = () => {
      try {
        const latestDb = loadDb();
        latestDb.usageLogs.unshift(entry);
        if (latestDb.usageLogs.length > 500) latestDb.usageLogs = latestDb.usageLogs.slice(0, 500);
        saveDb(latestDb);
      } catch {
        // Non-fatal biometric audit write
      }
    };
    if (process.env.VERCEL) {
      writeLog();
    } else {
      setImmediate(writeLog);
    }
    return { session, authToken };
  }

  app.get('/api/auth/session/me', (req, res) => {
    const tokenPayload = verifyAuthSessionToken(resolveSessionTokenFromRequest(req));
    if (!tokenPayload) {
      res.json({ success: false });
      return;
    }
    const db = loadDb();
    const isRootAdmin = normalizeName(tokenPayload.userName) === 'admin';
    if (!isRootAdmin) {
      const emp = db.employees.find(
        (e) => normalizeName(e.nameKh) === normalizeName(tokenPayload.userName)
      );
      if (!emp || emp.isDenied) {
        clearBrowserSessionCookie(req, res);
        res.json({ success: false });
        return;
      }
      const session = buildUserSession(db, emp.nameKh, false);
      const authToken = issueAuthSessionToken(session.nameKh, Boolean(session.isAdmin));
      setBrowserSessionCookie(req, res, authToken);
      res.json({ success: true, user: session, authToken });
      return;
    }
    const session = buildUserSession(db, 'Admin', true);
    const authToken = issueAuthSessionToken(session.nameKh, Boolean(session.isAdmin));
    setBrowserSessionCookie(req, res, authToken);
    res.json({ success: true, user: session, authToken });
  });

  app.post('/api/auth/logout', (req, res) => {
    clearBrowserSessionCookie(req, res);
    res.json({ success: true });
  });

  app.post('/api/auth/session/verify-password', (req, res) => {
    const db = loadDb();
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);
    const targetUser = headerActor || String(req.body?.username || '').trim();
    const currentPassword = String(req.body?.currentPassword || '').trim();
    const check = verifyAccountPasswordForBiometrics(db, targetUser, currentPassword);
    if (!check.ok) {
      res.status(401).json({ success: false, message: check.message || 'លេខសម្ងាត់មិនត្រឹមត្រូវ!' });
      return;
    }
    const authToken = issueAuthSessionToken(check.canonicalName, check.isAdmin);
    setBrowserSessionCookie(req, res, authToken);
    res.json({ success: true, authToken, message: 'ផ្ទៀងផ្ទាត់សិទ្ធិសុវត្ថិភាពជោគជ័យ!' });
  });

  // ---------------- SELF-SERVICE PASSWORD CHANGE & SIGNATURE FROM LINK ----------------
  function resolveStrictSessionAccount(
    req: express.Request,
    db: import('./src/types').DatabaseSchema
  ):
    | { ok: true; canonicalName: string; isRootAdmin: boolean; emp?: import('./src/types').Employee }
    | { ok: false; status: number; message: string } {
    const tokenPayload = verifyAuthSessionToken(resolveSessionTokenFromRequest(req));
    if (!tokenPayload || !tokenPayload.userName) {
      return { ok: false, status: 401, message: 'សូមចូលប្រើគណនីជាមុនសិន!' };
    }
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);
    if (headerActor && normalizeName(headerActor) !== normalizeName(tokenPayload.userName)) {
      return { ok: false, status: 403, message: 'សិទ្ធិគណនីមិនត្រូវគ្នាទេ!' };
    }
    const isRootAdmin = normalizeName(tokenPayload.userName) === 'admin';
    if (isRootAdmin) {
      return { ok: true, canonicalName: 'Admin', isRootAdmin: true };
    }
    const emp = db.employees.find(
      (e) => normalizeName(e.nameKh) === normalizeName(tokenPayload.userName)
    );
    if (!emp || emp.isDenied) {
      return { ok: false, status: 403, message: 'គណនីមិនមានសុពលភាព ឬត្រូវបានបិទ!' };
    }
    return { ok: true, canonicalName: emp.nameKh, isRootAdmin: false, emp };
  }

  app.post('/api/auth/change-password', (req, res) => {
    const db = loadDb();
    const acct = resolveStrictSessionAccount(req, db);
    if (!acct.ok) {
      res.status(acct.status).json({ success: false, message: acct.message });
      return;
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const currentPassword = String(body.currentPassword ?? '').trim();
    const newPasswordRaw = String(body.newPassword ?? '')
      .replace(/[\u0000-\u001F\u007F]/g, '')
      .trim();

    if (!currentPassword) {
      res.status(400).json({ success: false, message: 'សូមបញ្ចូលលេខសម្ងាត់បច្ចុប្បន្ន!' });
      return;
    }
    if (newPasswordRaw.length < 4 || newPasswordRaw.length > 64) {
      res.status(400).json({
        success: false,
        message: 'លេខសម្ងាត់ថ្មីត្រូវមានប្រវែងចាប់ពី ៤ ដល់ ៦៤ តួអក្សរ!',
      });
      return;
    }
    if (newPasswordRaw === currentPassword) {
      res.status(400).json({
        success: false,
        message: 'លេខសម្ងាត់ថ្មីត្រូវតែខុសពីលេខសម្ងាត់បច្ចុប្បន្ន!',
      });
      return;
    }

    const masterPass = String(db.settings.masterPass || '').trim();
    if (acct.isRootAdmin) {
      if (currentPassword !== masterPass) {
        res.status(401).json({ success: false, message: 'លេខសម្ងាត់ Admin បច្ចុប្បន្នមិនត្រឹមត្រូវ!' });
        return;
      }
      db.settings.masterPass = newPasswordRaw;
    } else if (acct.emp) {
      const empPass = String(acct.emp.password || '').trim();
      const matchesPersonal = Boolean(empPass) && currentPassword === empPass;
      const matchesMasterWhenEmpty = !empPass && Boolean(masterPass) && currentPassword === masterPass;
      if (!matchesPersonal && !matchesMasterWhenEmpty) {
        res.status(401).json({ success: false, message: 'លេខសម្ងាត់បច្ចុប្បន្នមិនត្រឹមត្រូវ!' });
        return;
      }
      acct.emp.password = newPasswordRaw;
      const inforMatch = (db.inforRecords || []).find(
        (r) =>
          (acct.emp?.id && r.id === acct.emp.id) ||
          normalizeName(r.nameKh) === normalizeName(acct.canonicalName)
      );
      if (inforMatch) {
        if (!Array.isArray(inforMatch.values)) inforMatch.values = [];
        while (inforMatch.values.length < 27) inforMatch.values.push('');
        inforMatch.values[13] = newPasswordRaw;
      }
    }

    const session = buildUserSession(db, acct.canonicalName, acct.isRootAdmin);
    const authToken = issueAuthSessionToken(session.nameKh, Boolean(session.isAdmin));
    db.usageLogs.unshift({
      id: `LOG-${Date.now()}`,
      timestamp: `${getTodayYMD()} ${getNowHHMMSS()}`,
      userName: session.nameKh,
      userRole: session.isSuperAdmin ? 'Admin' : session.duty || 'បុគ្គលិក',
      feature: 'សុវត្ថិភាពគណនី',
      action: 'ប្ដូរលេខសម្ងាត់ផ្ទាល់ខ្លួន',
      locationText: '',
      lat: null,
      lon: null,
      deviceInfo: 'Web Browser',
      screenSize: '',
    });
    if (db.usageLogs.length > 500) db.usageLogs = db.usageLogs.slice(0, 500);
    saveDb(db);
    setBrowserSessionCookie(req, res, authToken);
    res.json({
      success: true,
      message: 'បានប្ដូរលេខសម្ងាត់ផ្ទាល់ខ្លួនជោគជ័យ!',
      authToken,
      user: session,
    });
  });

  app.post('/api/auth/profile/fetch-signature-link', async (req, res) => {
    const db = loadDb();
    const acct = resolveStrictSessionAccount(req, db);
    if (!acct.ok) {
      res.status(acct.status).json({ success: false, message: acct.message });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const urlInput = String(body.url || '').trim();
    const saveToProfile = Boolean(body.saveToProfile);

    const fetched = await fetchSafeSignatureImageFromLink(urlInput);
    if (!fetched.ok) {
      res.status(400).json({ success: false, message: fetched.message });
      return;
    }

    if (saveToProfile) {
      if (acct.emp) {
        acct.emp.signatureUrl = fetched.dataUrl;
        const inforMatch = (db.inforRecords || []).find(
          (r) =>
            (acct.emp?.id && r.id === acct.emp.id) ||
            normalizeName(r.nameKh) === normalizeName(acct.canonicalName)
        );
        if (inforMatch) {
          if (!Array.isArray(inforMatch.values)) inforMatch.values = [];
          while (inforMatch.values.length < 27) inforMatch.values.push('');
          inforMatch.values[26] = fetched.dataUrl;
        }
        saveDb(db);
      }
      const session = buildUserSession(db, acct.canonicalName, acct.isRootAdmin);
      res.json({
        success: true,
        message: 'បានទាញយក និងរក្សាទុកហត្ថលេខាពី Link ជោគជ័យ!',
        dataUrl: fetched.dataUrl,
        signatureUrl: fetched.dataUrl,
        user: session,
      });
      return;
    }

    res.json({
      success: true,
      message: 'បានទាញយករូបភាពហត្ថលេខាពី Link ជោគជ័យ!',
      dataUrl: fetched.dataUrl,
    });
  });

  app.post('/api/auth/profile/signature', (req, res) => {
    const db = loadDb();
    const acct = resolveStrictSessionAccount(req, db);
    if (!acct.ok) {
      res.status(acct.status).json({ success: false, message: acct.message });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const checked = sanitizeSignatureDataOrUrl(body.signatureUrl);
    if (!checked.ok) {
      res.status(400).json({ success: false, message: checked.message });
      return;
    }
    if (acct.emp) {
      acct.emp.signatureUrl = checked.value;
      const inforMatch = (db.inforRecords || []).find(
        (r) =>
          (acct.emp?.id && r.id === acct.emp.id) ||
          normalizeName(r.nameKh) === normalizeName(acct.canonicalName)
      );
      if (inforMatch) {
        if (!Array.isArray(inforMatch.values)) inforMatch.values = [];
        while (inforMatch.values.length < 27) inforMatch.values.push('');
        inforMatch.values[26] = checked.value;
      }
      saveDb(db);
    }
    const session = buildUserSession(db, acct.canonicalName, acct.isRootAdmin);
    res.json({
      success: true,
      message: checked.value
        ? 'បានរក្សាទុកហត្ថលេខាផ្ទាល់ខ្លួនជោគជ័យ!'
        : 'បានលុបហត្ថលេខាផ្ទាល់ខ្លួនរួចរាល់!',
      signatureUrl: checked.value,
      user: session,
    });
  });

  app.get('/api/auth/biometric/public-status', (req, res) => {
    const username = String(req.query.username || '').trim();
    if (!username) {
      res.json({
        success: true,
        hasPasskeys: false,
        passkeyCount: 0,
        hasFaceEnrolled: false,
        passkeyKinds: [],
        passkeyIdHashes: [],
        preferredKind: null,
      });
      return;
    }
    const store = loadBiometricsStore();
    const profile = store.users[normalizeName(username)];
    const passkeys = profile?.passkeys || [];
    const passkeyKinds = Array.from(new Set(passkeys.map((p) => p.biometricKind || 'fingerprint')));
    const passkeyIdHashes = passkeys.map((p) =>
      createHash('sha256').update(String(p.id || '')).digest('hex').slice(0, 16)
    );
    const preferredKind = passkeys[0]?.biometricKind || null;
    res.json({
      success: true,
      hasPasskeys: passkeys.length > 0,
      passkeyCount: passkeys.length,
      hasFaceEnrolled: Boolean(profile?.faceEnrollment?.enabled && profile.faceEnrollment.referenceImageDataUrl),
      passkeyKinds,
      passkeyIdHashes,
      preferredKind,
    });
  });

  app.get('/api/auth/biometric/me', (req, res) => {
    const tokenPayload = verifyAuthSessionToken(resolveSessionTokenFromRequest(req));
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);
    const actorName = tokenPayload?.userName || headerActor;
    if (!actorName) {
      res.status(401).json({ success: false, message: 'សូមចូលប្រើគណនីជាមុនសិន!' });
      return;
    }
    const store = loadBiometricsStore();
    const profile = store.users[normalizeName(actorName)];
    res.json({
      success: true,
      hasActiveSessionToken: Boolean(tokenPayload),
      passkeys: toPasskeySummaries(profile),
      faceEnrolled: Boolean(profile?.faceEnrollment?.enabled && profile.faceEnrollment.referenceImageDataUrl),
      faceEnrolledAt: profile?.faceEnrollment?.enrolledAt || '',
    });
  });

  app.post('/api/auth/biometric/register/options', async (req, res) => {
    try {
      const db = loadDb();
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const auth = resolveVerifiedBiometricActor(req, db, body.currentPassword);
      if (auth.ok === false) {
        res.status(auth.status).json({ success: false, message: auth.message });
        return;
      }

      const store = loadBiometricsStore();
      const profile = getOrCreateUserBiometricProfile(store, auth.userName);
      saveBiometricsStore(store);

      const { rpID, expectedOrigins } = resolveWebAuthnContext(req);
      const rpName = db.settings.orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ';
      const options = await generateRegistrationOptions({
        rpName,
        rpID,
        userName: profile.userName,
        userID: Uint8Array.from(Buffer.from(profile.webauthnUserIdB64, 'base64url')),
        userDisplayName: profile.userName,
        attestationType: 'none',
        excludeCredentials: profile.passkeys.map((pk) => ({
          id: pk.id,
          transports: (pk.transports && pk.transports.length > 0 ? pk.transports : ['internal']) as any,
        })),
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          residentKey: 'preferred',
          userVerification: 'required',
        },
        preferredAuthenticatorType: 'localDevice',
      });

      const challengeId = createWebAuthnChallenge({
        kind: 'reg',
        challenge: options.challenge,
        userName: profile.userName,
        rpID,
        expectedOrigins,
      });

      res.json({
        success: true,
        options,
        challengeId,
        authToken: auth.freshToken,
      });
    } catch (err: any) {
      console.error('[Biometric] register/options error:', err);
      res.status(500).json({
        success: false,
        message: 'មិនអាចបង្កើតសំណើចុះឈ្មោះជីវមាត្របានទេ!',
      });
    }
  });

  app.post('/api/auth/biometric/register/verify', async (req, res) => {
    try {
      const db = loadDb();
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const auth = resolveVerifiedBiometricActor(req, db, body.currentPassword);
      if (auth.ok === false) {
        res.status(auth.status).json({ success: false, message: auth.message });
        return;
      }

      const challengeId = String(body.challengeId || '').trim();
      const challengeEntry = consumeWebAuthnChallenge(challengeId, 'reg');
      if (
        !challengeEntry ||
        !challengeEntry.userName ||
        normalizeName(challengeEntry.userName) !== normalizeName(auth.userName)
      ) {
        res.status(400).json({
          success: false,
          message: 'សំណើចុះឈ្មោះផុតកំណត់ ឬមិនត្រឹមត្រូវ! សូមសាកល្បងម្ដងទៀត។',
        });
        return;
      }

      const verification = await verifyRegistrationResponse({
        response: body.response,
        expectedChallenge: challengeEntry.challenge,
        expectedOrigin: challengeEntry.expectedOrigins,
        expectedRPID: challengeEntry.rpID,
        requireUserVerification: true,
      });

      if (!verification.verified || !verification.registrationInfo) {
        res.status(400).json({
          success: false,
          message: 'ការផ្ទៀងផ្ទាត់ក្រយៅដៃ ឬទម្រង់មុខឧបករណ៍មិនជោគជ័យ!',
        });
        return;
      }

      const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
      const store = loadBiometricsStore();
      const profile = getOrCreateUserBiometricProfile(store, auth.userName);

      const biometricKind: BiometricKind = body.biometricKind === 'face' ? 'face' : 'fingerprint';
      const rawLabel = String(body.deviceLabel || '').trim().slice(0, 80);
      const defaultLabel =
        biometricKind === 'face' ? 'ទម្រង់មុខឧបករណ៍ (Face ID)' : 'ក្រយៅដៃឧបករណ៍ (Fingerprint)';
      const deviceLabel = rawLabel || defaultLabel;

      const transports =
        Array.isArray(credential.transports) && credential.transports.length > 0
          ? credential.transports
          : ['internal'];

      const existingIdx = profile.passkeys.findIndex((p) => p.id === credential.id);
      const nextRec = {
        id: credential.id,
        publicKeyB64: Buffer.from(credential.publicKey).toString('base64url'),
        counter: credential.counter,
        transports,
        deviceType: credentialDeviceType,
        backedUp: credentialBackedUp,
        biometricKind,
        deviceLabel,
        createdAt: getNowDateTime(),
      };
      if (existingIdx !== -1) {
        profile.passkeys[existingIdx] = nextRec;
      } else {
        profile.passkeys.unshift(nextRec);
      }
      saveBiometricsStore(store);

      res.json({
        success: true,
        message:
          biometricKind === 'face'
            ? 'បានចុះឈ្មោះទម្រង់មុខឧបករណ៍ (Face ID / Passkey) ជោគជ័យ!'
            : 'បានចុះឈ្មោះក្រយៅដៃ (Fingerprint / Passkey) ជោគជ័យ!',
        passkeys: toPasskeySummaries(profile),
        authToken: auth.freshToken,
      });
    } catch (err: any) {
      console.error('[Biometric] register/verify error:', err);
      res.status(400).json({
        success: false,
        message: err?.message || 'ការចុះឈ្មោះជីវមាត្រមិនជោគជ័យ!',
      });
    }
  });

  app.delete('/api/auth/biometric/credentials/:credId', (req, res) => {
    const db = loadDb();
    const currentPassword =
      typeof req.body?.currentPassword === 'string'
        ? req.body.currentPassword
        : typeof req.query.currentPassword === 'string'
        ? req.query.currentPassword
        : undefined;
    const auth = resolveVerifiedBiometricActor(req, db, currentPassword);
    if (auth.ok === false) {
      res.status(auth.status).json({ success: false, message: auth.message });
      return;
    }

    const credId = String(req.params.credId || '').trim();
    const store = loadBiometricsStore();
    const profile = getOrCreateUserBiometricProfile(store, auth.userName);
    const beforeLen = profile.passkeys.length;
    profile.passkeys = profile.passkeys.filter((p) => p.id !== credId);
    if (profile.passkeys.length === beforeLen) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញកំណត់ត្រាជីវមាត្រនេះទេ!' });
      return;
    }
    saveBiometricsStore(store);
    res.json({
      success: true,
      message: 'បានដកឧបករណ៍ជីវមាត្រចេញរួចរាល់!',
      passkeys: toPasskeySummaries(profile),
      authToken: auth.freshToken,
    });
  });

  app.post('/api/auth/biometric/login/options', async (req, res) => {
    try {
      const clientIp = req.ip || 'unknown';
      const rl = checkBiometricRateLimit(`bio-opt:${clientIp}`);
      if (!rl.allowed) {
        res.status(429).json({
          success: false,
          message: `បានព្យាយាមច្រើនដងពេក! សូមរង់ចាំ ${rl.retryAfterSec || 60} វិនាទី។`,
        });
        return;
      }

      const db = loadDb();
      const store = loadBiometricsStore();
      const rawUsername = String(req.body?.username || '').trim();
      let canonicalUser: string | undefined;
      let allowCredentials: { id: string; transports?: any[] }[] | undefined;

      if (rawUsername) {
        if (normalizeName(rawUsername) === 'admin') {
          canonicalUser = 'Admin';
        } else {
          const emp = db.employees.find((e) => normalizeName(e.nameKh) === normalizeName(rawUsername));
          if (!emp) {
            res.status(404).json({ success: false, message: 'រកមិនឃើញគណនីបុគ្គលិកនេះទេ!' });
            return;
          }
          if (emp.isDenied) {
            res.status(403).json({ success: false, message: 'គណនីនេះត្រូវបានបិទជាបណ្ដោះអាសន្ន!' });
            return;
          }
          canonicalUser = emp.nameKh;
        }

        const profile = store.users[normalizeName(canonicalUser)];
        if (!profile || profile.passkeys.length === 0) {
          res.status(400).json({
            success: false,
            message:
              'គណនីនេះមិនទាន់បានចុះឈ្មោះក្រយៅដៃ ឬ Passkey នៅឡើយទេ! សូមចូលដោយលេខសម្ងាត់ជាមុនសិន ដើម្បីចុះឈ្មោះ។',
          });
          return;
        }
        allowCredentials = profile.passkeys.map((pk) => ({
          id: pk.id,
          transports:
            Array.isArray(pk.transports) && pk.transports.length > 0 ? pk.transports : ['internal'],
        }));
      }

      const { rpID, expectedOrigins } = resolveWebAuthnContext(req);
      const options = await generateAuthenticationOptions({
        rpID,
        allowCredentials,
        userVerification: 'required',
      });

      const challengeId = createWebAuthnChallenge({
        kind: 'auth',
        challenge: options.challenge,
        userName: canonicalUser,
        rpID,
        expectedOrigins,
      });

      res.json({ success: true, options, challengeId });
    } catch (err: any) {
      console.error('[Biometric] login/options error:', err);
      res.status(500).json({
        success: false,
        message: 'មិនអាចចាប់ផ្ដើមការផ្ទៀងផ្ទាត់ជីវមាត្របានទេ!',
      });
    }
  });

  app.post('/api/auth/biometric/login/verify', async (req, res) => {
    const clientIp = req.ip || 'unknown';
    const rlKey = `bio-login:${clientIp}`;
    const rl = checkBiometricRateLimit(rlKey);
    if (!rl.allowed) {
      res.status(429).json({
        success: false,
        message: `បានព្យាយាមបរាជ័យច្រើនដង! សូមរង់ចាំ ${rl.retryAfterSec || 60} វិនាទី។`,
      });
      return;
    }

    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const challengeId = String(body.challengeId || '').trim();
      const challengeEntry = consumeWebAuthnChallenge(challengeId, 'auth');
      if (!challengeEntry) {
        recordBiometricFailure(rlKey);
        res.status(400).json({
          success: false,
          message: 'សំណើផ្ទៀងផ្ទាត់ជីវមាត្រផុតកំណត់! សូមស្កែនម្ដងទៀត។',
        });
        return;
      }

      const credId = String(body.response?.id || '').trim();
      const store = loadBiometricsStore();
      const owner = findPasskeyOwner(store, credId);
      if (!owner) {
        recordBiometricFailure(rlKey);
        res.status(401).json({
          success: false,
          message: 'រកមិនឃើញកំណត់ត្រាក្រយៅដៃ ឬ Passkey នេះក្នុងប្រព័ន្ធទេ!',
        });
        return;
      }

      if (
        challengeEntry.userName &&
        normalizeName(challengeEntry.userName) !== normalizeName(owner.profile.userName)
      ) {
        recordBiometricFailure(rlKey);
        res.status(403).json({
          success: false,
          message: 'ក្រយៅដៃ ឬ Passkey នេះមិនមែនជារបស់គណនីដែលបានជ្រើសរើសទេ!',
        });
        return;
      }

      const db = loadDb();
      const isRootAdmin = normalizeName(owner.profile.userName) === 'admin';
      if (!isRootAdmin) {
        const emp = db.employees.find(
          (e) => normalizeName(e.nameKh) === normalizeName(owner.profile.userName)
        );
        if (!emp) {
          res.status(404).json({ success: false, message: 'រកមិនឃើញគណនីបុគ្គលិកនេះទេ!' });
          return;
        }
        if (emp.isDenied) {
          res.status(403).json({ success: false, message: 'គណនីនេះត្រូវបានបិទជាបណ្ដោះអាសន្ន!' });
          return;
        }
      }

      const verification = await verifyAuthenticationResponse({
        response: body.response,
        expectedChallenge: challengeEntry.challenge,
        expectedOrigin: challengeEntry.expectedOrigins,
        expectedRPID: challengeEntry.rpID,
        credential: {
          id: owner.passkey.id,
          publicKey: Uint8Array.from(Buffer.from(owner.passkey.publicKeyB64, 'base64url')),
          counter: owner.passkey.counter,
          transports: (owner.passkey.transports && owner.passkey.transports.length > 0
            ? owner.passkey.transports
            : ['internal']) as any,
        },
        requireUserVerification: true,
      });

      if (!verification.verified) {
        recordBiometricFailure(rlKey);
        res.status(401).json({
          success: false,
          message: 'ការផ្ទៀងផ្ទាត់ក្រយៅដៃ ឬទម្រង់មុខមិនត្រឹមត្រូវ!',
        });
        return;
      }

      owner.passkey.counter = verification.authenticationInfo.newCounter;
      owner.passkey.lastUsedAt = getNowDateTime();
      saveBiometricsStore(store);
      clearBiometricFailures(rlKey);

      const methodLabel =
        owner.passkey.biometricKind === 'face'
          ? 'Login ចូលប្រព័ន្ធ (ស្កែនទម្រង់មុខ Face ID / Passkey)'
          : 'Login ចូលប្រព័ន្ធ (ស្កែនក្រយៅដៃ)';
      const { session, authToken } = finalizeBiometricLoginSession(
        db,
        owner.profile.userName,
        methodLabel,
        {
          deviceInfo: body.deviceInfo,
          screenSize: body.screenSize,
          lat: body.lat,
          lon: body.lon,
        }
      );

      setBrowserSessionCookie(req, res, authToken);
      res.json({
        success: true,
        user: session,
        authToken,
        biometricKind: owner.passkey.biometricKind || 'fingerprint',
      });
    } catch (err: any) {
      recordBiometricFailure(rlKey);
      console.error('[Biometric] login/verify error:', err);
      res.status(401).json({
        success: false,
        message: 'ការផ្ទៀងផ្ទាត់ជីវមាត្រមិនជោគជ័យ! សូមសាកល្បងម្ដងទៀត។',
      });
    }
  });

  app.post('/api/auth/face/enroll', async (req, res) => {
    try {
      const db = loadDb();
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const auth = resolveVerifiedBiometricActor(req, db, body.currentPassword);
      if (auth.ok === false) {
        res.status(auth.status).json({ success: false, message: auth.message });
        return;
      }

      const parsed = parseValidatedImageDataUrl(body.imageDataUrl);
      if (!parsed) {
        res.status(400).json({
          success: false,
          message: 'ទម្រង់រូបភាពមិនត្រឹមត្រូវ ឬទំហំធំពេក!',
        });
        return;
      }

      const quality = await assessEnrollmentFaceWithGemini(parsed.normalizedDataUrl);
      if (!quality.ok) {
        res.status(400).json({
          success: false,
          message: quality.reasonKh,
        });
        return;
      }

      const store = loadBiometricsStore();
      const profile = getOrCreateUserBiometricProfile(store, auth.userName);
      const enrolledAt = getNowDateTime();
      profile.faceEnrollment = {
        enabled: true,
        referenceImageDataUrl: parsed.normalizedDataUrl,
        enrolledAt,
      };
      saveBiometricsStore(store);

      res.json({
        success: true,
        faceEnrolled: true,
        faceEnrolledAt: enrolledAt,
        message: 'បានចុះឈ្មោះទម្រង់មុខផ្ទាល់ (Camera Face Login) ដោយជោគជ័យ!',
        authToken: auth.freshToken,
      });
    } catch (err: any) {
      console.error('[FaceAuth] enroll error:', err);
      const msg =
        err?.message === 'MISSING_GEMINI_API_KEY'
          ? 'មិនទាន់មាន GEMINI_API_KEY សម្រាប់សេវាកម្មផ្ទៀងផ្ទាត់ទម្រង់មុខនៅម៉ាស៊ីនមេទេ!'
          : 'មិនអាចចុះឈ្មោះទម្រង់មុខបានទេ! សូមសាកល្បងម្ដងទៀត។';
      res.status(500).json({ success: false, message: msg });
    }
  });

  app.delete('/api/auth/face/enroll', (req, res) => {
    const db = loadDb();
    const currentPassword =
      typeof req.body?.currentPassword === 'string'
        ? req.body.currentPassword
        : typeof req.query.currentPassword === 'string'
        ? req.query.currentPassword
        : undefined;
    const auth = resolveVerifiedBiometricActor(req, db, currentPassword);
    if (auth.ok === false) {
      res.status(auth.status).json({ success: false, message: auth.message });
      return;
    }

    const store = loadBiometricsStore();
    const profile = getOrCreateUserBiometricProfile(store, auth.userName);
    profile.faceEnrollment = null;
    saveBiometricsStore(store);

    res.json({
      success: true,
      faceEnrolled: false,
      message: 'បានលុបទម្រង់មុខសម្រាប់ចូលប្រព័ន្ធចេញរួចរាល់!',
      authToken: auth.freshToken,
    });
  });

  app.post('/api/auth/face/challenge', (req, res) => {
    const username = String(req.body?.username || '').trim();
    if (!username) {
      res.status(400).json({
        success: false,
        message: 'សូមជ្រើសរើស ឬវាយឈ្មោះគណនីជាមុនសិន មុននឹងស្កែនទម្រង់មុខ!',
      });
      return;
    }
    const clientIp = req.ip || 'unknown';
    const rl = checkBiometricRateLimit(`face-login:${clientIp}:${normalizeName(username)}`);
    if (!rl.allowed) {
      res.status(429).json({
        success: false,
        message: `បានព្យាយាមបរាជ័យច្រើនដង! សូមរង់ចាំ ${rl.retryAfterSec || 60} វិនាទី។`,
      });
      return;
    }

    const db = loadDb();
    let canonicalName = 'Admin';
    if (normalizeName(username) !== 'admin') {
      const emp = db.employees.find((e) => normalizeName(e.nameKh) === normalizeName(username));
      if (!emp) {
        res.status(404).json({ success: false, message: 'រកមិនឃើញគណនីបុគ្គលិកនេះទេ!' });
        return;
      }
      if (emp.isDenied) {
        res.status(403).json({ success: false, message: 'គណនីនេះត្រូវបានបិទជាបណ្ដោះអាសន្ន!' });
        return;
      }
      canonicalName = emp.nameKh;
    }

    const store = loadBiometricsStore();
    const profile = store.users[normalizeName(canonicalName)];
    if (!profile?.faceEnrollment?.enabled || !profile.faceEnrollment.referenceImageDataUrl) {
      res.status(400).json({
        success: false,
        message:
          'គណនីនេះមិនទាន់បានចុះឈ្មោះទម្រង់មុខនៅឡើយទេ! សូមចូលដោយលេខសម្ងាត់ រួចបើកមុខងារស្កែនមុខជាមុនសិន។',
      });
      return;
    }

    const challenge = createFaceLivenessChallenge(canonicalName);
    res.json({
      success: true,
      challengeId: challenge.challengeId,
      posePrompt: challenge.posePrompt,
      expiresInSec: 120,
    });
  });

  app.post('/api/auth/face/login/verify', async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const username = String(body.username || '').trim();
    const clientIp = req.ip || 'unknown';
    const rlKey = `face-login:${clientIp}:${normalizeName(username)}`;
    const rl = checkBiometricRateLimit(rlKey);
    if (!rl.allowed) {
      res.status(429).json({
        success: false,
        message: `បានព្យាយាមបរាជ័យច្រើនដង! សូមរង់ចាំ ${rl.retryAfterSec || 60} វិនាទី។`,
      });
      return;
    }

    try {
      const challengeId = String(body.challengeId || '').trim();
      const challenge = consumeFaceLivenessChallenge(challengeId, username);
      if (!challenge) {
        recordBiometricFailure(rlKey);
        res.status(400).json({
          success: false,
          message: 'សំណើស្កែនទម្រង់មុខផុតកំណត់ ឬមិនត្រឹមត្រូវ! សូមស្កែនម្ដងទៀត។',
        });
        return;
      }

      const db = loadDb();
      if (normalizeName(challenge.userName) !== 'admin') {
        const emp = db.employees.find(
          (e) => normalizeName(e.nameKh) === normalizeName(challenge.userName)
        );
        if (!emp || emp.isDenied) {
          res.status(403).json({ success: false, message: 'គណនីមិនមានសុពលភាព ឬត្រូវបានបិទ!' });
          return;
        }
      }

      const store = loadBiometricsStore();
      const profile = store.users[normalizeName(challenge.userName)];
      if (!profile?.faceEnrollment?.enabled || !profile.faceEnrollment.referenceImageDataUrl) {
        res.status(400).json({
          success: false,
          message: 'គណនីនេះមិនទាន់បានចុះឈ្មោះទម្រង់មុខទេ!',
        });
        return;
      }

      const liveParsed = parseValidatedImageDataUrl(body.liveImageDataUrl);
      if (!liveParsed) {
        recordBiometricFailure(rlKey);
        res.status(400).json({
          success: false,
          message: 'ទិន្នន័យរូបភាពកាមេរ៉ាមិនត្រឹមត្រូវ!',
        });
        return;
      }

      const result = await verifyFaceLoginWithGemini({
        referenceDataUrl: profile.faceEnrollment.referenceImageDataUrl,
        liveDataUrl: liveParsed.normalizedDataUrl,
        posePrompt: challenge.posePrompt,
      });

      if (!result.verified) {
        recordBiometricFailure(rlKey);
        res.status(401).json({
          success: false,
          message: result.reasonKh,
        });
        return;
      }

      profile.faceEnrollment.lastVerifiedAt = getNowDateTime();
      saveBiometricsStore(store);
      clearBiometricFailures(rlKey);

      const { session, authToken } = finalizeBiometricLoginSession(
        db,
        challenge.userName,
        'Login ចូលប្រព័ន្ធ (ស្កែនទម្រង់មុខ)',
        {
          deviceInfo: body.deviceInfo,
          screenSize: body.screenSize,
          lat: body.lat,
          lon: body.lon,
        }
      );

      setBrowserSessionCookie(req, res, authToken);
      res.json({ success: true, user: session, authToken });
    } catch (err: any) {
      recordBiometricFailure(rlKey);
      console.error('[FaceAuth] login/verify error:', err);
      const msg =
        err?.message === 'MISSING_GEMINI_API_KEY'
          ? 'មិនទាន់មាន GEMINI_API_KEY សម្រាប់សេវាកម្មផ្ទៀងផ្ទាត់ទម្រង់មុខនៅម៉ាស៊ីនមេទេ!'
          : 'មានបញ្ហាក្នុងការផ្ទៀងផ្ទាត់ទម្រង់មុខ! សូមសាកល្បងម្ដងទៀត ឬចូលដោយលេខសម្ងាត់។';
      res.status(500).json({ success: false, message: msg });
    }
  });

  // ---------------- 5-SECOND AUTO-SYNC ENDPOINT ----------------
  app.get('/api/sync', (req, res) => {
    const db = loadDb();
    const userName = String(req.query.userName || '').trim();
    const isAdmin = req.query.isAdmin === 'true';
    const today = getTodayYMD();

    const staffList = db.employees.map((e) => {
      const onLeaveToday = db.leaveHistory.find(
        (l) =>
          normalizeName(l.employee) === normalizeName(e.nameKh) &&
          l.status === 'APPROVED' &&
          (l.returnDate && l.returnDate > l.startDate
            ? today >= l.startDate && today < l.returnDate
            : today === l.startDate)
      );
      const onMissionToday = db.missions.find(
        (m) =>
          normalizeName(m.employee) === normalizeName(e.nameKh) &&
          m.fromDate <= today &&
          m.toDate >= today
      );
      return {
        ...e,
        password: '',
        onLeaveToday: onLeaveToday || null,
        onMissionToday: onMissionToday || null,
      };
    });

    const todayMeetings = db.meetings.filter((m) => m.date === today);
    const { masterPass: _mp, telegramToken: _tt, ...safeSettings } = db.settings;

    const mySummary = userName ? computeMonthlyPersonalSummary(db, userName) : null;
    const adminSummary = isAdmin ? computeDailyAdminSummary(db) : null;

    const isLeader = isLeadershipUser(db, userName);
    const meEmp = db.employees.find((e) => normalizeName(e.nameKh) === normalizeName(userName));
    const meSession = userName ? buildUserSession(db, userName, isAdmin) : null;
    const libraryLibrarians = Array.isArray(db.library?.librarians) ? db.library.librarians : [];
    const isLibrarian =
      isAdmin ||
      libraryLibrarians.some((n) => normalizeName(n) === normalizeName(userName)) ||
      Boolean(meSession?.allowedTabs?.includes('library'));
    const notifications = db.notifications.filter((n) => {
      if (n.targetUser === 'ALL') return true;
      if (n.targetUser === 'LEADERSHIP') return isLeader;
      if (n.targetUser === 'LIBRARIANS') return isLibrarian;
      if (isAdmin && n.targetUser === 'ADMIN') return true;
      return normalizeName(n.targetUser) === normalizeName(userName);
    });

    const pendingLeavesCount = db.leaveHistory.filter(
      (l) => l.status === 'PENDING' && canApproveLeaveRecord(db, userName, l.employee).allowed
    ).length;
    const pendingRequestsCount = db.resourceRequests.filter((r) => r.status === 'PENDING').length;
    const pendingLibraryRequests = isLibrarian
      ? (db.library?.requests || []).filter((r) => r.status === 'PENDING').slice(0, 60)
      : [];
    const publicAnnouncements = db.notifications
      .filter((n) => n.targetUser === 'ALL' && n.type !== 'MISSION')
      .slice(0, 25);
    const activeMissions = db.missions
      .filter((m) => (m.toDate || m.fromDate) >= today)
      .sort((a, b) => (a.fromDate || '').localeCompare(b.fromDate || ''))
      .slice(0, 25);
    const todayHoliday = (db.holidays || []).find((h) => h.startsWith(today)) || '';
    const studentStats = computeStudentScopeStats(
      db,
      isAdmin || Boolean(meSession?.allowedTabs?.includes('homeroom')),
      parseClassList(meEmp?.homeroomClass || '')
    );

    const sortedAtt = [...db.attendance].sort((a, b) => {
      const cmpD = (b.date || '').localeCompare(a.date || '');
      if (cmpD !== 0) return cmpD;
      return (b.time || '').localeCompare(a.time || '');
    });
    const todayAttAll = sortedAtt.filter((a) => a.date === today);
    const otherAtt = sortedAtt.filter((a) => a.date !== today).slice(0, Math.max(0, 250 - todayAttAll.length));

    const lastMasterSync = db.settings.masterSheetLastSync || '';
    const allOpLogs = Array.isArray(db.operationLogs) ? db.operationLogs : [];
    const pendingArchiveOps = lastMasterSync
      ? allOpLogs.filter((op) => (op.timestamp || '') > lastMasterSync)
      : allOpLogs;

    res.json({
      success: true,
      serverTime: `${today} ${getNowHHMMSS()}`,
      settings: safeSettings,
      staffList,
      todayMeetings,
      activeMissions,
      attendance: [...todayAttAll, ...otherAtt],
      mySummary,
      adminSummary,
      studentStats,
      mySessionScope: meSession
        ? {
            homeroomClass: meSession.homeroomClass,
            assignedClasses: meSession.assignedClasses,
            teachingClasses: meSession.teachingClasses || [],
            additionalRoles: meSession.additionalRoles || [],
            allowedTabs: meSession.allowedTabs || [],
            isAdmin: Boolean(meSession.isAdmin),
            isApprover: Boolean(meSession.isApprover),
            isResourceApprover: Boolean(meSession.isResourceApprover),
            canTechInspect: Boolean(meSession.canTechInspect),
            canInspect: Boolean(meSession.canInspect),
            canMeetings: Boolean(meSession.canMeetings),
          }
        : null,
      todayHoliday,
      publicAnnouncements,
      notifications: notifications.slice(0, 60),
      pendingLeavesCount,
      pendingRequestsCount,
      pendingLibraryRequests,
      libraryLibrarians,
      leaveSettings: db.leaveSettings,
      holidays: db.holidays,
      pendingArchiveOpsCount: isAdmin ? pendingArchiveOps.length : 0,
      recentPendingOps: isAdmin ? pendingArchiveOps.slice(0, 15) : [],
    });
  });

  // ---------------- ATTENDANCE ----------------
  app.get('/api/attendance', (_req, res) => {
    const db = loadDb();
    res.json({ success: true, records: db.attendance });
  });

  app.post('/api/attendance/record', (req, res) => {
    const db = loadDb();
    const {
      empName,
      session,
      type,
      lat,
      lon,
      method = 'ប៊ូតុងផ្ទាល់',
      activity = '',
      meetingId = '',
      qrToken = '',
    } = req.body || {};

    if (!empName || !session || !type) {
      res.status(400).json({ success: false, message: 'ទិន្នន័យចុះវត្តមានមិនគ្រប់គ្រាន់!' });
      return;
    }

    if (db.settings.isSystemDenied) {
      res.status(403).json({
        success: false,
        message: '⛔ ប្រព័ន្ធចុះវត្តមានត្រូវបានបិទការអនុញ្ញាតជាបណ្ដោះអាសន្នដោយអ្នកគ្រប់គ្រង!',
      });
      return;
    }

    const emp = db.employees.find((e) => normalizeName(e.nameKh) === normalizeName(empName));
    if (emp?.isDenied) {
      res.status(403).json({ success: false, message: 'គណនីត្រូវបានបិទ មិនអាចចុះវត្តមានបានទេ!' });
      return;
    }

    const today = getTodayYMD();
    const nowTime = getNowHHMMSS();
    const nowShort = nowTime.slice(0, 5);
    const nowMins = timeToMins(nowShort);

    if (db.settings.effectiveStartDate && today < db.settings.effectiveStartDate) {
      res.status(400).json({
        success: false,
        message: `⛔ ប្រព័ន្ធចុះវត្តមានចាប់ផ្ដើមអនុវត្តពីថ្ងៃទី ${db.settings.effectiveStartDate} តទៅ! (ថ្ងៃនេះ ${today})`,
      });
      return;
    }

    const matchedMtg = meetingId ? db.meetings.find((m) => m.meetingId === meetingId) : undefined;
    const isEvent = Boolean(matchedMtg || session.includes('កម្មវិធី') || session.includes('ប្រជុំ'));
    const empNameResolved = emp?.nameKh || empName;

    if (matchedMtg) {
      if (matchedMtg.date && matchedMtg.date !== today) {
        res.status(400).json({
          success: false,
          message: `⛔ កិច្ចប្រជុំ «${matchedMtg.title}» កំណត់សម្រាប់ថ្ងៃទី ${matchedMtg.date} (មិនមែនថ្ងៃនេះ ${today} ទេ)!`,
        });
        return;
      }
      if (
        matchedMtg.participantsMode === 'CUSTOM' &&
        Array.isArray(matchedMtg.participants) &&
        matchedMtg.participants.length > 0
      ) {
        const isAllowedParticipant = matchedMtg.participants.some(
          (p) => normalizeName(p) === normalizeName(empNameResolved)
        );
        if (!isAllowedParticipant) {
          res.status(403).json({
            success: false,
            message: `⛔ ${empNameResolved} មិនស្ថិតក្នុងបញ្ជីអ្នកចូលរួមសម្រាប់កិច្ចប្រជុំ «${matchedMtg.title}» ទេ!`,
          });
          return;
        }
      }
    }

    // 1. Mandatory QR verification when requireQr is enabled (supports raw token or ?qr= URL)
    const expectedQr = String(db.settings.qrToken || '').trim();
    const providedQr = extractQrTokenServer(qrToken);
    if (!isEvent && db.settings.requireQr) {
      if (!providedQr) {
        res.status(400).json({
          success: false,
          message: '⛔ ប្រព័ន្ធតម្រូវឱ្យស្កែន QR កូដការិយាល័យទាំងចូល និងចេញ!',
        });
        return;
      }
      if (providedQr !== expectedQr) {
        res.status(400).json({ success: false, message: '⛔ កូដ QR ការិយាល័យមិនត្រឹមត្រូវ!' });
        return;
      }
    } else if (method.includes('QR') && providedQr && providedQr !== expectedQr) {
      res.status(400).json({ success: false, message: '⛔ កូដ QR ការិយាល័យមិនត្រឹមត្រូវ!' });
      return;
    }

    // 2. Strict Live GPS requirement & geofence radius check
    const gpsRequired = !(matchedMtg && !matchedMtg.locRequired);
    let maxDist = Number(type === 'ចេញ' ? db.settings.maxDistOut : db.settings.maxDistIn) || 150;
    let targetLat = type === 'ចេញ' ? db.settings.latOut : db.settings.latIn;
    let targetLon = type === 'ចេញ' ? db.settings.lonOut : db.settings.lonIn;

    if (matchedMtg && matchedMtg.locRequired && matchedMtg.lat != null && matchedMtg.lon != null) {
      targetLat = matchedMtg.lat;
      targetLon = matchedMtg.lon;
      maxDist = matchedMtg.maxDist || 150;
    }

    const numLat = lat !== null && lat !== undefined && lat !== '' ? Number(lat) : Number.NaN;
    const numLon = lon !== null && lon !== undefined && lon !== '' ? Number(lon) : Number.NaN;
    const hasValidCoords =
      Number.isFinite(numLat) &&
      Number.isFinite(numLon) &&
      !(Math.abs(numLat) < 0.0001 && Math.abs(numLon) < 0.0001);

    if (gpsRequired && db.settings.requireLiveGps !== false && !hasValidCoords) {
      res.status(400).json({
        success: false,
        message: '⛔ ត្រូវការទីតាំង GPS ពិតប្រាកដ! សូមបើក Location លើឧបករណ៍ ហើយចុចទាញ GPS ឡើងវិញ។',
      });
      return;
    }

    let distanceMeters = 0;
    if (!gpsRequired) {
      distanceMeters = 0;
      maxDist = 999999;
    } else if (hasValidCoords) {
      distanceMeters = Math.round(haversineMeters(numLat, numLon, targetLat, targetLon));
      if (distanceMeters > maxDist) {
        const actionLabel = type === 'ចេញ' ? 'ចេញ' : 'ចូល';
        res.status(400).json({
          success: false,
          message: `⛔ អ្នកនៅក្រៅរង្វង់ទីតាំងចុះវត្តមាន${actionLabel} (${distanceMeters}m > ${maxDist}m)!`,
        });
        return;
      }
    }

    const dowKey = String(getCambodiaDayOfWeek());
    const globalDayRule = db.settings.globalDailySchedules?.[dowKey];
    const dayRule = emp?.dailySchedules?.[dowKey] || globalDayRule;
    const isAfternoon = session.includes('រសៀល') || session.includes('ល្ងាច');
    const ruleIn = isAfternoon
      ? dayRule?.afternoonIn || emp?.afternoonIn || '13:30'
      : dayRule?.morningIn || emp?.morningIn || '07:00';
    const ruleOut = isAfternoon
      ? dayRule?.afternoonOut || emp?.afternoonOut || '17:00'
      : dayRule?.morningOut || emp?.morningOut || '11:30';

    // 2b. Block normal attendance on National Holiday, weekly off day, personal offDates, or shift-off
    if (!isEvent) {
      const todayHolidayEntry = (db.holidays || []).find((h) => h.startsWith(today));
      if (todayHolidayEntry) {
        res.status(400).json({
          success: false,
          message: `⛔ ថ្ងៃនេះជាថ្ងៃឈប់សម្រាកបុណ្យជាតិ (${todayHolidayEntry}) មិនចាំបាច់ចុះវត្តមានធម្មតាទេ!`,
        });
        return;
      }
      const empOffDates = (emp?.offDates || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (dayRule?.isOff || empOffDates.includes(today)) {
        res.status(400).json({
          success: false,
          message: `⛔ ថ្ងៃនេះជាថ្ងៃឈប់សម្រាកតាមកាលវិភាគរបស់ ${empNameResolved} (មិនចាំបាច់ចុះវត្តមានធម្មតាទេ)!`,
        });
        return;
      }
      if (!isAfternoon && dayRule?.morningOff) {
        res.status(400).json({
          success: false,
          message: `⛔ ${empNameResolved} មិនមានកាលវិភាគធ្វើការវេនព្រឹកថ្ងៃនេះទេ!`,
        });
        return;
      }
      if (isAfternoon && dayRule?.afternoonOff) {
        res.status(400).json({
          success: false,
          message: `⛔ ${empNameResolved} មិនមានកាលវិភាគធ្វើការវេនរសៀលថ្ងៃនេះទេ!`,
        });
        return;
      }
    }

    // 3. Block attendance during Approved Leave or Active Mission covering this shift
    if (db.settings.blockOnLeaveOrMission !== false) {
      const blockingLeave = db.leaveHistory.find((l) => {
        if (l.status !== 'APPROVED') return false;
        if (normalizeName(l.employee) !== normalizeName(empNameResolved)) return false;
        const coversToday =
          l.returnDate && l.returnDate > l.startDate
            ? today >= l.startDate && today < l.returnDate
            : today === l.startDate;
        if (!coversToday) return false;
        const p = l.sessionPeriod || 'ពេញមួយថ្ងៃ';
        if (l.returnDate && l.returnDate > l.startDate) return true;
        if (!p || p === 'ពេញមួយថ្ងៃ') return true;
        return (!isAfternoon && p === 'ពេលព្រឹក') || (isAfternoon && p === 'ពេលរសៀល');
      });

      if (blockingLeave) {
        const periodLabel = blockingLeave.sessionPeriod || 'ពេញមួយថ្ងៃ';
        res.status(400).json({
          success: false,
          message: `⛔ មិនអាចចុះវត្តមានបានទេ! អ្នកមានច្បាប់ឈប់សម្រាកអនុម័ត (${periodLabel})៖ ${blockingLeave.leaveType}${blockingLeave.reason ? ` (${blockingLeave.reason})` : ''}។`,
        });
        return;
      }

      const blockingMission = db.missions.find((m) => {
        if (normalizeName(m.employee) !== normalizeName(empNameResolved)) return false;
        if (m.fromDate > today || m.toDate < today) return false;
        if (m.fromDate !== m.toDate) return true;
        const p = m.sessionPeriod || 'ពេញមួយថ្ងៃ';
        if (!p || p === 'ពេញមួយថ្ងៃ') return true;
        return (!isAfternoon && p === 'ពេលព្រឹក') || (isAfternoon && p === 'ពេលរសៀល');
      });

      if (blockingMission) {
        const periodLabel = blockingMission.sessionPeriod || 'ពេញមួយថ្ងៃ';
        res.status(400).json({
          success: false,
          message: `⛔ មិនអាចចុះវត្តមានបានទេ! អ្នកកំពុងជាប់បេសកកម្ម (${periodLabel})៖ ${blockingMission.missionName}។`,
        });
        return;
      }
    }

    // Collect today's real records in the same shift/event
    const todayShiftRecs = db.attendance.filter((a) => {
      if (a.date !== today) return false;
      if (normalizeName(a.employee) !== normalizeName(empNameResolved)) return false;
      if (a.status === 'សុំច្បាប់' || a.status === 'បេសកកម្ម') return false;
      const aIsEvent = a.session.includes('កម្មវិធី') || a.session.includes('ប្រជុំ');
      if (isEvent) {
        if (!aIsEvent) return false;
        if (matchedMtg?.title) {
          return a.session.includes(matchedMtg.title) || (a.reason || '').includes(matchedMtg.title);
        }
        if (activity) {
          return (a.reason || '').trim() === String(activity).trim() || a.session === session;
        }
        return a.session === session;
      }
      if (aIsEvent) return false;
      const aIsAfternoon = a.session.includes('រសៀល') || a.session.includes('ល្ងាច');
      return aIsAfternoon === isAfternoon;
    });

    // 4. Prevent duplicate check-in or duplicate check-out within the same shift
    if (db.settings.preventDuplicateShift !== false) {
      const existingSameType = todayShiftRecs.find((a) => a.type === type);
      if (existingSameType) {
        res.status(400).json({
          success: false,
          message: `⛔ អ្នកបានចុះវត្តមាន «${type}» (${session}) រួចហើយនៅម៉ោង ${existingSameType.time.slice(0, 5)}! ហាមចុះស្ទួនក្នុងវេនតែមួយ។`,
        });
        return;
      }
    }

    // 5. Check-out strictly requires a prior check-in today in the same shift/event
    const checkInRec = todayShiftRecs.find((a) => a.type === 'ចូល');
    if (type === 'ចេញ' && !checkInRec) {
      res.status(400).json({
        success: false,
        message: `⛔ មិនអាចចុះវត្តមាន «ចេញ» (${session}) បានទេ! សូមចុះវត្តមាន «ចូល» វេននេះជាមុនសិន។`,
      });
      return;
    }

    // 6. Real-time window, max late check-in cutoff, min shift duration & max early check-out limits
    if (!isEvent) {
      if (db.settings.enforceTimeWindow !== false) {
        const openStart = db.settings.allowedStart || '06:30';
        const morningInEnd = db.settings.morningInEnd || '11:30';
        const aStart = db.settings.afternoonAllowedStart || '12:30';
        const afternoonInEnd = db.settings.afternoonInEnd || '17:00';
        const openEnd = db.settings.allowedEnd || '17:30';

        const openStartMins = timeToMins(openStart);
        const morningInEndMins = timeToMins(morningInEnd);
        const aStartMins = timeToMins(aStart);
        const afternoonInEndMins = timeToMins(afternoonInEnd);
        const openEndMins = timeToMins(openEnd);

        if (nowMins < openStartMins || nowMins > openEndMins) {
          res.status(400).json({
            success: false,
            message: `⛔ ក្រៅម៉ោងអនុញ្ញាតចុះវត្តមាន (${openStart} - ${openEnd}) • ពេលវេលាជាក់ស្ដែង៖ ${nowShort}`,
          });
          return;
        }

        if (!isAfternoon && type === 'ចូល' && (nowMins < openStartMins || nowMins > morningInEndMins)) {
          res.status(400).json({
            success: false,
            message: `⛔ ក្រៅម៉ោងអនុញ្ញាតចុះវត្តមាន «ចូល» វេនព្រឹក (${openStart} - ${morningInEnd}) • ពេលវេលាជាក់ស្ដែង៖ ${nowShort}`,
          });
          return;
        }

        if (!isAfternoon && nowMins >= aStartMins) {
          res.status(400).json({
            success: false,
            message: `⛔ ហួសពេលចុះវត្តមានវេនព្រឹកហើយ (បិទវេនព្រឹកត្រឹម ${aStart}) • ពេលវេលាជាក់ស្ដែង៖ ${nowShort}`,
          });
          return;
        }

        if (isAfternoon && type === 'ចូល' && (nowMins < aStartMins || nowMins > afternoonInEndMins)) {
          res.status(400).json({
            success: false,
            message: `⛔ ក្រៅម៉ោងអនុញ្ញាតចុះវត្តមាន «ចូល» វេនរសៀល (${aStart} - ${afternoonInEnd}) • ពេលវេលាជាក់ស្ដែង៖ ${nowShort}`,
          });
          return;
        }

        if (isAfternoon && nowMins < aStartMins) {
          res.status(400).json({
            success: false,
            message: `⛔ មិនទាន់ដល់ម៉ោងចុះវត្តមានវេនរសៀលទេ (បើកចាប់ពី ${aStart}) • ពេលវេលាជាក់ស្ដែង៖ ${nowShort}`,
          });
          return;
        }
      }

      if (type === 'ចូល') {
        const maxLate = Number(db.settings.maxLateCheckInMinutes ?? 120);
        const lateBy = nowMins - timeToMins(ruleIn);
        if (maxLate > 0 && lateBy > maxLate) {
          res.status(400).json({
            success: false,
            message: `⛔ បិទការចុះវត្តមាន «ចូល» ព្រោះហួសម៉ោងយឺតអតិបរមា ${maxLate} នាទី (ម៉ោងចូល ${ruleIn} • បច្ចុប្បន្ន ${nowShort})!`,
          });
          return;
        }
      } else if (type === 'ចេញ' && checkInRec) {
        const minDuration = Number(db.settings.minShiftDurationMinutes ?? 30);
        const elapsedMins = nowMins - timeToMins(checkInRec.time.slice(0, 5));
        if (minDuration > 0 && elapsedMins < minDuration) {
          res.status(400).json({
            success: false,
            message: `⛔ មិនអាចចុះវត្តមាន «ចេញ» ភ្លាមៗបានទេ! ត្រូវរង់ចាំយ៉ាងតិច ${minDuration} នាទីក្រោយម៉ោងចូល (${checkInRec.time.slice(0, 5)}) — ទើបបាន ${Math.max(0, elapsedMins)} នាទី។`,
          });
          return;
        }

        const maxEarly = Number(db.settings.maxEarlyCheckOutMinutes ?? 15);
        const ruleOutMins = timeToMins(ruleOut);
        const earlyBy = ruleOutMins - nowMins;
        if (maxEarly >= 0 && earlyBy > maxEarly) {
          const openOutMins = Math.max(0, ruleOutMins - maxEarly);
          const openOutHHMM = `${String(Math.floor(openOutMins / 60)).padStart(2, '0')}:${String(openOutMins % 60).padStart(2, '0')}`;
          res.status(400).json({
            success: false,
            message: `⛔ មិនទាន់ដល់ម៉ោងអនុញ្ញាតចុះវត្តមាន «ចេញ» ទេ! អាចចុះចេញបានចាប់ពីម៉ោង ${openOutHHMM} (មុនម៉ោង ${ruleOut} មិនលើស ${maxEarly} នាទី)។`,
          });
          return;
        }
      }
    }

    const lateGrace = Number(db.settings.lateGraceMinutes ?? 5);
    const earlyGrace = Number(db.settings.earlyOutGraceMinutes ?? 5);

    let statusText = 'ទាន់ពេល';
    if (isEvent) {
      statusText = type === 'ចេញ' ? 'បញ្ចប់កម្មវិធី' : 'ចូលរួមកម្មវិធី';
      if (matchedMtg?.timeIn && type === 'ចូល') {
        const diff = nowMins - timeToMins(matchedMtg.timeIn);
        if (diff > lateGrace) statusText = `មកយឺត ${diff} នាទី`;
      } else if (matchedMtg?.timeOut && type === 'ចេញ') {
        const earlyDiff = timeToMins(matchedMtg.timeOut) - nowMins;
        if (earlyDiff > earlyGrace) statusText = `ចេញមុន ${earlyDiff} នាទី`;
      }
    } else if (type === 'ចូល') {
      const diff = nowMins - timeToMins(ruleIn);
      if (diff > lateGrace) statusText = `មកយឺត ${diff} នាទី`;
    } else {
      const earlyDiff = timeToMins(ruleOut) - nowMins;
      if (earlyDiff > earlyGrace) statusText = `ចេញមុន ${earlyDiff} នាទី`;
      else statusText = 'ទាន់ពេល';
    }

    const distanceStr = hasValidCoords ? `${distanceMeters} m` : '0 m';
    const record: AttendanceRecord = {
      id: `ATT-${Date.now()}`,
      date: today,
      time: nowTime,
      employee: empNameResolved,
      session,
      type,
      status: statusText,
      distance: distanceStr,
      method,
      reason: activity,
      lat: hasValidCoords ? numLat : undefined,
      lon: hasValidCoords ? numLon : undefined,
    };

    db.attendance.unshift(record);

    const methodLower = String(method || '').toLowerCase();
    const methodLabel = methodLower.includes('qr')
      ? 'ស្កែន QR'
      : method === 'ប៊ូតុងផ្ទាល់' || !method
        ? 'ចុចផ្ទាល់'
        : `ចុចផ្ទាល់ (${method})`;
    const isLateOrEarly = statusText.includes('មកយឺត') || statusText.includes('ចេញមុន');
    const actionWord = type === 'ចេញ' ? 'ចេញ' : 'ចូល';
    const statusPrefix = isLateOrEarly
      ? statusText.includes('មកយឺត')
        ? '🟠 ចូលយឺត'
        : '🟠 ចេញមុន'
      : type === 'ចេញ'
        ? '🔵 វត្តមានចេញ'
        : '🟢 វត្តមានចូល';

    db.notifications.unshift({
      id: `NOTIF-ATT-${Date.now()}`,
      createdAt: getNowDateTime(),
      targetUser: 'LEADERSHIP',
      title: `${statusPrefix}៖ ${record.employee} (${nowShort})`,
      message: `${session} • ម៉ោង${actionWord}៖ ${nowShort} • ស្ថានភាព៖ ${statusText} • ចម្ងាយ៖ ${distanceStr} • មធ្យោបាយ៖ ${methodLabel}`,
      type: 'ATTENDANCE',
      refId: record.id,
      readBy: [],
    });

    saveDb(db);

    if (
      statusText.includes('មកយឺត') &&
      db.settings.telegramEnabled &&
      db.settings.telegramNotifyLate !== false
    ) {
      const orgTitle = escapeTelegramHtml(db.settings.orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ');
      const empHtml = escapeTelegramHtml(record.employee);
      const sessionHtml = escapeTelegramHtml(session);
      const statusHtml = escapeTelegramHtml(statusText);
      const methodHtml = escapeTelegramHtml(methodLabel);
      const textHtml =
        `🟠 <b>ជូនដំណឹងចុះវត្តមានយឺត</b>\n` +
        `🏛️ អង្គភាព៖ ${orgTitle}\n` +
        `👤 បុគ្គលិក៖ <b>${empHtml}</b>\n` +
        `📅 ថ្ងៃទី៖ ${today} • ⏰ ម៉ោងចូល៖ <b>${nowShort}</b>\n` +
        `📌 វេន៖ ${sessionHtml}\n` +
        `⚠️ ស្ថានភាព៖ <b>${statusHtml}</b>\n` +
        `📍 ចម្ងាយ៖ ${escapeTelegramHtml(distanceStr)} • មធ្យោបាយ៖ ${methodHtml}`;
      const yearHeader = String(req.headers['x-academic-year'] || req.query.academicYear || '').trim();
      void dispatchTelegramAdminAlert({
        event: 'LATE_ATTENDANCE',
        textHtml,
        academicYear: yearHeader,
        data: {
          recordId: record.id,
          employee: record.employee,
          date: today,
          time: nowShort,
          session,
          type,
          status: statusText,
          distance: distanceStr,
          method: methodLabel,
        },
      });
    }

    res.json({
      success: true,
      message: `កត់ត្រាវត្តមាន «${session} - ${type}» សម្រាប់ ${record.employee} (${statusText} • ចម្ងាយ ${distanceStr}) ជោគជ័យ!`,
      record,
    });
  });

  // ---------------- WORKING HOURS & TIMETABLE ----------------
  app.get('/api/work-hours', (req, res) => {
    const db = loadDb();
    const dateParam = String(req.query.date || getTodayYMD());
    const dayParam = String(req.query.day || '').trim();
    const hourParam = String(req.query.hour || 'ALL').trim();

    const khDays = ['អាទិត្យ', 'ចន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍'];
    const dObj = new Date(`${dateParam}T12:00:00`);
    const computedDay = Number.isNaN(dObj.getTime()) ? 'ចន្ទ' : khDays[dObj.getDay()];
    const activeDay = dayParam || computedDay;

    const now = new Date();
    const nowHour = now.getHours();
    const currentSlot = nowHour >= 7 && nowHour < 17 ? `${nowHour}-${nowHour + 1}` : '';

    const entries = db.timetable.filter((t) => {
      if (activeDay !== 'ALL' && t.day !== activeDay) return false;
      if (hourParam !== 'ALL' && t.hourSlot !== hourParam) return false;
      return true;
    });

    const onLeaveNames = new Set(
      db.leaveHistory
        .filter((l) => l.status === 'APPROVED' && l.startDate <= dateParam && l.returnDate >= dateParam)
        .map((l) => normalizeName(l.employee))
    );
    const onMissionNames = new Set(
      db.missions
        .filter((m) => m.fromDate <= dateParam && m.toDate >= dateParam)
        .map((m) => normalizeName(m.employee))
    );
    const checkedInToday = new Set(
      db.attendance
        .filter((a) => a.date === dateParam && a.type === 'ចូល')
        .map((a) => normalizeName(a.employee))
    );

    const enriched = entries.map((e) => {
      const emp = db.employees.find((x) => normalizeName(x.nameKh) === normalizeName(e.employee));
      const key = normalizeName(e.employee);
      let liveStatus = 'តាមកាលវិភាគ';
      if (onLeaveNames.has(key)) liveStatus = 'សុំច្បាប់';
      else if (onMissionNames.has(key)) liveStatus = 'បេសកកម្ម';
      else if (checkedInToday.has(key)) liveStatus = 'មានវត្តមាន';

      return {
        ...e,
        duty: emp?.duty || '',
        phone: emp?.phone || '',
        liveStatus,
      };
    });

    const scheduledEmpNames = new Set(entries.map((e) => normalizeName(e.employee)));
    const dowIdx = Number.isNaN(dObj.getTime()) ? new Date().getDay() : dObj.getDay();
    const adminDutyStaff = db.employees
      .filter((emp) => !emp.isDenied && !scheduledEmpNames.has(normalizeName(emp.nameKh)))
      .filter((emp) => {
        const rule = emp.dailySchedules?.[String(dowIdx)];
        if (rule?.isOff) return false;
        return /នាយក|លេខា|បណ្ណារក្ស|រដ្ឋបាល|ហេរញ្ញិក|បច្ចេកទេស|ការិយាល័យ/.test(`${emp.duty} ${emp.level}`);
      })
      .map((emp) => {
        const key = normalizeName(emp.nameKh);
        let liveStatus = 'បំពេញការងាររដ្ឋបាល';
        if (onLeaveNames.has(key)) liveStatus = 'សុំច្បាប់';
        else if (onMissionNames.has(key)) liveStatus = 'បេសកកម្ម';
        else if (checkedInToday.has(key)) liveStatus = 'មានវត្តមាន';
        return {
          id: emp.id,
          nameKh: emp.nameKh,
          duty: emp.duty || 'រដ្ឋបាល',
          phone: emp.phone || '',
          liveStatus,
        };
      });

    res.json({
      success: true,
      date: dateParam,
      day: activeDay,
      currentSlot,
      entries: enriched,
      adminDutyStaff,
      allTimetable: db.timetable,
    });
  });

  app.get('/api/work-hours/report', (req, res) => {
    const db = loadDb();
    const mode = String(req.query.mode || 'monthly'); // today | daily | monthly | yearly
    const dateParam = String(req.query.date || getTodayYMD());
    const monthParam = String(req.query.month || getTodayYMD().slice(0, 7));
    const yearParam = String(req.query.year || getTodayYMD().slice(0, 4));
    const empFilter = String(req.query.employee || 'ALL').trim();

    const matchesPeriod = (ymd: string) => {
      if (mode === 'today') return ymd === getTodayYMD();
      if (mode === 'daily') return ymd === dateParam;
      if (mode === 'yearly') return ymd.startsWith(yearParam);
      return ymd.startsWith(monthParam);
    };

    const filteredEmployees =
      empFilter && empFilter !== 'ALL'
        ? db.employees.filter((e) => normalizeName(e.nameKh) === normalizeName(empFilter))
        : db.employees;

    const toSeconds = (hms: string) => {
      const parts = (hms || '').split(':').map((n) => parseInt(n, 10) || 0);
      return (parts[0] || 0) * 3600 + (parts[1] || 0) * 60 + (parts[2] || 0);
    };

    const dailyLogs: Array<{
      date: string;
      employee: string;
      duty: string;
      mIn: string;
      mOut: string;
      mHours: number;
      aIn: string;
      aOut: string;
      aHours: number;
      totalHours: number;
    }> = [];

    const summary = filteredEmployees.map((emp, idx) => {
      const myAtt = db.attendance.filter(
        (a) =>
          normalizeName(a.employee) === normalizeName(emp.nameKh) &&
          matchesPeriod(a.date) &&
          a.status !== 'សុំច្បាប់' &&
          a.status !== 'បេសកកម្ម'
      );

      const byDate = new Map<string, AttendanceRecord[]>();
      myAtt.forEach((a) => {
        const list = byDate.get(a.date) || [];
        list.push(a);
        byDate.set(a.date, list);
      });

      let mTotalSec = 0;
      let aTotalSec = 0;
      let workedDays = 0;

      Array.from(byDate.entries())
        .sort((a, b) => b[0].localeCompare(a[0]))
        .forEach(([dStr, recs]) => {
          const mIns = recs.filter((r) => r.session.includes('ព្រឹក') && r.type === 'ចូល').map((r) => r.time).sort();
          const mOuts = recs.filter((r) => r.session.includes('ព្រឹក') && r.type === 'ចេញ').map((r) => r.time).sort();
          const aIns = recs.filter((r) => r.session.includes('រសៀល') && r.type === 'ចូល').map((r) => r.time).sort();
          const aOuts = recs.filter((r) => r.session.includes('រសៀល') && r.type === 'ចេញ').map((r) => r.time).sort();

          const mIn = mIns[0] || '';
          const mOut = mOuts[mOuts.length - 1] || '';
          const aIn = aIns[0] || '';
          const aOut = aOuts[aOuts.length - 1] || '';

          const mSec = mIn && mOut && toSeconds(mOut) > toSeconds(mIn) ? toSeconds(mOut) - toSeconds(mIn) : 0;
          const aSec = aIn && aOut && toSeconds(aOut) > toSeconds(aIn) ? toSeconds(aOut) - toSeconds(aIn) : 0;

          if (mIn || aIn || mSec > 0 || aSec > 0) workedDays++;
          mTotalSec += mSec;
          aTotalSec += aSec;

          dailyLogs.push({
            date: dStr,
            employee: emp.nameKh,
            duty: emp.duty || 'បុគ្គលិក',
            mIn: mIn ? mIn.slice(0, 5) : '-',
            mOut: mOut ? mOut.slice(0, 5) : '-',
            mHours: Number((mSec / 3600).toFixed(2)),
            aIn: aIn ? aIn.slice(0, 5) : '-',
            aOut: aOut ? aOut.slice(0, 5) : '-',
            aHours: Number((aSec / 3600).toFixed(2)),
            totalHours: Number(((mSec + aSec) / 3600).toFixed(2)),
          });
        });

      const mHours = Number((mTotalSec / 3600).toFixed(2));
      const aHours = Number((aTotalSec / 3600).toFixed(2));
      return {
        no: idx + 1,
        employee: emp.nameKh,
        duty: emp.duty || 'បុគ្គលិក',
        workedDays,
        morningHours: mHours,
        afternoonHours: aHours,
        totalHours: Number((mHours + aHours).toFixed(2)),
      };
    });

    res.json({
      success: true,
      mode,
      summary,
      dailyLogs: dailyLogs.sort((a, b) => b.date.localeCompare(a.date)),
    });
  });

  function buildDefaultDailyMap(emp?: { morningIn?: string; morningOut?: string; afternoonIn?: string; afternoonOut?: string; dailySchedules?: Record<string, any> }, globalDays?: Record<string, any>) {
    const out: Record<string, any> = {};
    for (let d = 0; d <= 6; d++) {
      const k = String(d);
      const g = globalDays?.[k] || {
        isOff: d === 0,
        morningOff: false,
        morningIn: '07:00',
        morningOut: '11:30',
        afternoonOff: false,
        afternoonIn: '13:30',
        afternoonOut: '17:00',
      };
      const existing = emp?.dailySchedules?.[k];
      out[k] = existing
        ? { ...g, ...existing }
        : {
            ...g,
            morningIn: emp?.morningIn || g.morningIn,
            morningOut: emp?.morningOut || g.morningOut,
            afternoonIn: emp?.afternoonIn || g.afternoonIn,
            afternoonOut: emp?.afternoonOut || g.afternoonOut,
          };
    }
    return out;
  }

  function normClass(raw: string): string {
    const kh = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
    return String(raw || '')
      .replace(/[០-៩]/g, (c) => {
        const i = kh.indexOf(c);
        return i >= 0 ? String(i) : c;
      })
      .replace(/\s+/g, '')
      .toUpperCase();
  }

  app.get('/api/timetable', (_req, res) => {
    const db = loadDb();
    const globalDays = buildDefaultDailyMap(undefined, db.settings.globalDailySchedules);
    const employees = db.employees.map((e) => ({
      id: e.id,
      nameKh: e.nameKh,
      duty: e.duty,
      subject: e.subject,
      homeroomClass: e.homeroomClass,
      morningIn: e.morningIn,
      morningOut: e.morningOut,
      afternoonIn: e.afternoonIn,
      afternoonOut: e.afternoonOut,
      offDates: e.offDates || '',
      isDenied: Boolean(e.isDenied),
      days: buildDefaultDailyMap(e, globalDays),
    }));

    res.json({
      success: true,
      entries: db.timetable,
      employees,
      globalDays,
      allowEmpScheduleEdit: db.settings.allowEmpScheduleEdit !== false,
    });
  });

  app.post('/api/timetable', (req, res) => {
    const db = loadDb();
    const { id, employee, day, hourSlot, subject, gradeClass, room, note } = req.body || {};
    if (!employee || !day || !hourSlot) {
      res.status(400).json({ success: false, message: 'សូមបំពេញឈ្មោះ ថ្ងៃ និងម៉ោងបង្រៀន!' });
      return;
    }
    if (id) {
      const idx = db.timetable.findIndex((t) => t.id === id);
      if (idx !== -1) {
        db.timetable[idx] = { id, employee, day, hourSlot, subject: subject || '', gradeClass: normClass(gradeClass || ''), room: room || '', note: note || '' };
        saveDb(db);
        res.json({ success: true, message: 'កែប្រែកាលវិភាគជោគជ័យ!', entry: db.timetable[idx] });
        return;
      }
    }
    const entry = {
      id: `TT-${Date.now()}`,
      employee,
      day,
      hourSlot,
      subject: subject || '',
      gradeClass: normClass(gradeClass || ''),
      room: room || '',
      note: note || '',
    };
    db.timetable.unshift(entry);
    saveDb(db);
    res.json({ success: true, message: 'បន្ថែមកាលវិភាគជោគជ័យ!', entry });
  });

  app.post('/api/timetable/employee', (req, res) => {
    const db = loadDb();
    const { empName, entries, isAdmin, currentUserName } = req.body || {};
    if (!empName || !Array.isArray(entries)) {
      res.status(400).json({ success: false, message: 'ទិន្នន័យកាលវិភាគមិនត្រឹមត្រូវ!' });
      return;
    }
    const allowEdit = Boolean(isAdmin) || (db.settings.allowEmpScheduleEdit !== false && normalizeName(empName) === normalizeName(currentUserName || ''));
    if (!allowEdit) {
      res.status(403).json({ success: false, message: '🔒 Admin មិនទាន់បើកសិទ្ធិឱ្យបុគ្គលិកកែប្រែកាលវិភាគដោយខ្លួនឯងទេ!' });
      return;
    }

    const otherEntries = db.timetable.filter((t) => normalizeName(t.employee) !== normalizeName(empName));
    const cleaned = entries
      .filter((e: any) => e && e.day && e.hourSlot && (e.subject || e.gradeClass))
      .map((e: any, i: number) => ({
        id: e.id || `TT-${Date.now()}-${i}`,
        employee: empName,
        day: String(e.day),
        hourSlot: String(e.hourSlot),
        subject: String(e.subject || '').trim(),
        gradeClass: normClass(e.gradeClass || ''),
        room: String(e.room || ''),
        note: String(e.note || 'កាលវិភាគបង្រៀនប្រចាំសប្តាហ៍'),
      }));

    db.timetable = [...otherEntries, ...cleaned];
    saveDb(db);
    res.json({ success: true, message: `បានរក្សាទុកកាលវិភាគរបស់ ${empName} (${cleaned.length} ម៉ោង) ជោគជ័យ!` });
  });

  app.post('/api/timetable/class', (req, res) => {
    const db = loadDb();
    const { gradeClass, entries, isAdmin } = req.body || {};
    if (!isAdmin) {
      res.status(403).json({ success: false, message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចកែប្រែកាលវិភាគតាមថ្នាក់បាន!' });
      return;
    }
    const targetCls = normClass(gradeClass || '');
    if (!targetCls || !Array.isArray(entries)) {
      res.status(400).json({ success: false, message: 'ទិន្នន័យកាលវិភាគថ្នាក់មិនត្រឹមត្រូវ!' });
      return;
    }

    const otherEntries = db.timetable.filter((t) => normClass(t.gradeClass) !== targetCls);
    const cleaned = entries
      .filter((e: any) => e && e.day && e.hourSlot && (e.employee || e.subject))
      .map((e: any, i: number) => ({
        id: e.id || `TTC-${Date.now()}-${i}`,
        employee: String(e.employee || '').trim(),
        day: String(e.day),
        hourSlot: String(e.hourSlot),
        subject: String(e.subject || '').trim(),
        gradeClass: targetCls,
        room: String(e.room || ''),
        note: String(e.note || 'កាលវិភាគតាមថ្នាក់'),
      }));

    db.timetable = [...otherEntries, ...cleaned];
    saveDb(db);
    res.json({ success: true, message: `បានរក្សាទុកកាលវិភាគថ្នាក់ ${targetCls} (${cleaned.length} ម៉ោង) ជោគជ័យ!` });
  });

  app.delete('/api/timetable/:id', (req, res) => {
    const db = loadDb();
    db.timetable = db.timetable.filter((t) => t.id !== req.params.id);
    saveDb(db);
    res.json({ success: true, message: 'បានលុបកាលវិភាគ!' });
  });

  app.post('/api/timetable/import', (req, res) => {
    const { isAdmin, rows, mode = 'replace' } = req.body || {};
    if (!isAdmin) {
      res.status(403).json({ success: false, message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចនាំចូលកាលវិភាគ Excel!' });
      return;
    }
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ success: false, message: 'មិនមានទិន្នន័យកាលវិភាគក្នុងឯកសារ Excel ទេ!' });
      return;
    }
    const db = loadDb();
    if (mode !== 'merge') db.timetable = [];
    let count = 0;
    const pick = (r: Record<string, any>, keys: string[]) => {
      for (const k of keys) {
        if (r[k] !== undefined && String(r[k]).trim() !== '') return String(r[k]).trim();
      }
      return '';
    };
    rows.forEach((raw: any, i: number) => {
      const employee = cleanKhmerText(pick(raw, ['employee', 'គ្រូបង្រៀន', 'ឈ្មោះគ្រូ', 'បុគ្គលិក', 'ឈ្មោះបុគ្គលិក']));
      const day = cleanKhmerText(pick(raw, ['day', 'ថ្ងៃ', 'ថ្ងៃបង្រៀន']));
      const hourSlot = cleanKhmerText(pick(raw, ['hourSlot', 'ម៉ោង', 'ម៉ោងបង្រៀន', 'ចន្លោះម៉ោង']));
      const subject = cleanKhmerText(pick(raw, ['subject', 'មុខវិជ្ជា']));
      const gradeClass = normClass(pick(raw, ['gradeClass', 'ថ្នាក់', 'ថ្នាក់រៀន', 'class']));
      const room = cleanKhmerText(pick(raw, ['room', 'បន្ទប់']));
      const note = cleanKhmerText(pick(raw, ['note', 'ផ្សេងៗ', 'កំណត់សម្គាល់']));
      if (!day || !hourSlot || (!employee && !gradeClass && !subject)) return;
      const existingIdx = db.timetable.findIndex(
        (t) =>
          t.day === day &&
          t.hourSlot === hourSlot &&
          (employee ? normalizeName(t.employee) === normalizeName(employee) : normClass(t.gradeClass) === gradeClass)
      );
      const entry = {
        id: existingIdx !== -1 ? db.timetable[existingIdx].id : `TT-XL-${Date.now()}-${i}`,
        employee,
        day,
        hourSlot,
        subject,
        gradeClass,
        room,
        note: note || 'នាំចូលពី Excel',
      };
      if (existingIdx !== -1) db.timetable[existingIdx] = entry;
      else db.timetable.unshift(entry);
      count++;
    });
    saveDb(db);
    res.json({ success: true, count, message: `បាននាំចូលកាលវិភាគចំនួន ${count} ម៉ោងពី Excel ជោគជ័យ!` });
  });

  // ---------------- SCHEDULES ----------------
  app.post('/api/schedules/save', (req, res) => {
    const db = loadDb();
    const {
      targetName,
      employeeName,
      offDates,
      days,
      morningIn,
      morningOut,
      afternoonIn,
      afternoonOut,
      isDenied,
      dailySchedules,
      isAdmin,
      currentUserName,
    } = req.body || {};

    const resolvedTarget = targetName || employeeName || '';
    const daysMap = days || dailySchedules;

    if (resolvedTarget === 'ALL') {
      if (!isAdmin) {
        res.status(403).json({ success: false, message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចកំណត់កាលវិភាគរួម (ALL)!' });
        return;
      }
      if (daysMap) {
        db.settings.globalDailySchedules = daysMap;
        const mon = daysMap['1'] || daysMap['2'];
        db.employees.forEach((emp) => {
          emp.dailySchedules = JSON.parse(JSON.stringify(daysMap));
          if (mon) {
            if (mon.morningIn) emp.morningIn = mon.morningIn;
            if (mon.morningOut) emp.morningOut = mon.morningOut;
            if (mon.afternoonIn) emp.afternoonIn = mon.afternoonIn;
            if (mon.afternoonOut) emp.afternoonOut = mon.afternoonOut;
          }
        });
      }
      saveDb(db);
      res.json({ success: true, message: 'បានរក្សាទុកកាលវិភាគម៉ោងចូល-ចេញរួមសម្រាប់បុគ្គលិកទាំងអស់ជោគជ័យ!' });
      return;
    }

    const allowEdit =
      Boolean(isAdmin) ||
      (db.settings.allowEmpScheduleEdit !== false &&
        normalizeName(resolvedTarget) === normalizeName(currentUserName || resolvedTarget));
    if (!allowEdit) {
      res.status(403).json({ success: false, message: '🔒 Admin មិនទាន់បើកសិទ្ធិឱ្យបុគ្គលិកកែប្រែម៉ោងការងារផ្ទាល់ខ្លួនទេ!' });
      return;
    }

    const emp = db.employees.find((e) => normalizeName(e.nameKh) === normalizeName(resolvedTarget));
    if (!emp) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញបុគ្គលិក!' });
      return;
    }
    if (morningIn !== undefined) emp.morningIn = morningIn;
    if (morningOut !== undefined) emp.morningOut = morningOut;
    if (afternoonIn !== undefined) emp.afternoonIn = afternoonIn;
    if (afternoonOut !== undefined) emp.afternoonOut = afternoonOut;
    if (offDates !== undefined) emp.offDates = String(offDates || '');
    if (isDenied !== undefined && isAdmin) emp.isDenied = Boolean(isDenied);
    if (daysMap !== undefined) {
      emp.dailySchedules = daysMap;
      const mon = daysMap['1'] || daysMap['2'];
      if (mon) {
        if (mon.morningIn) emp.morningIn = mon.morningIn;
        if (mon.morningOut) emp.morningOut = mon.morningOut;
        if (mon.afternoonIn) emp.afternoonIn = mon.afternoonIn;
        if (mon.afternoonOut) emp.afternoonOut = mon.afternoonOut;
      }
    }
    saveDb(db);
    res.json({ success: true, message: `បានរក្សាទុកម៉ោងការងាររបស់ ${emp.nameKh} ជោគជ័យ!` });
  });

  // ---------------- LEAVES (v5 rules + v6 same-day sessionPeriod, 1 session = 1 day) ----------------
  const LEAVE_RULES_SRV = [
    { code: 'short', name: 'រយៈពេលខ្លី', maxDaysPerRequest: 7, maxTimesPerYear: 0, maxDaysPerYear: 0, genderRestriction: 'ALL' },
    { code: 'annual', name: 'ប្រចាំឆ្នាំ', maxDaysPerRequest: 15, maxTimesPerYear: 0, maxDaysPerYear: 15, genderRestriction: 'ALL' },
    { code: 'maternity', name: 'លំហែមាតុភាព', maxDaysPerRequest: 90, maxTimesPerYear: 0, maxDaysPerYear: 0, genderRestriction: 'ស្រី' },
    { code: 'sick', name: 'ព្យាបាលជំងឺ', maxDaysPerRequest: 30, maxTimesPerYear: 2, maxDaysPerYear: 60, genderRestriction: 'ALL' },
    { code: 'personal', name: 'ផ្ទាល់ខ្លួន', maxDaysPerRequest: 730, maxTimesPerYear: 0, maxDaysPerYear: 0, genderRestriction: 'ALL' },
  ];

  app.get('/api/leaves', (_req, res) => {
    const db = loadDb();
    res.json({ success: true, leaves: db.leaveHistory, settings: db.leaveSettings, rules: LEAVE_RULES_SRV });
  });

  app.post('/api/leaves', (req, res) => {
    const db = loadDb();
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);
    const { employee: rawEmployee, leaveType, startDate, returnDate, sessionPeriod, reason } = req.body || {};
    const canProxy = headerActor ? isFinanceOrLeadershipActor(db, headerActor) : true;
    const employee = headerActor && !canProxy ? headerActor : String(rawEmployee || '').trim();
    if (!employee || !leaveType || !startDate || !returnDate || !reason) {
      res.status(400).json({ success: false, message: 'សូមបំពេញព័ត៌មានសុំច្បាប់ឱ្យបានគ្រប់គ្រាន់!' });
      return;
    }
    if (returnDate < startDate) {
      res.status(400).json({ success: false, message: 'ថ្ងៃចូលបម្រើការវិញមិនត្រូវមុនថ្ងៃចាប់ផ្ដើមទេ!' });
      return;
    }

    const emp = db.employees.find((e) => normalizeName(e.nameKh) === normalizeName(employee));
    const rule = LEAVE_RULES_SRV.find((r) => r.name === leaveType || r.code === leaveType);
    const isSameDay = startDate === returnDate;
    const days = calcLeaveDays(startDate, returnDate); // v6: 1 session = 1 day

    if (rule) {
      if (rule.genderRestriction !== 'ALL' && emp && emp.gender !== rule.genderRestriction) {
        res.status(400).json({
          success: false,
          message: `⛔ ប្រភេទច្បាប់ «${rule.name}» អនុញ្ញាតសម្រាប់តែបុគ្គលិកភេទ${rule.genderRestriction}ប៉ុណ្ណោះ!`,
        });
        return;
      }
      if (rule.maxDaysPerRequest > 0 && days > rule.maxDaysPerRequest) {
        res.status(400).json({
          success: false,
          message: `⛔ ប្រភេទច្បាប់ «${rule.name}» សុំបានយ៉ាងយូរត្រឹម ${rule.maxDaysPerRequest} ថ្ងៃ/ដង!`,
        });
        return;
      }
      const reqYear = startDate.slice(0, 4);
      const sameTypeYear = db.leaveHistory.filter(
        (l) =>
          normalizeName(l.employee) === normalizeName(employee) &&
          l.status !== 'REJECTED' &&
          l.startDate.startsWith(reqYear) &&
          (l.leaveType === rule.name || l.leaveType === leaveType)
      );
      if (rule.maxTimesPerYear > 0 && sameTypeYear.length >= rule.maxTimesPerYear) {
        res.status(400).json({
          success: false,
          message: `⛔ ប្រភេទច្បាប់ «${rule.name}» អនុញ្ញាតអតិបរមា ${rule.maxTimesPerYear} ដង/ឆ្នាំ!`,
        });
        return;
      }
      const usedTypeDays = sameTypeYear.reduce((s, l) => s + (Number(l.days) || 1), 0);
      if (rule.maxDaysPerYear > 0 && usedTypeDays + days > rule.maxDaysPerYear) {
        res.status(400).json({
          success: false,
          message: `⛔ ប្រភេទច្បាប់ «${rule.name}» លើសចំនួនសរុប ${rule.maxDaysPerYear} ថ្ងៃ/ឆ្នាំ!`,
        });
        return;
      }
    }

    // Prevent overlapping leave requests on the same date(s)
    const reqEnd = effectiveLeaveEndYMD(startDate, returnDate);
    const overlap = db.leaveHistory.find((l) => {
      if (normalizeName(l.employee) !== normalizeName(employee) || l.status === 'REJECTED') return false;
      const existEnd = effectiveLeaveEndYMD(l.startDate, l.returnDate);
      return startDate <= existEnd && l.startDate <= reqEnd;
    });
    if (overlap) {
      res.status(400).json({
        success: false,
        message: `⛔ ហាមសុំជាន់ថ្ងៃដដែល! មានសំណើច្បាប់ថ្ងៃទី ${overlap.startDate} រួចហើយ។`,
      });
      return;
    }

    const finalSession = isSameDay ? sessionPeriod || 'ពេញមួយថ្ងៃ' : '';

    const rec: LeaveRecord = {
      id: `LV-${Date.now()}`,
      createdAt: getNowDateTime(),
      employee,
      leaveType: rule ? rule.name : leaveType,
      startDate,
      returnDate,
      sessionPeriod: finalSession as LeaveRecord['sessionPeriod'],
      days,
      reason,
      status: 'PENDING',
    };
    db.leaveHistory.unshift(rec);
    db.notifications.unshift({
      id: `NOTIF-${Date.now()}`,
      createdAt: getNowDateTime(),
      targetUser: 'ADMIN',
      title: `ពាក្យសុំច្បាប់ថ្មីពី ${employee}`,
      message: `${rec.leaveType} (${startDate}${isSameDay ? ` • ${finalSession}` : ` ➔ ចូលវិញ ${returnDate}`}) — ${days} ថ្ងៃ`,
      type: 'LEAVE',
      refId: rec.id,
      readBy: [],
    });
    saveDb(db);

    if (db.settings.telegramEnabled && db.settings.telegramNotifyLeave !== false) {
      const orgTitle = escapeTelegramHtml(db.settings.orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ');
      const dateDesc = isSameDay
        ? `${startDate} (${escapeTelegramHtml(finalSession)})`
        : `${startDate} ➔ ចូលវិញ ${returnDate}`;
      const textHtml =
        `📝 <b>សំណើពាក្យសុំច្បាប់ថ្មី</b>\n` +
        `🏛️ អង្គភាព៖ ${orgTitle}\n` +
        `👤 បុគ្គលិក៖ <b>${escapeTelegramHtml(employee)}</b>\n` +
        `📂 ប្រភេទច្បាប់៖ <b>${escapeTelegramHtml(rec.leaveType)}</b>\n` +
        `📅 កាលបរិច្ឆេទ៖ ${dateDesc} (${days} ថ្ងៃ)\n` +
        `💬 មូលហេតុ៖ ${escapeTelegramHtml(reason)}\n` +
        `⏳ ស្ថានភាព៖ រង់ចាំការអនុម័ត`;
      const yearHeader = String(req.headers['x-academic-year'] || req.query.academicYear || '').trim();
      void dispatchTelegramAdminAlert({
        event: 'NEW_LEAVE_REQUEST',
        textHtml,
        academicYear: yearHeader,
        data: {
          leaveId: rec.id,
          employee,
          leaveType: rec.leaveType,
          startDate,
          returnDate,
          sessionPeriod: finalSession,
          days,
          reason,
          status: rec.status,
        },
      });
    }

    res.json({ success: true, message: 'បានបញ្ជូនពាក្យសុំច្បាប់ជោគជ័យ!', record: rec });
  });

  app.post('/api/leaves/:id/action', (req, res) => {
    const db = loadDb();
    const { action, approver, rejectReason } = req.body || {};
    const rec = db.leaveHistory.find((l) => l.id === req.params.id);
    if (!rec) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញពាក្យសុំច្បាប់!' });
      return;
    }
    const perm = canApproveLeaveRecord(db, String(approver || ''), rec.employee);
    if (!perm.allowed) {
      res.status(403).json({
        success: false,
        message: perm.reason || '⛔ អ្នកមិនមានសិទ្ធិអនុម័តពាក្យសុំច្បាប់នេះទេ!',
      });
      return;
    }

    rec.status = action === 'APPROVED' ? 'APPROVED' : 'REJECTED';
    rec.approver = approver || 'Admin';
    rec.actionTime = getNowDateTime();
    rec.rejectReason = action === 'REJECTED' ? rejectReason || '' : '';

    db.notifications.unshift({
      id: `NOTIF-${Date.now()}`,
      createdAt: getNowDateTime(),
      targetUser: rec.employee,
      title: action === 'APPROVED' ? '✅ ពាក្យសុំច្បាប់ត្រូវបានអនុម័ត' : '❌ ពាក្យសុំច្បាប់ត្រូវបានបដិសេធ',
      message: `${rec.leaveType} (${rec.startDate}${rec.sessionPeriod ? ` • ${rec.sessionPeriod}` : ''}) ដោយ ${rec.approver}`,
      type: 'LEAVE',
      refId: rec.id,
      readBy: [],
    });
    saveDb(db);
    res.json({ success: true, message: 'បានធ្វើបច្ចុប្បន្នភាពពាក្យសុំច្បាប់!', record: rec });
  });

  app.delete('/api/leaves/:id', (req, res) => {
    const db = loadDb();
    db.leaveHistory = db.leaveHistory.filter((l) => l.id !== req.params.id);
    saveDb(db);
    res.json({ success: true, message: 'បានលុបកំណត់ត្រាសុំច្បាប់!' });
  });

  app.post('/api/leaves/settings', (req, res) => {
    const db = loadDb();
    db.leaveSettings = { ...db.leaveSettings, ...req.body };
    saveDb(db);
    res.json({ success: true, message: 'បានរក្សាទុកការកំណត់ច្បាប់!', settings: db.leaveSettings });
  });

  app.post('/api/leaves/import', (req, res) => {
    const { isAdmin, rows, mode = 'replace' } = req.body || {};
    if (!isAdmin) {
      res.status(403).json({ success: false, message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចនាំចូលបញ្ជីសុំច្បាប់ Excel!' });
      return;
    }
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ success: false, message: 'មិនមានទិន្នន័យសុំច្បាប់ក្នុងឯកសារ Excel ទេ!' });
      return;
    }
    const db = loadDb();
    if (mode !== 'merge') db.leaveHistory = [];
    const pick = (r: Record<string, any>, keys: string[]) => {
      for (const k of keys) {
        if (r[k] !== undefined && String(r[k]).trim() !== '') return String(r[k]).trim();
      }
      return '';
    };
    let count = 0;
    rows.forEach((raw: any, i: number) => {
      const employee = cleanKhmerText(pick(raw, ['employee', 'ឈ្មោះបុគ្គលិក', 'បុគ្គលិក', 'ឈ្មោះ']));
      const leaveType = cleanKhmerText(pick(raw, ['leaveType', 'ប្រភេទច្បាប់', 'ប្រភេទ'])) || 'រយៈពេលខ្លី';
      const startDate = pick(raw, ['startDate', 'ថ្ងៃចាប់ផ្ដើម', 'ចាប់ពីថ្ងៃ']).slice(0, 10);
      const returnDate = (pick(raw, ['returnDate', 'ថ្ងៃចូលវិញ', 'ដល់ថ្ងៃ']) || startDate).slice(0, 10);
      const sessionPeriod = cleanKhmerText(pick(raw, ['sessionPeriod', 'វេន'])) as LeaveRecord['sessionPeriod'];
      const reason = cleanKhmerText(pick(raw, ['reason', 'មូលហេតុ'])) || 'នាំចូលពី Excel';
      const statusRaw = pick(raw, ['status', 'ស្ថានភាព']).toUpperCase();
      const status: LeaveRecord['status'] =
        statusRaw === 'APPROVED' || statusRaw.includes('អនុម័ត')
          ? 'APPROVED'
          : statusRaw === 'REJECTED' || statusRaw.includes('បដិសេធ')
            ? 'REJECTED'
            : 'APPROVED';
      if (!employee || !startDate) return;
      const days = Number(pick(raw, ['days', 'ចំនួនថ្ងៃ'])) || calcLeaveDays(startDate, returnDate);
      const dup = db.leaveHistory.some(
        (l) => normalizeName(l.employee) === normalizeName(employee) && l.startDate === startDate && l.leaveType === leaveType
      );
      if (dup) return;
      db.leaveHistory.unshift({
        id: `LV-XL-${Date.now()}-${i}`,
        createdAt: getNowDateTime(),
        employee,
        leaveType,
        startDate,
        returnDate,
        sessionPeriod: startDate === returnDate ? sessionPeriod || 'ពេញមួយថ្ងៃ' : '',
        days,
        reason,
        status,
        approver: pick(raw, ['approver', 'អ្នកអនុម័ត']) || 'Admin (Excel)',
        actionTime: getNowDateTime(),
      });
      count++;
    });
    saveDb(db);
    res.json({ success: true, count, message: `បាននាំចូលប្រវត្តិសុំច្បាប់ចំនួន ${count} កំណត់ត្រាពី Excel ជោគជ័យ!` });
  });

  // ---------------- MISSIONS (v6: same-day sessionPeriod, 1 session = 1 day) ----------------
  app.get('/api/missions', (_req, res) => {
    const db = loadDb();
    res.json({ success: true, missions: db.missions });
  });

  app.post('/api/missions', (req, res) => {
    const db = loadDb();
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);
    const { id, employee: rawEmployee, missionName, location, refLetter, fromDate, toDate, sessionPeriod, assignedBy, note } = req.body || {};
    const canProxy = headerActor ? isFinanceOrLeadershipActor(db, headerActor) : true;
    const employee = headerActor && !canProxy ? headerActor : String(rawEmployee || '').trim();
    if (!employee || !missionName || !fromDate || !toDate) {
      res.status(400).json({ success: false, message: 'សូមបំពេញព័ត៌មានបេសកកម្មឱ្យបានគ្រប់គ្រាន់!' });
      return;
    }
    const isSameDay = fromDate === toDate;
    const days = calcDaysInclusive(fromDate, toDate);
    const finalSession = isSameDay ? sessionPeriod || 'ពេញមួយថ្ងៃ' : '';

    if (id) {
      const idx = db.missions.findIndex((m) => m.id === id);
      if (idx !== -1) {
        db.missions[idx] = {
          ...db.missions[idx],
          employee,
          missionName,
          location: location || '',
          refLetter: refLetter || '',
          fromDate,
          toDate,
          sessionPeriod: finalSession as MissionRecord['sessionPeriod'],
          days,
          assignedBy: assignedBy || db.missions[idx].assignedBy || 'Admin',
          note: note || '',
        };
        saveDb(db);
        res.json({ success: true, message: 'បានកែប្រែបេសកកម្មជោគជ័យ!', record: db.missions[idx] });
        return;
      }
    }

    const rec: MissionRecord = {
      id: `MS-${Date.now()}`,
      createdAt: getNowDateTime(),
      employee,
      missionName,
      location: location || '',
      refLetter: refLetter || '',
      fromDate,
      toDate,
      sessionPeriod: finalSession as MissionRecord['sessionPeriod'],
      days,
      assignedBy: assignedBy || 'Admin',
      note: note || '',
    };
    db.missions.unshift(rec);
    db.notifications.unshift({
      id: `NOTIF-MS-${Date.now()}`,
      createdAt: getNowDateTime(),
      targetUser: 'ALL',
      title: `✈️ បេសកកម្មថ្មី៖ ${employee}`,
      message: `${missionName}${location ? ` • ទីតាំង៖ ${location}` : ''} (${fromDate}${isSameDay ? ` • ${finalSession}` : ` ដល់ ${toDate}`}) — ${days} ថ្ងៃ`,
      type: 'MISSION',
      refId: rec.id,
      readBy: [],
    });
    saveDb(db);
    res.json({ success: true, message: 'បានកត់ត្រាបេសកកម្មជោគជ័យ!', record: rec });
  });

  app.delete('/api/missions/:id', (req, res) => {
    const db = loadDb();
    db.missions = db.missions.filter((m) => m.id !== req.params.id);
    saveDb(db);
    res.json({ success: true, message: 'បានលុបបេសកកម្ម!' });
  });

  app.post('/api/missions/import', (req, res) => {
    const { isAdmin, rows, mode = 'replace' } = req.body || {};
    if (!isAdmin) {
      res.status(403).json({ success: false, message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចនាំចូលបេសកកម្ម Excel!' });
      return;
    }
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ success: false, message: 'មិនមានទិន្នន័យបេសកកម្មក្នុងឯកសារ Excel ទេ!' });
      return;
    }
    const db = loadDb();
    if (mode !== 'merge') db.missions = [];
    const pick = (r: Record<string, any>, keys: string[]) => {
      for (const k of keys) {
        if (r[k] !== undefined && String(r[k]).trim() !== '') return String(r[k]).trim();
      }
      return '';
    };
    let count = 0;
    rows.forEach((raw: any, i: number) => {
      const employee = cleanKhmerText(pick(raw, ['employee', 'ឈ្មោះបុគ្គលិក', 'បុគ្គលិក', 'ឈ្មោះ']));
      const missionName = cleanKhmerText(pick(raw, ['missionName', 'ឈ្មោះបេសកកម្ម', 'បេសកកម្ម', 'កម្មវត្ថុ']));
      const location = cleanKhmerText(pick(raw, ['location', 'ទីកន្លែង', 'ទីតាំង']));
      const refLetter = cleanKhmerText(pick(raw, ['refLetter', 'លិខិតយោង', 'លេខលិខិត']));
      const fromDate = pick(raw, ['fromDate', 'ចាប់ពីថ្ងៃ', 'ថ្ងៃចាប់ផ្ដើម']).slice(0, 10);
      const toDate = (pick(raw, ['toDate', 'ដល់ថ្ងៃ', 'ថ្ងៃបញ្ចប់']) || fromDate).slice(0, 10);
      if (!employee || !missionName || !fromDate) return;
      const days = Number(pick(raw, ['days', 'ចំនួនថ្ងៃ'])) || calcDaysInclusive(fromDate, toDate);
      const dup = db.missions.some(
        (m) => normalizeName(m.employee) === normalizeName(employee) && m.fromDate === fromDate && m.missionName === missionName
      );
      if (dup) return;
      db.missions.unshift({
        id: `MS-XL-${Date.now()}-${i}`,
        createdAt: getNowDateTime(),
        employee,
        missionName,
        location,
        refLetter,
        fromDate,
        toDate,
        sessionPeriod: fromDate === toDate ? ((cleanKhmerText(pick(raw, ['sessionPeriod', 'វេន'])) || 'ពេញមួយថ្ងៃ') as MissionRecord['sessionPeriod']) : '',
        days,
        assignedBy: cleanKhmerText(pick(raw, ['assignedBy', 'អ្នកចាត់តាំង'])) || 'Admin (Excel)',
        note: cleanKhmerText(pick(raw, ['note', 'កំណត់សម្គាល់'])),
      });
      count++;
    });
    saveDb(db);
    res.json({ success: true, count, message: `បាននាំចូលបេសកកម្មចំនួន ${count} កំណត់ត្រាពី Excel ជោគជ័យ!` });
  });

  const sanitizeProfilePhotoUrl = (raw: unknown): { ok: boolean; value: string; error?: string } => {
    const s = String(raw ?? '').trim();
    if (!s) return { ok: true, value: '' };
    if (s.length > 1_500_000) {
      return { ok: false, value: '', error: 'ទំហំរូបភាពធំពេក! សូមប្រើរូបភាពទំហំតូចជាង 1.5MB។' };
    }
    if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(s) || /^https?:\/\//i.test(s)) {
      return { ok: true, value: s };
    }
    return { ok: false, value: '', error: 'ទម្រង់រូបភាពប្រវត្តិរូបមិនត្រឹមត្រូវទេ!' };
  };

  // Simple sliding-window per-IP rate limiter for AI photo inspection & public QR photo upload
  const photoRouteHits = new Map<string, number[]>();
  const checkPhotoRateLimit = (ip: string, bucket: string, maxReq: number, windowMs: number): boolean => {
    const key = `${bucket}:${ip || 'unknown'}`;
    const now = Date.now();
    const recent = (photoRouteHits.get(key) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxReq) {
      photoRouteHits.set(key, recent);
      return false;
    }
    recent.push(now);
    photoRouteHits.set(key, recent);
    if (photoRouteHits.size > 500) {
      for (const [k, list] of photoRouteHits.entries()) {
        if (list.every((ts) => now - ts >= windowMs)) photoRouteHits.delete(k);
      }
    }
    return true;
  };

  // ---------------- AI ID PHOTO COMPLIANCE INSPECTION (Students & Staff) ----------------
  app.post('/api/ai/id-photo/check', async (req, res) => {
    const clientIp = String(req.ip || req.socket?.remoteAddress || 'unknown');
    if (!checkPhotoRateLimit(clientIp, 'ai-id-photo', 24, 60_000)) {
      res.status(429).json({
        success: false,
        message: 'សំណើត្រួតពិនិត្យរូបភាពច្រើនពេកក្នុងរយៈពេលខ្លី! សូមរង់ចាំបន្តិចរួចព្យាយាមម្ដងទៀត។',
      });
      return;
    }

    const { imageDataUrl, subjectType } = req.body || {};
    const rawImg = String(imageDataUrl || '').trim();
    if (!rawImg || rawImg.length > 2_000_000) {
      res.status(400).json({
        success: false,
        message: 'រូបភាពមិនត្រឹមត្រូវ ឬមានទំហំធំជាង 2MB! សូមជ្រើសរើស ឬថតរូបម្ដងទៀត។',
      });
      return;
    }
    if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(rawImg)) {
      res.status(400).json({
        success: false,
        message: 'ទម្រង់រូបភាពមិនគាំទ្រទេ! សូមប្រើរូបភាពប្រភេទ JPG, PNG ឬ WebP។',
      });
      return;
    }

    const resolvedSubject: 'student' | 'staff' = subjectType === 'staff' ? 'staff' : 'student';
    try {
      const analysis = await inspectIdPhotoWithGemini(rawImg, resolvedSubject);
      res.json({ success: true, analysis });
    } catch (err: any) {
      const msg = String(err?.message || '');
      const status = Number(err?.status || err?.code || 0);
      if (msg === 'MISSING_GEMINI_API_KEY') {
        res.status(503).json({
          success: false,
          message: 'ប្រព័ន្ធមិនទាន់មាន Gemini API Key នៅលើម៉ាស៊ីនមេទេ មិនអាចត្រួតពិនិត្យរូបភាពដោយ AI បានឡើយ!',
        });
        return;
      }
      if (status === 429 || /quota|rate|429/i.test(msg)) {
        res.status(429).json({
          success: false,
          message: 'សេវា AI កំពុងមមាញឹក ឬដល់កម្រិតកំណត់បណ្ដោះអាសន្ន។ សូមរង់ចាំបន្តិចរួចព្យាយាមម្ដងទៀត!',
        });
        return;
      }
      if (status === 403 || /permission|forbidden|403|api key/i.test(msg)) {
        res.status(403).json({
          success: false,
          message: 'គ្មានសិទ្ធិប្រើប្រាស់ម៉ូដែល AI ឬ API Key មិនត្រឹមត្រូវ! សូមពិនិត្យការកំណត់ម៉ាស៊ីនមេ។',
        });
        return;
      }
      console.error('AI ID photo check failed:', err);
      res.status(502).json({
        success: false,
        message: 'មិនអាចភ្ជាប់ទៅសេវា AI ដើម្បីត្រួតពិនិត្យរូបភាពបានទេ។ សូមព្យាយាមម្ដងទៀត!',
      });
    }
  });

  const sanitizeLinkFieldsServer = (raw: unknown): LinkFieldEntry[] | undefined => {
    if (!Array.isArray(raw)) return undefined;
    const cleaned = raw
      .slice(0, 120)
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        label: String(item.label ?? '').trim().slice(0, 140),
        value: String(item.value ?? '').trim().slice(0, 400),
      }))
      .filter((item) => Boolean(item.label) && Boolean(item.value));
    return cleaned.length > 0 ? cleaned : undefined;
  };

  // ---------------- STAFF INFOR A-Z (v6 fixed & header-accessible) ----------------
  app.get('/api/infor', (req, res) => {
    const db = loadDb();
    const userName = String(req.query.userName || '');
    const isAdmin = req.query.isAdmin === 'true';
    const baseRecords = isAdmin
      ? db.inforRecords
      : db.inforRecords.filter((r) => normalizeName(r.nameKh) === normalizeName(userName));
    const records = baseRecords.map((r) => {
      if (r.photoUrl) return r;
      const emp = db.employees.find(
        (e) => (r.id && e.id === r.id) || normalizeName(e.nameKh) === normalizeName(r.nameKh)
      );
      return emp?.photoUrl ? { ...r, photoUrl: emp.photoUrl } : r;
    });
    res.json({
      success: true,
      headers: db.inforHeaders,
      records,
      liveSheetConfig: db.settings.staffLiveSheet || null,
    });
  });

  app.post('/api/infor/photo', (req, res) => {
    const db = loadDb();
    const { rowNum, photoUrl, isAdmin, userName } = req.body || {};
    const num = Number(rowNum);
    if (!Number.isFinite(num) || num <= 0) {
      res.status(400).json({ success: false, message: 'មិនស្គាល់លេខជួរបុគ្គលិក!' });
      return;
    }
    const idx = db.inforRecords.findIndex((r) => r.rowNum === num);
    if (idx === -1) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញទិន្នន័យបុគ្គលិក!' });
      return;
    }
    if (!isAdmin && normalizeName(db.inforRecords[idx].nameKh) !== normalizeName(String(userName || ''))) {
      res.status(403).json({ success: false, message: 'អ្នកអាចកែប្រែរូបប្រវត្តិរូបបានតែផ្ទាល់ខ្លួនប៉ុណ្ណោះ!' });
      return;
    }
    const check = sanitizeProfilePhotoUrl(photoUrl);
    if (!check.ok) {
      res.status(400).json({ success: false, message: check.error || 'ទម្រង់រូបភាពមិនត្រឹមត្រូវ!' });
      return;
    }
    db.inforRecords[idx] = {
      ...db.inforRecords[idx],
      photoUrl: check.value,
    };
    syncInforRecordToEmployee(db, db.inforRecords[idx]);
    saveDb(db);
    res.json({
      success: true,
      message: check.value
        ? 'បានរក្សាទុករូបប្រវត្តិរូបបុគ្គលិកជោគជ័យ!'
        : 'បានលុបរូបប្រវត្តិរូបបុគ្គលិករួចរាល់!',
      record: db.inforRecords[idx],
      photoUrl: check.value,
    });
  });

  app.post('/api/infor/save', (req, res) => {
    const db = loadDb();
    const { rowNum, values, photoUrl, profile, isAdmin, userName } = req.body || {};
    const tokenPayload = verifyAuthSessionToken(resolveSessionTokenFromRequest(req));
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);
    const actorName = tokenPayload?.userName || headerActor || String(userName || '').trim();
    const actorSession = actorName
      ? buildUserSession(db, actorName, Boolean(tokenPayload?.isAdmin) || normalizeName(actorName) === 'admin')
      : null;
    const effectiveAdmin = actorSession ? Boolean(actorSession.isAdmin) : Boolean(isAdmin);

    if (!Array.isArray(values)) {
      res.status(400).json({ success: false, message: 'ទម្រង់ទិន្នន័យ INFOR មិនត្រឹមត្រូវ!' });
      return;
    }

    let validatedPhotoUrl: string | undefined = undefined;
    if (photoUrl !== undefined) {
      const check = sanitizeProfilePhotoUrl(photoUrl);
      if (!check.ok) {
        res.status(400).json({ success: false, message: check.error || 'ទម្រង់រូបភាពមិនត្រឹមត្រូវ!' });
        return;
      }
      validatedPhotoUrl = check.value;
    }

    const padded = [...values];
    while (padded.length < 27) padded.push('');
    padded[3] = normalizeGenderValue(String(padded[3] || ''));

    const existingForMerge = rowNum
      ? db.inforRecords.find((r) => r.rowNum === Number(rowNum))
      : undefined;

    const sanitizedProfile =
      profile && typeof profile === 'object'
        ? {
            birthPlace: hasAnyAddressPart(profile.birthPlace)
              ? sanitizeStructuredAddress(profile.birthPlace)
              : undefined,
            currentAddress: hasAnyAddressPart(profile.currentAddress)
              ? sanitizeStructuredAddress(profile.currentAddress)
              : undefined,
            teacherFramework: String(profile.teacherFramework || '').trim(),
            teacherTier: String(profile.teacherTier || '').trim(),
            eduLevel: String(profile.eduLevel || '').trim(),
            eduOther: String(profile.eduOther || '').trim(),
            eduExamDate: String(profile.eduExamDate || '').trim(),
            eduGradDate: String(profile.eduGradDate || '').trim(),
            salaryGroup: String(profile.salaryGroup || '').trim(),
            salarySubTier: String(profile.salarySubTier || '').trim(),
            salaryStep: String(profile.salaryStep || '').trim(),
            salaryGradeDate: String(profile.salaryGradeDate || '').trim(),
            additionalRoles: Array.isArray(profile.additionalRoles)
              ? Array.from(
                  new Set<string>(
                    profile.additionalRoles
                      .map((r: unknown) => normalizeRoleName(String(r || '')))
                      .filter(Boolean)
                  )
                )
              : ([] as string[]),
            additionalRoleOther: String(profile.additionalRoleOther || '').trim(),
            homeroomGrade: String(profile.homeroomGrade || '').trim(),
            homeroomSection: String(profile.homeroomSection || '').trim(),
            nssfCardNo: String(profile.nssfCardNo || '').trim(),
            csNssfCardNo: String(profile.csNssfCardNo || '').trim(),
            workStatus: String(profile.workStatus || '').trim(),
            workStatusDetail: String(profile.workStatusDetail || '').trim(),
            otherNote: String(profile.otherNote || '').trim(),
            honorific: String(profile.honorific ?? existingForMerge?.profile?.honorific ?? '').trim().slice(0, 60),
            geipId: String(profile.geipId ?? existingForMerge?.profile?.geipId ?? '').trim().slice(0, 80),
            civilServiceId: String(profile.civilServiceId ?? existingForMerge?.profile?.civilServiceId ?? '').trim().slice(0, 80),
            nationality: String(profile.nationality ?? existingForMerge?.profile?.nationality ?? '').trim().slice(0, 60),
            ethnicity: String(profile.ethnicity ?? existingForMerge?.profile?.ethnicity ?? '').trim().slice(0, 60),
            prakasNo: String(profile.prakasNo ?? existingForMerge?.profile?.prakasNo ?? '').trim().slice(0, 80),
            prakasDate: String(profile.prakasDate ?? existingForMerge?.profile?.prakasDate ?? '').trim().slice(0, 60),
            currentSchoolStartDate: String(profile.currentSchoolStartDate ?? existingForMerge?.profile?.currentSchoolStartDate ?? '').trim().slice(0, 60),
            teachingSubject1: String(profile.teachingSubject1 ?? existingForMerge?.profile?.teachingSubject1 ?? '').trim().slice(0, 100),
            teachingSubject2: String(profile.teachingSubject2 ?? existingForMerge?.profile?.teachingSubject2 ?? '').trim().slice(0, 100),
            teachingClasses: String(profile.teachingClasses ?? existingForMerge?.profile?.teachingClasses ?? '').trim().slice(0, 160),
            teachingHoursPerWeek: String(profile.teachingHoursPerWeek ?? existingForMerge?.profile?.teachingHoursPerWeek ?? '').trim().slice(0, 40),
            pedagogyLevel: String(profile.pedagogyLevel ?? existingForMerge?.profile?.pedagogyLevel ?? '').trim().slice(0, 120),
            pedagogySchool: String(profile.pedagogySchool ?? existingForMerge?.profile?.pedagogySchool ?? '').trim().slice(0, 160),
            graduatedSchool: String(profile.graduatedSchool ?? existingForMerge?.profile?.graduatedSchool ?? '').trim().slice(0, 160),
            familyStatus: String(profile.familyStatus ?? padded[11] ?? existingForMerge?.profile?.familyStatus ?? '').trim().slice(0, 80),
            spouseName: String(profile.spouseName ?? existingForMerge?.profile?.spouseName ?? '').trim().slice(0, 120),
            spouseJob: String(profile.spouseJob ?? existingForMerge?.profile?.spouseJob ?? '').trim().slice(0, 120),
            childrenCount: String(profile.childrenCount ?? existingForMerge?.profile?.childrenCount ?? '').trim().slice(0, 30),
            foreignLanguages: String(profile.foreignLanguages ?? existingForMerge?.profile?.foreignLanguages ?? '').trim().slice(0, 160),
            trainingCourses: String(profile.trainingCourses ?? existingForMerge?.profile?.trainingCourses ?? '').trim().slice(0, 300),
            honorsAwards: String(profile.honorsAwards ?? existingForMerge?.profile?.honorsAwards ?? '').trim().slice(0, 300),
            telegramPhone: String(profile.telegramPhone ?? existingForMerge?.profile?.telegramPhone ?? '').trim().slice(0, 60),
            linkFields: Object.prototype.hasOwnProperty.call(profile, 'linkFields')
              ? sanitizeLinkFieldsServer(profile.linkFields)
              : existingForMerge?.profile?.linkFields,
          }
        : undefined;

    if (sanitizedProfile?.familyStatus && !String(padded[11] || '').trim()) {
      padded[11] = sanitizedProfile.familyStatus;
    }

    if (rowNum) {
      const idx = db.inforRecords.findIndex((r) => r.rowNum === Number(rowNum));
      if (idx === -1) {
        res.status(404).json({ success: false, message: 'រកមិនឃើញទិន្នន័យបុគ្គលិក!' });
        return;
      }
      if (!effectiveAdmin && normalizeName(db.inforRecords[idx].nameKh) !== normalizeName(actorName || userName)) {
        res.status(403).json({ success: false, message: 'អ្នកអាចកែប្រែបានតែព័ត៌មានផ្ទាល់ខ្លួនប៉ុណ្ណោះ!' });
        return;
      }
      const existingProfile = db.inforRecords[idx].profile;
      const mergedProfile =
        sanitizedProfile !== undefined
          ? effectiveAdmin
            ? sanitizedProfile
            : {
                ...sanitizedProfile,
                additionalRoles: existingProfile?.additionalRoles || [],
                additionalRoleOther: existingProfile?.additionalRoleOther || '',
              }
          : existingProfile;
      db.inforRecords[idx] = {
        ...db.inforRecords[idx],
        id: padded[0] || db.inforRecords[idx].id,
        nameKh: padded[1] || db.inforRecords[idx].nameKh,
        values: padded.map((v) => String(v ?? '')),
        ...(validatedPhotoUrl !== undefined ? { photoUrl: validatedPhotoUrl } : {}),
        ...(mergedProfile ? { profile: mergedProfile } : {}),
      };
      syncInforRecordToEmployee(db, db.inforRecords[idx]);
      saveDb(db);
      res.json({ success: true, message: 'បានរក្សាទុកព័ត៌មានបុគ្គលិកក្នុង INFOR ជោគជ័យ!', record: db.inforRecords[idx] });
      return;
    }

    if (!effectiveAdmin) {
      res.status(403).json({ success: false, message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចបន្ថែមបុគ្គលិកថ្មី!' });
      return;
    }

    const nextRow = db.inforRecords.reduce((m, r) => Math.max(m, r.rowNum), 6) + 1;
    const newRec = {
      rowNum: nextRow,
      id: padded[0] || `EMP-${String(nextRow).padStart(3, '0')}`,
      nameKh: padded[1] || `បុគ្គលិកថ្មី ${nextRow}`,
      values: padded.map((v) => String(v ?? '')),
      photoUrl: validatedPhotoUrl || '',
      ...(sanitizedProfile !== undefined ? { profile: sanitizedProfile } : {}),
    };
    if (!newRec.values[0]) newRec.values[0] = newRec.id;
    db.inforRecords.push(newRec);
    syncInforRecordToEmployee(db, newRec);
    saveDb(db);
    res.json({ success: true, message: 'បានបន្ថែមបុគ្គលិកថ្មីក្នុង INFOR ជោគជ័យ!', record: newRec });
  });

  app.post('/api/infor/import', (req, res) => {
    const db = loadDb();
    const { isAdmin, rawText, mode = 'replace' } = req.body || {};
    const tokenPayload = verifyAuthSessionToken(resolveSessionTokenFromRequest(req));
    const effectiveAdmin = tokenPayload ? Boolean(tokenPayload.isAdmin) : Boolean(isAdmin);
    if (!effectiveAdmin) {
      res.status(403).json({ success: false, message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចនាំចូលទិន្នន័យ INFOR!' });
      return;
    }
    const parsedRows = parseInforSheetText(String(rawText || ''));
    if (parsedRows.length === 0) {
      res.status(400).json({ success: false, message: 'រកមិនឃើញជួរទិន្នន័យបុគ្គលិកត្រឹមត្រូវទេ!' });
      return;
    }
    const summary = importInforSheetRows(db, parsedRows, {
      mode: mode === 'merge' ? 'merge' : 'replace',
    });
    saveDb(db);
    res.json({
      success: true,
      message: `បាននាំចូលទិន្នន័យ INFOR ចំនួន ${summary.importedCount} នាក់ (បន្ថែមថ្មី ${summary.createdCount} • ធ្វើបច្ចុប្បន្នភាព ${summary.updatedCount})!`,
      summary,
      totalInfor: db.inforRecords.length,
    });
  });

  app.get('/api/infor/live-sheet/status', (req, res) => {
    const db = loadDb();
    const actor = resolveAuthenticatedHomeroomActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    res.json({
      success: true,
      config: db.settings.staffLiveSheet || null,
      totalStaff: db.inforRecords.length,
    });
  });

  app.post('/api/infor/live-sheet/config', async (req, res) => {
    const db = loadDb();
    const actor = resolveAuthenticatedHomeroomActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    if (!actor.isAdmin) {
      res.status(403).json({
        success: false,
        message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចកំណត់ ឬកែប្រែ Link ទិន្នន័យបុគ្គលិកបាន!',
      });
      return;
    }

    const body = req.body || {};
    const disconnect = body.disconnect === true;
    const currentYear = getCurrentAcademicYear();

    if (disconnect) {
      db.settings.staffLiveSheet = {
        enabled: false,
        url: '',
        resolvedCsvUrl: '',
        sheetName: '',
        gid: '',
        syncMode: 'replace',
        pollIntervalMinutes: 5,
        lastStatus: 'idle',
        lastMessage: 'បានផ្ដាច់តំណ Link ទិន្នន័យបុគ្គលិករួចរាល់ (ទិន្នន័យបុគ្គលិកដែលមានស្រាប់នៅរក្សាដដែល)',
        lastError: '',
      };
      saveDb(db);
      res.json({
        success: true,
        message: 'បានផ្ដាច់ Link ទិន្នន័យបុគ្គលិកជោគជ័យ!',
        config: db.settings.staffLiveSheet,
        totalStaff: db.inforRecords.length,
      });
      return;
    }

    const rawUrl = String(body.url || '').trim();
    const enabled = body.enabled !== false;
    if (enabled || rawUrl) {
      const validated = validateStudentSheetUrl(rawUrl);
      if (!validated.valid || !validated.url) {
        res.status(400).json({
          success: false,
          message: validated.reason || 'តំណ Link មិនត្រឹមត្រូវ!',
        });
        return;
      }
    }

    const prevCfg = db.settings.staffLiveSheet;
    const sheetName = String(body.sheetName ?? '').trim().slice(0, 120);
    const explicitGid = String(body.gid ?? '').trim().replace(/[^\d]/g, '').slice(0, 24);
    const gid = explicitGid || extractGidFromUrl(rawUrl);
    const syncMode = body.syncMode === 'merge' ? 'merge' : 'replace';
    const pollIntervalMinutes = Math.max(
      1,
      Math.min(120, Number(body.pollIntervalMinutes) || prevCfg?.pollIntervalMinutes || 5)
    );

    const urlChanged =
      rawUrl !== String(prevCfg?.url || '').trim() ||
      sheetName !== String(prevCfg?.sheetName || '').trim() ||
      gid !== String(prevCfg?.gid || '').trim() ||
      syncMode !== (prevCfg?.syncMode || 'replace');

    const nextCfg: StudentLiveSheetConfig = {
      enabled: Boolean(enabled && rawUrl),
      url: rawUrl,
      resolvedCsvUrl: urlChanged ? '' : prevCfg?.resolvedCsvUrl,
      sheetName,
      gid,
      syncMode,
      pollIntervalMinutes,
      lastCheckedAt: prevCfg?.lastCheckedAt,
      lastCheckedMs: urlChanged ? 0 : prevCfg?.lastCheckedMs,
      lastSyncedAt: prevCfg?.lastSyncedAt,
      lastContentHash: urlChanged ? '' : prevCfg?.lastContentHash,
      lastRowCount: prevCfg?.lastRowCount,
      lastStatus: urlChanged ? 'idle' : prevCfg?.lastStatus || 'idle',
      lastMessage: prevCfg?.lastMessage,
      lastError: urlChanged ? '' : prevCfg?.lastError,
    };

    db.settings.staffLiveSheet = nextCfg;
    saveDb(db);

    if (body.syncNow !== false && nextCfg.enabled && nextCfg.url) {
      const result = await syncStaffLiveSheetForYear(currentYear, { force: true });
      res.status(result.success ? 200 : 400).json({
        success: result.success,
        changed: result.changed,
        message: result.message,
        config: result.config,
        discoveredTabs: result.discoveredTabs,
        totalStaff: result.totalStaff ?? db.inforRecords.length,
      });
      return;
    }

    res.json({
      success: true,
      changed: false,
      message: nextCfg.enabled
        ? 'បានរក្សាទុកការកំណត់ Link ទិន្នន័យបុគ្គលិកជោគជ័យ!'
        : 'បានផ្អាកការទាញយកស្វ័យប្រវត្តិ (Auto-Sync) ជាបណ្ដោះអាសន្ន!',
      config: nextCfg,
      totalStaff: db.inforRecords.length,
    });
  });

  app.post('/api/infor/live-sheet/sync', async (req, res) => {
    const db = loadDb();
    const actor = resolveAuthenticatedHomeroomActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    if (!actor.isAdmin) {
      res.status(403).json({
        success: false,
        message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចចុចទាញយកទិន្នន័យបុគ្គលិកពី Link បាន!',
      });
      return;
    }
    const currentYear = getCurrentAcademicYear();
    const result = await syncStaffLiveSheetForYear(currentYear, {
      force: req.body?.force !== false,
    });
    res.status(result.success ? 200 : 400).json({
      success: result.success,
      changed: result.changed,
      status: result.status,
      message: result.message,
      config: result.config,
      discoveredTabs: result.discoveredTabs,
      totalStaff: result.totalStaff ?? db.inforRecords.length,
    });
  });

  app.post('/api/infor/live-sheet/discover', async (req, res) => {
    const db = loadDb();
    const actor = resolveAuthenticatedHomeroomActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    if (!actor.isAdmin) {
      res.status(403).json({
        success: false,
        message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចស្វែងរក Tab ក្នុង Google Sheet បាន!',
      });
      return;
    }
    const rawUrl = String(req.body?.url || '').trim();
    const result = await discoverTabsFromStudentLink(rawUrl);
    res.status(result.success ? 200 : 400).json({
      success: result.success,
      tabs: result.tabs,
      message:
        result.message ||
        (result.tabs.length > 0
          ? `រកឃើញ ${result.tabs.length} Tab ក្នុង Google Sheet!`
          : 'រកមិនឃើញបញ្ជី Tab ទេ (ប្រហែលជា Link CSV ផ្ទាល់ ឬត្រូវការបើក Share Anyone with the link)'),
    });
  });

  app.post('/api/infor/live-sheet/poll', async (req, res) => {
    const db = loadDb();
    const actor = resolveAuthenticatedHomeroomActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    const cfg = db.settings.staffLiveSheet;
    if (!cfg?.enabled || !cfg.url) {
      res.json({
        success: true,
        changed: false,
        status: 'idle',
        config: cfg || null,
        totalStaff: db.inforRecords.length,
      });
      return;
    }

    const minPollMs = 30_000;
    const lastMs = Number(cfg.lastCheckedMs) || 0;
    if (Date.now() - lastMs < minPollMs) {
      res.json({
        success: true,
        changed: false,
        status: cfg.lastStatus || 'unchanged',
        config: cfg,
        totalStaff: db.inforRecords.length,
      });
      return;
    }

    const currentYear = getCurrentAcademicYear();
    const result = await syncStaffLiveSheetForYear(currentYear, { force: false });
    res.json({
      success: result.success,
      changed: result.changed,
      status: result.status,
      message: result.message,
      config: result.config,
      totalStaff: result.totalStaff ?? db.inforRecords.length,
    });
  });

  app.post('/api/infor/sync-signatures', async (req, res) => {
    const db = loadDb();
    const actor = resolveAuthenticatedHomeroomActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    if (!actor.isAdmin) {
      res.status(403).json({
        success: false,
        message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចទាញរូបហត្ថលេខាបុគ្គលិកទាំងអស់ពី Link បាន!',
      });
      return;
    }

    const extractSignatureUrlCandidate = (rec: InforRecord, emp?: Employee): string => {
      const direct = (rec.values?.[26] || emp?.signatureUrl || '').trim();
      if (/^https?:\/\//i.test(direct)) return direct;
      const fromLinks = (rec.profile?.linkFields || []).find(
        (lf) =>
          /ហត្ថលេខា|signature|sig/i.test(lf.label || '') &&
          /https?:\/\//i.test(lf.value || '')
      );
      if (fromLinks?.value) {
        const m = fromLinks.value.match(/https?:\/\/[^\s"')\]]+/i);
        if (m) return m[0];
      }
      return '';
    };

    let updatedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    const errors: string[] = [];

    for (const rec of db.inforRecords || []) {
      const emp = (db.employees || []).find(
        (e) => (rec.id && e.id === rec.id) || normalizeName(e.nameKh) === normalizeName(rec.nameKh)
      );
      const existingVal = (rec.values?.[26] || emp?.signatureUrl || '').trim();
      if (existingVal.startsWith('data:image/') && !req.body?.force) {
        skippedCount++;
        continue;
      }
      const urlCandidate = extractSignatureUrlCandidate(rec, emp);
      if (!urlCandidate) {
        skippedCount++;
        continue;
      }
      const fetched = await fetchSafeSignatureImageFromLink(urlCandidate);
      if (fetched.ok) {
        while (rec.values.length < 27) rec.values.push('');
        rec.values[26] = fetched.dataUrl;
        syncInforRecordToEmployee(db, rec);
        updatedCount++;
      } else {
        failedCount++;
        if (errors.length < 8) {
          errors.push(`${rec.nameKh}: ${fetched.message}`);
        }
      }
    }

    if (updatedCount > 0) {
      saveDb(db);
    }

    res.json({
      success: true,
      updatedCount,
      skippedCount,
      failedCount,
      errors,
      message: `បានទាញរូបហត្ថលេខាចូលប្រព័ន្ធចំនួន ${updatedCount} នាក់${failedCount > 0 ? ` (មិនសម្រេច ${failedCount} នាក់)` : ''}!`,
    });
  });

  app.delete('/api/infor/:rowNum', (req, res) => {
    const db = loadDb();
    const rowNum = Number(req.params.rowNum);
    const target = db.inforRecords.find((r) => r.rowNum === rowNum);
    db.inforRecords = db.inforRecords.filter((r) => r.rowNum !== rowNum);
    if (target) {
      db.employees = db.employees.filter((e) => normalizeName(e.nameKh) !== normalizeName(target.nameKh));
    }
    saveDb(db);
    res.json({ success: true, message: 'បានលុបបុគ្គលិកពី INFOR!' });
  });

  // ---------------- HOMEROOM (v6: Col P difficult family & Top Grade Summary) ----------------
  const normalizeHomeroomTrackKey = (cls: string) =>
    String(cls || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .trim()
      .toUpperCase();

  const extractHomeroomGradeNumber = (cls: string): number | null => {
    const kh = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
    const norm = String(cls || '').replace(/[០-៩]/g, (c) => {
      const i = kh.indexOf(c);
      return i >= 0 ? String(i) : c;
    });
    const m = norm.match(/\d+/);
    return m ? parseInt(m[0], 10) : null;
  };

  const normalizeClassTrackValue = (raw?: string): { ok: boolean; value: string } => {
    const v = String(raw || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    if (!v || v === 'មិនមាន') return { ok: true, value: '' };
    if (
      v.includes('វិទ្យាស្រ្ដ') ||
      v.includes('វិទ្យាសាស្ត្រ') ||
      v.includes('វិទ្យាសាស្រ្ត') ||
      v.includes('វិទ្យាសាស្រ្ដ') ||
      v.includes('វិទ្យាសាស្រ្ត')
    ) {
      return { ok: true, value: 'ថ្នាក់វិទ្យាសាស្ត្រ' };
    }
    if (v.includes('សង្គម')) return { ok: true, value: 'ថ្នាក់សង្គម' };
    if (v.includes('វិជ្ជាជីវ') || v.includes('វិជ្ជាជិវ')) {
      return { ok: true, value: 'ថ្នាក់វិជ្ជាជីវៈ' };
    }
    return { ok: false, value: v };
  };

  app.get('/api/homeroom', (req, res) => {
    const db = loadDb();
    const isAdminQuery = req.query.isAdmin === 'true';
    const actorName =
      decodeHeaderActor(req.headers['x-actor-name']) || String(req.query.userName || '').trim();
    const actorSession = actorName ? buildUserSession(db, actorName, isAdminQuery) : null;
    const isAdmin = actorSession ? actorSession.isAdmin : isAdminQuery;
    const hasFullHomeroomAccess = Boolean(isAdmin || actorSession?.allowedTabs?.includes('homeroom'));
    const emp = db.employees.find((e) => normalizeName(e.nameKh) === normalizeName(actorName));

    const allStudentClasses = Array.from(
      new Set(db.studentsInfor.map((s) => s.className).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    const assignedClasses = hasFullHomeroomAccess
      ? allStudentClasses
      : parseClassList(emp?.homeroomClass || '');

    const teachingClasses = hasFullHomeroomAccess
      ? []
      : actorSession?.teachingClasses || getTeacherTeachingClasses(db, emp?.nameKh || actorName);

    const assignedKeys = new Set(assignedClasses.map((c) => normalizeHomeroomClassCode(c)).filter(Boolean));
    const teachingKeys = new Set(teachingClasses.map((c) => normalizeHomeroomClassCode(c)).filter(Boolean));

    const records = hasFullHomeroomAccess
      ? db.studentsInfor
      : db.studentsInfor.filter((s) => assignedKeys.has(normalizeHomeroomClassCode(s.className)));

    const includedRecordKeys = new Set(
      records.map(
        (s) =>
          `${normalizeHomeroomClassCode(s.className)}__${String(s.id || s.studentId || s.studentName || '').trim().toLowerCase()}`
      )
    );

    const teachingStudents = hasFullHomeroomAccess
      ? []
      : db.studentsInfor
          .filter((s) => {
            const clsKey = normalizeHomeroomClassCode(s.className);
            if (!teachingKeys.has(clsKey)) return false;
            const stuKey = `${clsKey}__${String(s.id || s.studentId || s.studentName || '').trim().toLowerCase()}`;
            return !includedRecordKeys.has(stuKey);
          })
          .map((s) => ({
            id: s.id,
            studentId: s.studentId,
            studentName: s.studentName,
            gender: s.gender,
            dob: s.dob,
            className: s.className,
            parentPhone: s.parentPhone || s.values?.[5] || '',
            values: [
              s.values?.[0] || s.studentId || s.id || '',
              s.values?.[1] || s.studentName || '',
              s.values?.[2] || s.gender || '',
              s.values?.[3] || s.dob || '',
              s.values?.[4] || s.className || '',
              s.values?.[5] || s.parentPhone || '',
            ],
            profile: s.profile?.studentStatus
              ? { studentStatus: s.profile.studentStatus }
              : undefined,
          }));

    const attendanceClassMap = new Map<string, string>();
    for (const c of [...assignedClasses, ...teachingClasses]) {
      const k = normalizeHomeroomClassCode(c);
      if (k && !attendanceClassMap.has(k)) attendanceClassMap.set(k, c);
    }
    const attendanceClasses = Array.from(attendanceClassMap.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true })
    );

    const assignedUpper = new Set(assignedClasses.map((c) => normalizeHomeroomTrackKey(c)));
    const classTracks: Record<string, string> = {};
    Object.entries(db.homeroomClassTracks || {}).forEach(([clsKey, trackVal]) => {
      const normKey = normalizeHomeroomTrackKey(clsKey);
      if (!normKey) return;
      if (!isAdmin && !assignedUpper.has(normKey)) return;
      const normTrack = normalizeClassTrackValue(trackVal);
      if (normTrack.ok && normTrack.value) {
        classTracks[normKey] = normTrack.value;
      }
    });

    res.json({
      success: true,
      headers: db.studentHeaders,
      assignedClasses,
      teachingClasses,
      attendanceClasses,
      records,
      teachingStudents,
      classTracks,
      liveSheetConfig: db.settings.studentLiveSheet || null,
    });
  });

  app.post('/api/homeroom/class-track', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const rawClassName = String(body.className || '').trim();
    const clsKey = normalizeHomeroomTrackKey(rawClassName);
    if (!clsKey) {
      res.status(400).json({ success: false, message: 'សូមជ្រើសរើសថ្នាក់ទីជាមុនសិន!' });
      return;
    }

    const gradeNum = extractHomeroomGradeNumber(clsKey);
    if (gradeNum === null || gradeNum < 10 || gradeNum > 12) {
      res.status(400).json({
        success: false,
        message: 'ជម្រើសថ្នាក់ប្រើបានសម្រាប់តែថ្នាក់ទី ១០ ដល់ ១២ ប៉ុណ្ណោះ!',
      });
      return;
    }

    const userName = String(body.userName || '').trim();
    if (!userName) {
      res.status(403).json({
        success: false,
        message: 'សូមចូលប្រព័ន្ធជា Admin ឬគ្រូបន្ទុកថ្នាក់ជាមុនសិន!',
      });
      return;
    }

    const actorSession = buildUserSession(db, userName, false);
    const hasClassScope = actorSession.assignedClasses.some(
      (c) => normalizeHomeroomTrackKey(c) === clsKey
    );
    if (!actorSession.isAdmin && !hasClassScope) {
      res.status(403).json({
        success: false,
        message: `អ្នកមិនមានសិទ្ធិកំណត់ជម្រើសថ្នាក់សម្រាប់ថ្នាក់ ${rawClassName} ទេ!`,
      });
      return;
    }

    const parsedTrack = normalizeClassTrackValue(body.classTrack);
    if (!parsedTrack.ok) {
      res.status(400).json({
        success: false,
        message: 'ជម្រើសថ្នាក់មិនត្រឹមត្រូវ (សូមជ្រើស មិនមាន, ថ្នាក់សង្គម, ថ្នាក់វិទ្យាសាស្ត្រ ឬ ថ្នាក់វិជ្ជាជីវៈ)!',
      });
      return;
    }

    const nextTracks: Record<string, string> = { ...(db.homeroomClassTracks || {}) };
    if (parsedTrack.value) {
      nextTracks[clsKey] = parsedTrack.value;
    } else {
      delete nextTracks[clsKey];
    }
    db.homeroomClassTracks = nextTracks;

    const applyToStudents = body.applyToStudents !== false;
    let updatedStudents = 0;
    if (applyToStudents) {
      db.studentsInfor = db.studentsInfor.map((stu) => {
        if (normalizeHomeroomTrackKey(stu.className) !== clsKey) return stu;
        updatedStudents++;
        const nextProfile = { ...(stu.profile || {}) };
        if (parsedTrack.value) {
          nextProfile.classTrack = parsedTrack.value;
        } else {
          delete nextProfile.classTrack;
        }
        return { ...stu, profile: nextProfile };
      });
    }

    saveDb(db);

    const displayTrack = parsedTrack.value || 'មិនមាន';
    const message = applyToStudents
      ? `បានកំណត់ជម្រើសថ្នាក់ «${displayTrack}» សម្រាប់ថ្នាក់ ${rawClassName} (${updatedStudents} នាក់)!`
      : `បានកំណត់ជម្រើសថ្នាក់ «${displayTrack}» ជាលំនាំដើមសម្រាប់ថ្នាក់ ${rawClassName}!`;

    res.json({
      success: true,
      message,
      className: clsKey,
      classTrack: displayTrack,
      updatedStudents,
      classTracks: nextTracks,
    });
  });

  app.post('/api/homeroom/import', (req, res) => {
    const db = loadDb();
    const { isAdmin, rawText, mode } = req.body || {};
    if (!isAdmin) {
      res.status(403).json({ success: false, message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចនាំចូលបញ្ជីសិស្សទាំងមូលបាន!' });
      return;
    }
    const parsed = parseStudentTsvText(String(rawText || ''));
    if (!parsed.length) {
      res.status(400).json({ success: false, message: 'រកមិនឃើញទិន្នន័យសិស្សត្រឹមត្រូវក្នុងអត្ថបទដែលបានបិទភ្ជាប់ទេ!' });
      return;
    }
    const importMode = mode === 'merge' ? 'merge' : 'replace';
    const summary = importStudentSheetRows(db, parsed, { mode: importMode });
    saveDb(db);
    res.json({
      success: true,
      message: `បាននាំចូលទិន្នន័យសិស្ស ${summary.importedCount} នាក់ (${summary.classCount} ថ្នាក់) — បង្កើតថ្មី ${summary.createdCount}, ធ្វើបច្ចុប្បន្នភាព ${summary.updatedCount}`,
      summary,
      totalStudents: db.studentsInfor.length,
    });
  });

  function resolveAuthenticatedHomeroomActor(
    req: express.Request,
    db: import('./src/types').DatabaseSchema
  ): { ok: true; userName: string; isAdmin: boolean } | { ok: false; status: number; message: string } {
    const tokenPayload = verifyAuthSessionToken(resolveSessionTokenFromRequest(req));
    if (!tokenPayload || !tokenPayload.userName) {
      return { ok: false, status: 401, message: 'សូមចូលប្រព័ន្ធជាមុនសិន!' };
    }
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);
    if (headerActor && normalizeName(headerActor) !== normalizeName(tokenPayload.userName)) {
      return { ok: false, status: 403, message: 'សិទ្ធិគណនីមិនត្រូវគ្នាទេ!' };
    }
    if (normalizeName(tokenPayload.userName) === 'admin') {
      return { ok: true, userName: 'Admin', isAdmin: true };
    }
    const emp = db.employees.find(
      (e) => normalizeName(e.nameKh) === normalizeName(tokenPayload.userName)
    );
    if (!emp || emp.isDenied) {
      return { ok: false, status: 403, message: 'គណនីមិនមានសុពលភាព ឬត្រូវបានបិទ!' };
    }
    const session = buildUserSession(db, emp.nameKh, Boolean(tokenPayload.isAdmin));
    return { ok: true, userName: emp.nameKh, isAdmin: Boolean(session.isAdmin) };
  }

  app.get('/api/homeroom/live-sheet/status', (req, res) => {
    const db = loadDb();
    const actor = resolveAuthenticatedHomeroomActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    res.json({
      success: true,
      config: db.settings.studentLiveSheet || null,
      totalStudents: db.studentsInfor.length,
    });
  });

  app.post('/api/homeroom/live-sheet/config', async (req, res) => {
    const db = loadDb();
    const actor = resolveAuthenticatedHomeroomActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    if (!actor.isAdmin) {
      res.status(403).json({
        success: false,
        message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចកំណត់ ឬកែប្រែ Link ទិន្នន័យសិស្សបាន!',
      });
      return;
    }

    const body = req.body || {};
    const disconnect = body.disconnect === true;
    const currentYear = getCurrentAcademicYear();

    if (disconnect) {
      db.settings.studentLiveSheet = {
        enabled: false,
        url: '',
        resolvedCsvUrl: '',
        sheetName: '',
        gid: '',
        syncMode: 'replace',
        pollIntervalMinutes: 5,
        lastStatus: 'idle',
        lastMessage: 'បានផ្ដាច់តំណ Link ទិន្នន័យសិស្សរួចរាល់ (ទិន្នន័យសិស្សដែលមានស្រាប់នៅរក្សាដដែល)',
        lastError: '',
      };
      saveDb(db);
      res.json({
        success: true,
        message: 'បានផ្ដាច់ Link ទិន្នន័យសិស្សជោគជ័យ!',
        config: db.settings.studentLiveSheet,
        totalStudents: db.studentsInfor.length,
      });
      return;
    }

    const rawUrl = String(body.url || '').trim();
    const enabled = body.enabled !== false;
    if (enabled || rawUrl) {
      const validated = validateStudentSheetUrl(rawUrl);
      if (!validated.valid || !validated.url) {
        res.status(400).json({
          success: false,
          message: validated.reason || 'តំណ Link មិនត្រឹមត្រូវ!',
        });
        return;
      }
    }

    const prevCfg = db.settings.studentLiveSheet;
    const sheetName = String(body.sheetName ?? '').trim().slice(0, 120);
    const explicitGid = String(body.gid ?? '').trim().replace(/[^\d]/g, '').slice(0, 24);
    const gid = explicitGid || extractGidFromUrl(rawUrl);
    const syncMode = body.syncMode === 'merge' ? 'merge' : 'replace';
    const pollIntervalMinutes = Math.max(
      1,
      Math.min(120, Number(body.pollIntervalMinutes) || prevCfg?.pollIntervalMinutes || 5)
    );

    const urlChanged =
      rawUrl !== String(prevCfg?.url || '').trim() ||
      sheetName !== String(prevCfg?.sheetName || '').trim() ||
      gid !== String(prevCfg?.gid || '').trim() ||
      syncMode !== (prevCfg?.syncMode || 'replace');

    const nextCfg: StudentLiveSheetConfig = {
      enabled: Boolean(enabled && rawUrl),
      url: rawUrl,
      resolvedCsvUrl: urlChanged ? '' : prevCfg?.resolvedCsvUrl,
      sheetName,
      gid,
      syncMode,
      pollIntervalMinutes,
      lastCheckedAt: prevCfg?.lastCheckedAt,
      lastCheckedMs: urlChanged ? 0 : prevCfg?.lastCheckedMs,
      lastSyncedAt: prevCfg?.lastSyncedAt,
      lastContentHash: urlChanged ? '' : prevCfg?.lastContentHash,
      lastRowCount: prevCfg?.lastRowCount,
      lastClassCount: prevCfg?.lastClassCount,
      lastStatus: urlChanged ? 'idle' : prevCfg?.lastStatus || 'idle',
      lastMessage: prevCfg?.lastMessage,
      lastError: urlChanged ? '' : prevCfg?.lastError,
    };

    db.settings.studentLiveSheet = nextCfg;
    saveDb(db);

    if (body.syncNow !== false && nextCfg.enabled && nextCfg.url) {
      const result = await syncStudentLiveSheetForYear(currentYear, { force: true });
      res.status(result.success ? 200 : 400).json({
        success: result.success,
        changed: result.changed,
        message: result.message,
        config: result.config,
        discoveredTabs: result.discoveredTabs,
        totalStudents: result.totalStudents ?? db.studentsInfor.length,
      });
      return;
    }

    res.json({
      success: true,
      changed: false,
      message: nextCfg.enabled
        ? 'បានរក្សាទុកការកំណត់ Link ទិន្នន័យសិស្សជោគជ័យ!'
        : 'បានផ្អាកការទាញយកស្វ័យប្រវត្តិ (Auto-Sync) ជាបណ្ដោះអាសន្ន!',
      config: nextCfg,
      totalStudents: db.studentsInfor.length,
    });
  });

  app.post('/api/homeroom/live-sheet/sync', async (req, res) => {
    const db = loadDb();
    const actor = resolveAuthenticatedHomeroomActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    if (!actor.isAdmin) {
      res.status(403).json({
        success: false,
        message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចចុចទាញយកទិន្នន័យសិស្សទាំងមូលពី Link បាន!',
      });
      return;
    }
    const currentYear = getCurrentAcademicYear();
    const result = await syncStudentLiveSheetForYear(currentYear, {
      force: req.body?.force !== false,
    });
    res.status(result.success ? 200 : 400).json({
      success: result.success,
      changed: result.changed,
      status: result.status,
      message: result.message,
      config: result.config,
      discoveredTabs: result.discoveredTabs,
      totalStudents: result.totalStudents ?? db.studentsInfor.length,
    });
  });

  app.post('/api/homeroom/live-sheet/discover', async (req, res) => {
    const db = loadDb();
    const actor = resolveAuthenticatedHomeroomActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    if (!actor.isAdmin) {
      res.status(403).json({
        success: false,
        message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចស្វែងរក Tab ក្នុង Google Sheet បាន!',
      });
      return;
    }
    const rawUrl = String(req.body?.url || '').trim();
    const result = await discoverTabsFromStudentLink(rawUrl);
    res.status(result.success ? 200 : 400).json({
      success: result.success,
      tabs: result.tabs,
      message:
        result.message ||
        (result.tabs.length > 0
          ? `រកឃើញ ${result.tabs.length} Tab ក្នុង Google Sheet!`
          : 'រកមិនឃើញបញ្ជី Tab ទេ (ប្រហែលជា Link CSV ផ្ទាល់ ឬត្រូវការបើក Share Anyone with the link)'),
    });
  });

  app.post('/api/homeroom/live-sheet/poll', async (req, res) => {
    const db = loadDb();
    const actor = resolveAuthenticatedHomeroomActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    const cfg = db.settings.studentLiveSheet;
    if (!cfg?.enabled || !cfg.url) {
      res.json({
        success: true,
        changed: false,
        status: 'idle',
        config: cfg || null,
        totalStudents: db.studentsInfor.length,
      });
      return;
    }

    // Enforce minimum 30s server cooldown so multiple clients don't hammer Google Sheets
    const minPollMs = 30_000;
    const lastMs = Number(cfg.lastCheckedMs) || 0;
    if (Date.now() - lastMs < minPollMs) {
      res.json({
        success: true,
        changed: false,
        status: cfg.lastStatus || 'unchanged',
        config: cfg,
        totalStudents: db.studentsInfor.length,
      });
      return;
    }

    const currentYear = getCurrentAcademicYear();
    const result = await syncStudentLiveSheetForYear(currentYear, { force: false });
    res.json({
      success: result.success,
      changed: result.changed,
      status: result.status,
      message: result.message,
      config: result.config,
      totalStudents: result.totalStudents ?? db.studentsInfor.length,
    });
  });

  const sanitizeStudentHealthProfileServer = (
    raw: unknown,
    fallback?: import('./src/types').StudentHealthProfile
  ): import('./src/types').StudentHealthProfile | undefined => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return fallback;
    }
    const obj = raw as Record<string, unknown>;
    const toNumOrEmpty = (v: unknown, min: number, max: number): number | '' => {
      if (v === '' || v === null || v === undefined) return '';
      const n = Number(v);
      if (!Number.isFinite(n)) return '';
      return Math.round(Math.max(min, Math.min(max, n)) * 10) / 10;
    };
    const rawCheckups = Array.isArray(obj.checkups)
      ? obj.checkups.slice(0, 60)
      : fallback?.checkups || [];
    const sanitizedCheckups: import('./src/types').StudentHealthCheckupEntry[] = rawCheckups
      .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
      .map((c, idx) => {
        const h = toNumOrEmpty(c.heightCm, 40, 250);
        const w = toNumOrEmpty(c.weightKg, 5, 250);
        let bmiStr = String(c.bmi || '').trim().slice(0, 20);
        if (!bmiStr && typeof h === 'number' && typeof w === 'number' && h > 0 && w > 0) {
          const hm = h / 100;
          bmiStr = (w / (hm * hm)).toFixed(1);
        }
        return {
          id: String(c.id || `SHC-${Date.now()}-${idx}`).slice(0, 80),
          checkDate: String(c.checkDate || '').trim().slice(0, 30),
          roundLabel: String(c.roundLabel || '').trim().slice(0, 80),
          heightCm: h,
          weightKg: w,
          bmi: bmiStr,
          nutritionStatus: String(c.nutritionStatus || '').trim().slice(0, 60),
          visionLeft: String(c.visionLeft || '').trim().slice(0, 30),
          visionRight: String(c.visionRight || '').trim().slice(0, 30),
          hearingStatus: String(c.hearingStatus || '').trim().slice(0, 60),
          dentalStatus: String(c.dentalStatus || '').trim().slice(0, 60),
          dewormingGiven: Boolean(c.dewormingGiven),
          ironFolicGiven: Boolean(c.ironFolicGiven),
          vaccinationNote: String(c.vaccinationNote || '').trim().slice(0, 120),
          illnessSymptoms: String(c.illnessSymptoms || '').trim().slice(0, 240),
          treatmentAdvice: String(c.treatmentAdvice || '').trim().slice(0, 300),
          examinerName: String(c.examinerName || '').trim().slice(0, 100),
        };
      });

    const sanitized: import('./src/types').StudentHealthProfile = {
      bloodType: String(obj.bloodType ?? fallback?.bloodType ?? '').trim().slice(0, 20),
      heightCm: obj.heightCm !== undefined ? toNumOrEmpty(obj.heightCm, 40, 250) : fallback?.heightCm ?? '',
      weightKg: obj.weightKg !== undefined ? toNumOrEmpty(obj.weightKg, 5, 250) : fallback?.weightKg ?? '',
      visionLeft: String(obj.visionLeft ?? fallback?.visionLeft ?? '').trim().slice(0, 30),
      visionRight: String(obj.visionRight ?? fallback?.visionRight ?? '').trim().slice(0, 30),
      hearingStatus: String(obj.hearingStatus ?? fallback?.hearingStatus ?? '').trim().slice(0, 60),
      dentalStatus: String(obj.dentalStatus ?? fallback?.dentalStatus ?? '').trim().slice(0, 60),
      nutritionStatus: String(obj.nutritionStatus ?? fallback?.nutritionStatus ?? '').trim().slice(0, 60),
      vaccinationStatus: String(obj.vaccinationStatus ?? fallback?.vaccinationStatus ?? '').trim().slice(0, 80),
      dewormingDate: String(obj.dewormingDate ?? fallback?.dewormingDate ?? '').trim().slice(0, 30),
      ironFolicStatus: String(obj.ironFolicStatus ?? fallback?.ironFolicStatus ?? '').trim().slice(0, 60),
      allergies: String(obj.allergies ?? fallback?.allergies ?? '').trim().slice(0, 240),
      chronicConditions: String(obj.chronicConditions ?? fallback?.chronicConditions ?? '').trim().slice(0, 240),
      emergencyContact: String(obj.emergencyContact ?? fallback?.emergencyContact ?? '').trim().slice(0, 140),
      doctorNotes: String(obj.doctorNotes ?? fallback?.doctorNotes ?? '').trim().slice(0, 400),
      lastCheckDate: String(obj.lastCheckDate ?? fallback?.lastCheckDate ?? '').trim().slice(0, 30),
      checkups: sanitizedCheckups,
    };

    const hasAnyValue =
      Boolean(sanitized.bloodType) ||
      sanitized.heightCm !== '' ||
      sanitized.weightKg !== '' ||
      Boolean(sanitized.visionLeft) ||
      Boolean(sanitized.visionRight) ||
      Boolean(sanitized.hearingStatus) ||
      Boolean(sanitized.dentalStatus) ||
      Boolean(sanitized.nutritionStatus) ||
      Boolean(sanitized.vaccinationStatus) ||
      Boolean(sanitized.dewormingDate) ||
      Boolean(sanitized.ironFolicStatus) ||
      Boolean(sanitized.allergies) ||
      Boolean(sanitized.chronicConditions) ||
      Boolean(sanitized.emergencyContact) ||
      Boolean(sanitized.doctorNotes) ||
      Boolean(sanitized.lastCheckDate) ||
      (sanitized.checkups && sanitized.checkups.length > 0);

    return hasAnyValue ? sanitized : undefined;
  };

  app.post('/api/homeroom/student', (req, res) => {
    const db = loadDb();
    const { id, values, profile } = req.body || {};
    if (!Array.isArray(values)) {
      res.status(400).json({ success: false, message: 'ទិន្នន័យសិស្សមិនត្រឹមត្រូវ!' });
      return;
    }
    const padded = [...values];
    while (padded.length < 16) padded.push('');
    const studentName = String(padded[1] || '').trim();
    const className = String(padded[4] || '').trim();
    if (!studentName || !className) {
      res.status(400).json({ success: false, message: 'សូមបញ្ចូលឈ្មោះសិស្ស និងថ្នាក់ទី!' });
      return;
    }
    padded[1] = studentName;
    padded[4] = className;

    // Sync Column P (index 15) with profile.familyDiff bidirectionally
    const famDiff = (padded[15] || profile?.familyDiff || '').trim();
    padded[15] = famDiff;
    const orphan = (padded[11] || profile?.orphan || '').trim();
    const poverty = (padded[12] || profile?.poverty || '').trim();
    const disability = (padded[13] || profile?.disability || '').trim();
    const health = (padded[14] || profile?.health || '').trim();
    padded[11] = orphan;
    padded[12] = poverty;
    padded[13] = disability;
    padded[14] = health;

    const existingIdx = id ? db.studentsInfor.findIndex((s) => s.id === id) : -1;
    const existingRecord = existingIdx !== -1 ? db.studentsInfor[existingIdx] : null;

    const studentStatus = String(
      profile?.studentStatus || existingRecord?.profile?.studentStatus || 'សិស្សឡើងថ្នាក់'
    ).trim();
    const note =
      profile && Object.prototype.hasOwnProperty.call(profile, 'note')
        ? String(profile.note || '').trim()
        : String(existingRecord?.profile?.note || '').trim();

    const birthPlace =
      profile && Object.prototype.hasOwnProperty.call(profile, 'birthPlace')
        ? hasAnyAddressPart(profile.birthPlace)
          ? sanitizeStructuredAddress(profile.birthPlace)
          : undefined
        : existingRecord?.profile?.birthPlace;

    let currentAddress =
      profile && Object.prototype.hasOwnProperty.call(profile, 'currentAddress')
        ? hasAnyAddressPart(profile.currentAddress)
          ? sanitizeStructuredAddress(profile.currentAddress)
          : undefined
        : existingRecord?.profile?.currentAddress;

    if (currentAddress) {
      const formattedAddr = formatCambodiaAddress(currentAddress);
      padded[6] = formattedAddr;
    } else if (profile && Object.prototype.hasOwnProperty.call(profile, 'currentAddress')) {
      padded[6] = '';
    } else if (!currentAddress && String(padded[6] || '').trim()) {
      const parsedFromRaw = parseCambodiaAddress(String(padded[6] || '').trim());
      if (hasAnyAddressPart(parsedFromRaw)) {
        currentAddress = parsedFromRaw;
      }
    }

    const scholarshipType =
      profile && Object.prototype.hasOwnProperty.call(profile, 'scholarshipType')
        ? String(profile.scholarshipType || '').trim()
        : String(existingRecord?.profile?.scholarshipType || '').trim();
    const scholarshipCustom =
      profile && Object.prototype.hasOwnProperty.call(profile, 'scholarshipCustom')
        ? String(profile.scholarshipCustom || '').trim()
        : String(existingRecord?.profile?.scholarshipCustom || '').trim();

    const studentGradeNum = extractHomeroomGradeNumber(className);
    const isHighSchoolStudent =
      studentGradeNum !== null && studentGradeNum >= 10 && studentGradeNum <= 12;
    const classDefaultTrack = isHighSchoolStudent
      ? db.homeroomClassTracks?.[normalizeHomeroomTrackKey(className)] || ''
      : '';
    const rawClassTrack =
      profile && Object.prototype.hasOwnProperty.call(profile, 'classTrack')
        ? String(profile.classTrack || '').trim()
        : existingRecord
        ? String(existingRecord.profile?.classTrack || '').trim()
        : classDefaultTrack;
    const normalizedStudentTrack = normalizeClassTrackValue(rawClassTrack);
    const classTrack = isHighSchoolStudent
      ? normalizedStudentTrack.ok
        ? normalizedStudentTrack.value
        : rawClassTrack
      : '';

    const resolvedStudentId = String(padded[0] || `S-${Date.now().toString().slice(-4)}`).trim();
    padded[0] = resolvedStudentId;

    let resolvedPhoto = existingRecord?.profile?.photo || '';
    if (profile && Object.prototype.hasOwnProperty.call(profile, 'photo')) {
      const photoCheck = sanitizeProfilePhotoUrl(profile.photo);
      if (!photoCheck.ok) {
        res.status(400).json({ success: false, message: photoCheck.error || 'ទម្រង់រូបភាពសិស្សមិនត្រឹមត្រូវ!' });
        return;
      }
      resolvedPhoto = photoCheck.value;
    }

    const resolvedHealthProfile =
      profile && Object.prototype.hasOwnProperty.call(profile, 'healthProfile')
        ? sanitizeStudentHealthProfileServer(profile.healthProfile, existingRecord?.profile?.healthProfile)
        : existingRecord?.profile?.healthProfile;

    const pickStudentStr = (key: keyof import('./src/types').StudentProfile, maxLen = 160): string => {
      if (profile && Object.prototype.hasOwnProperty.call(profile, key)) {
        return String(profile[key] ?? '').trim().slice(0, maxLen);
      }
      return String(existingRecord?.profile?.[key] ?? '').trim().slice(0, maxLen);
    };

    const geipId = pickStudentStr('geipId', 80);
    const nameLatin = pickStudentStr('nameLatin', 120);
    const nationality = pickStudentStr('nationality', 60);
    const ethnicity = pickStudentStr('ethnicity', 60);
    const religion = pickStudentStr('religion', 60);
    const studentPhone = pickStudentStr('studentPhone', 60);
    const fatherPhone = pickStudentStr('fatherPhone', 60);
    const motherPhone = pickStudentStr('motherPhone', 60);
    const guardianName = pickStudentStr('guardianName', 120);
    const guardianJob = pickStudentStr('guardianJob', 120);
    const guardianPhone = pickStudentStr('guardianPhone', 60);
    const guardianRelation = pickStudentStr('guardianRelation', 60);
    const poorCardNo = pickStudentStr('poorCardNo', 80);
    const previousSchool = pickStudentStr('previousSchool', 160);
    const previousClass = pickStudentStr('previousClass', 60);
    const residenceType = pickStudentStr('residenceType', 80);
    const distanceToSchool = pickStudentStr('distanceToSchool', 60);
    const shift = pickStudentStr('shift', 60);
    const enrollmentDate = pickStudentStr('enrollmentDate', 60);
    const slowLearnerSupport = pickStudentStr('slowLearnerSupport', 160);
    const pisaEligibleNote = pickStudentStr('pisaEligibleNote', 160);
    const resolvedLinkFields =
      profile && Object.prototype.hasOwnProperty.call(profile, 'linkFields')
        ? sanitizeLinkFieldsServer(profile.linkFields)
        : existingRecord?.profile?.linkFields;

    const normalizedStuGender = normalizeGenderValue(String(padded[2] || 'ប្រុស').trim());
    padded[2] = normalizedStuGender;

    const record: StudentRecord = {
      id: id || `STU-${Date.now()}`,
      studentId: resolvedStudentId,
      studentName,
      gender: normalizedStuGender,
      dob: String(padded[3] || '').trim(),
      className,
      parentPhone: String(padded[5] || '').trim(),
      address: String(padded[6] || '').trim(),
      values: padded.map((v) => String(v ?? '')),
      profile: {
        orphan,
        poverty,
        familyDiff: famDiff,
        disability,
        health,
        ...(resolvedHealthProfile ? { healthProfile: resolvedHealthProfile } : {}),
        studentStatus,
        note,
        ...(classTrack ? { classTrack } : {}),
        ...(resolvedPhoto ? { photo: resolvedPhoto } : {}),
        ...(scholarshipType ? { scholarshipType } : {}),
        ...(scholarshipType === 'ផ្សេងៗ' && scholarshipCustom ? { scholarshipCustom } : {}),
        ...(birthPlace ? { birthPlace } : {}),
        ...(currentAddress ? { currentAddress } : {}),
        ...(geipId ? { geipId } : {}),
        ...(nameLatin ? { nameLatin } : {}),
        ...(nationality ? { nationality } : {}),
        ...(ethnicity ? { ethnicity } : {}),
        ...(religion ? { religion } : {}),
        ...(studentPhone ? { studentPhone } : {}),
        ...(fatherPhone ? { fatherPhone } : {}),
        ...(motherPhone ? { motherPhone } : {}),
        ...(guardianName ? { guardianName } : {}),
        ...(guardianJob ? { guardianJob } : {}),
        ...(guardianPhone ? { guardianPhone } : {}),
        ...(guardianRelation ? { guardianRelation } : {}),
        ...(poorCardNo ? { poorCardNo } : {}),
        ...(previousSchool ? { previousSchool } : {}),
        ...(previousClass ? { previousClass } : {}),
        ...(residenceType ? { residenceType } : {}),
        ...(distanceToSchool ? { distanceToSchool } : {}),
        ...(shift ? { shift } : {}),
        ...(enrollmentDate ? { enrollmentDate } : {}),
        ...(slowLearnerSupport ? { slowLearnerSupport } : {}),
        ...(pisaEligibleNote ? { pisaEligibleNote } : {}),
        ...(resolvedLinkFields ? { linkFields: resolvedLinkFields } : {}),
      },
    };

    if (existingIdx !== -1) db.studentsInfor[existingIdx] = record;
    else db.studentsInfor.unshift(record);
    saveDb(db);
    res.json({ success: true, message: 'បានរក្សាទុកព័ត៌មានសិស្សជោគជ័យ!', record });
  });

  app.post('/api/homeroom/student/health', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const studentIdKey = String(body.id || '').trim();
    if (!studentIdKey) {
      res.status(400).json({ success: false, message: 'មិនបានបញ្ជាក់អត្តសញ្ញាណសិស្ស!' });
      return;
    }

    const idx = db.studentsInfor.findIndex((s) => s.id === studentIdKey);
    if (idx === -1) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញទិន្នន័យសិស្សនេះទេ!' });
      return;
    }
    const existing = db.studentsInfor[idx];

    const tokenPayload = verifyAuthSessionToken(resolveSessionTokenFromRequest(req));
    const actorName =
      tokenPayload?.userName ||
      decodeHeaderActor(req.headers['x-actor-name']) ||
      String(body.userName || '').trim();
    if (!actorName) {
      res.status(401).json({ success: false, message: 'សូមចូលប្រព័ន្ធជាមុនសិន!' });
      return;
    }
    const actorSession = buildUserSession(db, actorName, tokenPayload?.isAdmin || Boolean(body.isAdmin));
    const isLeader =
      actorSession.isAdmin ||
      actorSession.isApprover ||
      /នាយក|នាយិកា/.test(String(actorSession.duty || ''));
    const hasHomeroomScope = actorSession.assignedClasses.some(
      (c) => normalizeHomeroomClassCode(c) === normalizeHomeroomClassCode(existing.className)
    );
    if (!isLeader && !hasHomeroomScope) {
      res.status(403).json({
        success: false,
        message: `អ្នកមិនមានសិទ្ធិកែប្រែព័ត៌មានសុខភាពសិស្សថ្នាក់ ${existing.className} ទេ!`,
      });
      return;
    }

    const nextHealthLabel =
      body.health !== undefined
        ? String(body.health || '').trim().slice(0, 120)
        : existing.values?.[14] || existing.profile?.health || '';

    const nextHealthProfile = sanitizeStudentHealthProfileServer(
      body.healthProfile,
      existing.profile?.healthProfile
    );

    const nextValues = [...(existing.values || [])];
    while (nextValues.length < 16) nextValues.push('');
    nextValues[14] = nextHealthLabel;

    const updatedRecord: StudentRecord = {
      ...existing,
      values: nextValues,
      profile: {
        ...(existing.profile || {}),
        health: nextHealthLabel,
        ...(nextHealthProfile ? { healthProfile: nextHealthProfile } : {}),
      },
    };
    if (!nextHealthProfile && updatedRecord.profile) {
      delete updatedRecord.profile.healthProfile;
    }

    db.studentsInfor[idx] = updatedRecord;
    saveDb(db);
    res.json({
      success: true,
      message: `បានរក្សាទុកការតាមដានសុខភាពរបស់សិស្ស ${updatedRecord.studentName} ជោគជ័យ!`,
      record: updatedRecord,
    });
  });

  app.post('/api/homeroom/health/sync-from-students', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const requestedClass = String(body.className || 'ALL').trim();

    const tokenPayload = verifyAuthSessionToken(resolveSessionTokenFromRequest(req));
    const actorName =
      tokenPayload?.userName ||
      decodeHeaderActor(req.headers['x-actor-name']) ||
      String(body.userName || '').trim();
    if (!actorName) {
      res.status(401).json({ success: false, message: 'សូមចូលប្រព័ន្ធជាមុនសិន!' });
      return;
    }

    const actorSession = buildUserSession(db, actorName, tokenPayload?.isAdmin || Boolean(body.isAdmin));
    const isLeader =
      actorSession.isAdmin ||
      actorSession.isApprover ||
      /នាយក|នាយិកា/.test(String(actorSession.duty || ''));

    if (!isLeader && requestedClass !== 'ALL') {
      const hasClassScope = actorSession.assignedClasses.some(
        (c) => normalizeHomeroomClassCode(c) === normalizeHomeroomClassCode(requestedClass)
      );
      if (!hasClassScope) {
        res.status(403).json({
          success: false,
          message: `អ្នកមិនមានសិទ្ធិទាញទិន្នន័យសុខភាពសិស្សថ្នាក់ ${requestedClass} ទេ!`,
        });
        return;
      }
    }

    const allowedClassSet = new Set(
      actorSession.assignedClasses.map((c) => normalizeHomeroomClassCode(c))
    );
    const reqClassKey = requestedClass && requestedClass !== 'ALL' ? normalizeHomeroomClassCode(requestedClass) : '';
    const skipWords = new Set(['គ្មាន', 'ធម្មតា', 'ល្អ', 'ទេ', '-', 'មិនមាន', 'n/a']);
    const todayYmd = getTodayYMD();

    let totalScoped = 0;
    let syncedCount = 0;

    for (let i = 0; i < db.studentsInfor.length; i++) {
      const stu = db.studentsInfor[i];
      const clsKey = normalizeHomeroomClassCode(stu.className);
      if (reqClassKey && clsKey !== reqClassKey) continue;
      if (!isLeader && !allowedClassSet.has(clsKey)) continue;

      totalScoped++;
      const infoHealth = String(stu.values?.[14] || stu.profile?.health || '').trim().slice(0, 120);
      const infoDisability = String(stu.values?.[13] || stu.profile?.disability || '').trim().slice(0, 120);
      const parentPhone = String(stu.parentPhone || stu.values?.[11] || '').trim().slice(0, 60);
      const infoNote = String(stu.profile?.note || '').trim().slice(0, 300);

      const existingHp = stu.profile?.healthProfile ? { ...stu.profile.healthProfile } : {};
      let modified = false;

      const nextValues = [...(stu.values || [])];
      while (nextValues.length < 16) nextValues.push('');
      if (infoHealth && nextValues[14] !== infoHealth) {
        nextValues[14] = infoHealth;
        modified = true;
      }

      if (parentPhone && !existingHp.emergencyContact) {
        existingHp.emergencyContact = parentPhone;
        modified = true;
      }

      if (infoHealth && !skipWords.has(infoHealth.toLowerCase()) && !existingHp.chronicConditions) {
        existingHp.chronicConditions = infoHealth;
        modified = true;
      }

      const disabilityValid = infoDisability && !skipWords.has(infoDisability.toLowerCase());
      const noteParts: string[] = [];
      if (disabilityValid) noteParts.push(`ពិការភាព៖ ${infoDisability}`);
      if (infoNote) noteParts.push(infoNote);
      const mergedNote = noteParts.join(' · ').slice(0, 400);
      if (mergedNote && !existingHp.doctorNotes) {
        existingHp.doctorNotes = mergedNote;
        modified = true;
      }

      if ((infoHealth || disabilityValid) && !existingHp.lastCheckDate) {
        existingHp.lastCheckDate = todayYmd;
        modified = true;
      }

      if (modified) {
        db.studentsInfor[i] = {
          ...stu,
          values: nextValues,
          profile: {
            ...(stu.profile || {}),
            health: infoHealth || stu.profile?.health || '',
            disability: infoDisability || stu.profile?.disability || '',
            healthProfile: existingHp,
          },
        };
        syncedCount++;
      }
    }

    if (syncedCount > 0) {
      saveDb(db);
    }

    res.json({
      success: true,
      syncedCount,
      totalScoped,
      message:
        syncedCount > 0
          ? `បានទាញយក និងធ្វើបច្ចុប្បន្នភាពទិន្នន័យសុខភាពសិស្សចំនួន ${syncedCount} នាក់ពីព័ត៌មានសិស្សជោគជ័យ!`
          : `ទិន្នន័យសុខភាពសិស្សទាំង ${totalScoped} នាក់បានធ្វើសមកាលកម្មរួចរាល់ហើយ!`,
    });
  });

  // Teacher / Admin quick save student ID card photo
  app.post('/api/homeroom/student/photo', (req, res) => {
    const db = loadDb();
    const { id, photoUrl } = req.body || {};
    const targetId = String(id || '').trim();
    if (!targetId) {
      res.status(400).json({ success: false, message: 'មិនស្គាល់លេខសម្គាល់សិស្ស!' });
      return;
    }
    const idx = db.studentsInfor.findIndex((s) => s.id === targetId);
    if (idx === -1) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញទិន្នន័យសិស្ស!' });
      return;
    }
    const check = sanitizeProfilePhotoUrl(photoUrl);
    if (!check.ok) {
      res.status(400).json({ success: false, message: check.error || 'ទម្រង់រូបភាពមិនត្រឹមត្រូវ!' });
      return;
    }
    const prevProfile = db.studentsInfor[idx].profile || {};
    const nextProfile = { ...prevProfile };
    if (check.value) nextProfile.photo = check.value;
    else delete nextProfile.photo;

    db.studentsInfor[idx] = {
      ...db.studentsInfor[idx],
      profile: nextProfile,
    };
    saveDb(db);
    res.json({
      success: true,
      message: check.value
        ? 'បានរក្សាទុករូបថតកាតសិស្សជោគជ័យ!'
        : 'បានលុបរូបថតកាតសិស្សរួចរាល់!',
      record: db.studentsInfor[idx],
      photo: check.value,
    });
  });

  // Public Student QR Profile & Academic Results Portal endpoint (no login required)
  app.get('/api/public/student/:code', (req, res) => {
    const db = loadDb();
    const rawCode = decodeURIComponent(String(req.params.code || '')).trim();
    if (!rawCode) {
      res.status(400).json({ success: false, message: 'លេខកូដសិស្សមិនត្រឹមត្រូវ!' });
      return;
    }

    const codeLower = rawCode.toLowerCase();
    const student =
      db.studentsInfor.find((s) => String(s.id || '').trim().toLowerCase() === codeLower) ||
      db.studentsInfor.find((s) => String(s.studentId || '').trim().toLowerCase() === codeLower);

    if (!student) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញព័ត៌មានសិស្សសម្រាប់ QR Code នេះទេ!' });
      return;
    }

    const clsUpper = String(student.className || '').trim().toUpperCase();
    const normStuName = normalizeName(student.studentName || '');
    const stuIdStr = String(student.studentId || '').trim();

    const homeroomTeacherEmp = db.employees.find((e) =>
      parseClassList(e.homeroomClass || '').some((c) => c.toUpperCase() === clsUpper)
    );
    const homeroomTeacher = homeroomTeacherEmp
      ? {
          nameKh: homeroomTeacherEmp.nameKh,
          phone: homeroomTeacherEmp.phone || '',
          duty: homeroomTeacherEmp.duty || 'គ្រូបន្ទុកថ្នាក់',
          subject: homeroomTeacherEmp.subject || '',
        }
      : null;

    const studentResults = (db.studentMonthly || []).filter((m) => {
      const sameClass = String(m.className || '').trim().toUpperCase() === clsUpper;
      const sameName = normalizeName(m.studentName || '') === normStuName;
      const sameId = Boolean(stuIdStr && m.studentId && String(m.studentId).trim() === stuIdStr);
      return (sameId && sameName) || (sameClass && sameName);
    });

    const resultsByYear: Record<string, typeof studentResults> = {};
    for (const entry of studentResults) {
      const yr = String(entry.academicYear || '').trim() || 'បច្ចុប្បន្ន';
      if (!resultsByYear[yr]) resultsByYear[yr] = [];
      resultsByYear[yr].push(entry);
    }

    const academicYears = Object.keys(resultsByYear).sort((a, b) => b.localeCompare(a));

    const currentAddress =
      student.profile?.currentAddress && hasAnyAddressPart(student.profile.currentAddress)
        ? student.profile.currentAddress
        : parseCambodiaAddress(student.address || student.values?.[6] || '');
    const birthPlace =
      student.profile?.birthPlace && hasAnyAddressPart(student.profile.birthPlace)
        ? student.profile.birthPlace
        : undefined;

    const disciplineRecords = (db.studentDiscipline || [])
      .filter((d) => {
        const sameId = Boolean(stuIdStr && (d.studentId === stuIdStr || d.studentCode === stuIdStr || d.studentId === student.id));
        const sameClassName =
          String(d.className || '').trim().toUpperCase() === clsUpper &&
          normalizeName(d.studentName || '') === normStuName;
        return sameId || sameClassName;
      })
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

    const publicSchoolEvents = (db.schoolEvents || [])
      .filter((e) => e.audience === 'ALL' || e.audience === 'STUDENTS')
      .sort((a, b) => String(b.startDate || '').localeCompare(String(a.startDate || '')))
      .slice(0, 8);

    const normClsKey = normalizeClassKeyServer(student.className || '');
    const qrCfgRaw = (db.studentQrAttendanceConfigs || {})[normClsKey];
    const qrAttendance = {
      enabled: qrCfgRaw ? Boolean(qrCfgRaw.enabled) : true,
      allowSelfCheckin: qrCfgRaw ? Boolean(qrCfgRaw.allowSelfCheckin) : false,
      requireClassPin: qrCfgRaw ? Boolean(qrCfgRaw.requireClassPin) : true,
      morningStart: qrCfgRaw?.morningStart || '06:30',
      morningLateAfter: qrCfgRaw?.morningLateAfter || '07:15',
      morningEnd: qrCfgRaw?.morningEnd || '11:30',
      afternoonStart: qrCfgRaw?.afternoonStart || '12:30',
      afternoonLateAfter: qrCfgRaw?.afternoonLateAfter || '13:15',
      afternoonEnd: qrCfgRaw?.afternoonEnd || '17:30',
      defaultSession: qrCfgRaw?.defaultSession || 'ពេញមួយថ្ងៃ',
    };

    const todayYmd = getTodayYMD();
    const todayAttendance =
      (db.studentDailyAttendance || []).find(
        (r) =>
          r.date === todayYmd &&
          normalizeClassKeyServer(r.className) === normClsKey &&
          ((stuIdStr && (r.studentId === stuIdStr || r.studentId === student.id)) ||
            normalizeName(r.studentName) === normStuName)
      ) || null;

    res.json({
      success: true,
      orgInfo: db.settings.orgInfo,
      student: {
        ...student,
        address: formatCambodiaAddress(currentAddress) || student.address || student.values?.[6] || '',
        profile: {
          ...student.profile,
          ...(hasAnyAddressPart(currentAddress) ? { currentAddress } : {}),
          ...(birthPlace ? { birthPlace } : {}),
        },
      },
      homeroomTeacher,
      academicYears,
      resultsByYear,
      disciplineRecords,
      schoolEvents: publicSchoolEvents,
      qrAttendance,
      todayAttendance,
      todayDate: todayYmd,
      serverTime: getNowHHMMSS().slice(0, 5),
    });
  });

  // Public Student Self-Check-in via Student QR Card (rate-limited, class PIN protected when enabled)
  app.post('/api/public/student/:code/checkin', (req, res) => {
    const clientIp = String(req.ip || req.socket?.remoteAddress || 'unknown');
    if (!checkPhotoRateLimit(clientIp, 'public-student-checkin', 20, 60_000)) {
      res.status(429).json({
        success: false,
        message: 'សំណើចុះវត្តមានច្រើនពេក! សូមរង់ចាំបន្តិចរួចព្យាយាមម្ដងទៀត។',
      });
      return;
    }

    const db = loadDb();
    let rawCode = '';
    try {
      rawCode = decodeURIComponent(String(req.params.code || '')).trim();
    } catch {
      rawCode = String(req.params.code || '').trim();
    }
    if (!rawCode) {
      res.status(400).json({ success: false, message: 'លេខកូដសិស្សមិនត្រឹមត្រូវ!' });
      return;
    }

    const codeLower = rawCode.toLowerCase();
    const student =
      db.studentsInfor.find((s) => String(s.id || '').trim().toLowerCase() === codeLower) ||
      db.studentsInfor.find((s) => String(s.studentId || '').trim().toLowerCase() === codeLower);
    if (!student) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញព័ត៌មានសិស្សសម្រាប់ QR Code នេះទេ!' });
      return;
    }

    const normCls = normalizeClassKeyServer(student.className || '');
    const cfg = (db.studentQrAttendanceConfigs || {})[normCls];
    if (!cfg || !cfg.enabled || !cfg.allowSelfCheckin) {
      res.status(403).json({
        success: false,
        message: 'គ្រូបន្ទុកថ្នាក់មិនទាន់បើកមុខងារឱ្យសិស្សចុះវត្តមានដោយខ្លួនឯងតាម QR សម្រាប់ថ្នាក់នេះទេ!',
      });
      return;
    }

    const body = req.body || {};
    if (cfg.requireClassPin) {
      const providedPin = String(body.pin || '').trim();
      const expectedPin = String(cfg.classPin || '').trim();
      if (!providedPin || !expectedPin || providedPin !== expectedPin) {
        res.status(403).json({
          success: false,
          message: 'លេខកូដ PIN ថ្នាក់រៀនមិនត្រឹមត្រូវ! សូមសួរលេខកូដ PIN ពីគ្រូបន្ទុកថ្នាក់។',
        });
        return;
      }
    }

    const todayYmd = getTodayYMD();
    const nowHHMM = getNowHHMMSS().slice(0, 5);
    const nowDt = getNowDateTime();
    const academicYear = getCurrentAcademicYear();
    const sessionChoice: 'ពេញមួយថ្ងៃ' | 'ពេលព្រឹក' | 'ពេលរសៀល' =
      body.session === 'ពេលព្រឹក' || body.session === 'ពេលរសៀល' || body.session === 'ពេញមួយថ្ងៃ'
        ? body.session
        : nowHHMM >= (cfg.afternoonStart || '12:30')
        ? 'ពេលរសៀល'
        : cfg.defaultSession || 'ពេញមួយថ្ងៃ';

    const lateCutoff =
      sessionChoice === 'ពេលរសៀល'
        ? cfg.afternoonLateAfter || '13:15'
        : cfg.morningLateAfter || '07:15';
    const computedStatus: 'PRESENT' | 'LATE' = nowHHMM > lateCutoff ? 'LATE' : 'PRESENT';

    if (!Array.isArray(db.studentDailyAttendance)) db.studentDailyAttendance = [];
    const stuIdStr = String(student.studentId || student.id || '').trim();
    const normStuName = normalizeName(student.studentName || '');

    const existingIdx = db.studentDailyAttendance.findIndex(
      (r) =>
        r.date === todayYmd &&
        normalizeClassKeyServer(r.className) === normCls &&
        ((stuIdStr && (r.studentId === stuIdStr || r.studentId === student.id)) ||
          normalizeName(r.studentName) === normStuName)
    );

    if (
      existingIdx !== -1 &&
      (db.studentDailyAttendance[existingIdx].status === 'PRESENT' ||
        db.studentDailyAttendance[existingIdx].status === 'LATE')
    ) {
      res.json({
        success: true,
        alreadyCheckedIn: true,
        record: db.studentDailyAttendance[existingIdx],
        message: `សិស្ស ${student.studentName} បានចុះវត្តមានរួចរាល់សម្រាប់ថ្ងៃនេះហើយ!`,
      });
      return;
    }

    const record: import('./src/types').StudentDailyAttendanceRecord = {
      id: `${academicYear}__${todayYmd}__${normCls}__${stuIdStr || student.studentName}`,
      academicYear,
      date: todayYmd,
      className: student.className,
      studentId: stuIdStr,
      studentName: student.studentName,
      status: computedStatus,
      session: sessionChoice,
      note: `ស្កែន QR ខ្លួនឯង (${nowHHMM})`,
      updatedAt: nowDt,
      updatedBy: `QR សិស្ស (${student.studentName})`,
    };

    if (existingIdx !== -1) {
      db.studentDailyAttendance[existingIdx] = record;
    } else {
      db.studentDailyAttendance.push(record);
    }

    saveDb(db);
    res.json({
      success: true,
      alreadyCheckedIn: false,
      record,
      message:
        computedStatus === 'LATE'
          ? `បានចុះវត្តមាន (មកយឺត ម៉ោង ${nowHHMM}) សម្រាប់ ${student.studentName} ជោគជ័យ!`
          : `បានចុះវត្តមានមករៀន (ម៉ោង ${nowHHMM}) សម្រាប់ ${student.studentName} ជោគជ័យ!`,
    });
  });

  // Public Student QR Card Self-Service ID Photo Upload (scoped strictly to profile.photo of matched student)
  app.post('/api/public/student/:code/photo', (req, res) => {
    const clientIp = String(req.ip || req.socket?.remoteAddress || 'unknown');
    if (!checkPhotoRateLimit(clientIp, 'public-student-photo', 15, 60_000)) {
      res.status(429).json({
        success: false,
        message: 'សំណើផ្ទុករូបភាពច្រើនពេក! សូមរង់ចាំបន្តិចរួចព្យាយាមម្ដងទៀត។',
      });
      return;
    }

    const db = loadDb();
    let rawCode = '';
    try {
      rawCode = decodeURIComponent(String(req.params.code || '')).trim();
    } catch {
      rawCode = String(req.params.code || '').trim();
    }
    if (!rawCode) {
      res.status(400).json({ success: false, message: 'លេខកូដសិស្សមិនត្រឹមត្រូវ!' });
      return;
    }

    const codeLower = rawCode.toLowerCase();
    let idx = db.studentsInfor.findIndex((s) => String(s.id || '').trim().toLowerCase() === codeLower);
    if (idx === -1) {
      idx = db.studentsInfor.findIndex((s) => String(s.studentId || '').trim().toLowerCase() === codeLower);
    }
    if (idx === -1) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញព័ត៌មានសិស្សសម្រាប់ QR Code នេះទេ!' });
      return;
    }

    const { photoUrl } = req.body || {};
    const rawPhoto = String(photoUrl || '').trim();
    if (!rawPhoto) {
      res.status(400).json({ success: false, message: 'សូមថត ឬជ្រើសរើសរូបភាពជាមុនសិន!' });
      return;
    }
    if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(rawPhoto)) {
      res.status(400).json({ success: false, message: 'ទម្រង់រូបភាពមិនត្រឹមត្រូវទេ!' });
      return;
    }
    const check = sanitizeProfilePhotoUrl(rawPhoto);
    if (!check.ok || !check.value) {
      res.status(400).json({ success: false, message: check.error || 'ទម្រង់រូបភាពមិនត្រឹមត្រូវ!' });
      return;
    }

    db.studentsInfor[idx] = {
      ...db.studentsInfor[idx],
      profile: {
        ...(db.studentsInfor[idx].profile || {}),
        photo: check.value,
      },
    };
    saveDb(db);

    res.json({
      success: true,
      message: 'បានរក្សាទុករូបថតកាតសិស្សរបស់អ្នកជោគជ័យ!',
      photo: check.value,
    });
  });

  app.delete('/api/homeroom/student/:id', (req, res) => {
    const db = loadDb();
    const before = db.studentsInfor.length;
    db.studentsInfor = db.studentsInfor.filter((s) => s.id !== req.params.id);
    if (db.studentsInfor.length === before) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញទិន្នន័យសិស្សសម្រាប់លុបទេ!' });
      return;
    }
    saveDb(db);
    res.json({ success: true, message: 'បានលុបឈ្មោះសិស្សជោគជ័យ!' });
  });

  app.get('/api/homeroom/monthly', (req, res) => {
    const db = loadDb();
    const academicYear = String(req.query.academicYear || '').trim();
    const list = academicYear
      ? db.studentMonthly.filter((m) => String(m.academicYear || '').trim() === academicYear)
      : db.studentMonthly;
    res.json({ success: true, entries: list });
  });

  app.post('/api/homeroom/monthly', (req, res) => {
    const db = loadDb();
    const rawYear = String(req.body?.academicYear || '').trim();
    const rawMonth = String(req.body?.month || '').trim();
    const items = req.body?.items;
    if (!rawYear || !rawMonth || !Array.isArray(items)) {
      res.status(400).json({ success: false, message: 'ទិន្នន័យរបាយការណ៍ប្រចាំខែមិនគ្រប់គ្រាន់!' });
      return;
    }
    let savedCount = 0;
    let clearedCount = 0;

    for (const item of items) {
      const cls = String(item?.className || '').trim();
      const stuName = String(item?.studentName || '').trim();
      const stuId = String(item?.studentId || '').trim();
      if (!cls || !stuName) continue;

      const grade = String(item?.grade || '').trim();
      const absent = Math.max(0, Number(item?.absent) || 0);
      const isEmpty = !grade && absent === 0;

      const idx = db.studentMonthly.findIndex(
        (m) =>
          String(m.academicYear || '').trim() === rawYear &&
          String(m.month || '').trim() === rawMonth &&
          String(m.className || '').trim().toUpperCase() === cls.toUpperCase() &&
          normalizeName(m.studentName || '') === normalizeName(stuName) &&
          (!stuId || !m.studentId || String(m.studentId).trim() === stuId)
      );

      if (isEmpty) {
        if (idx !== -1) {
          db.studentMonthly.splice(idx, 1);
          clearedCount++;
        }
        continue;
      }

      const next = {
        academicYear: rawYear,
        month: rawMonth,
        className: cls,
        studentId: stuId,
        studentName: stuName,
        grade,
        absent,
      };
      if (idx !== -1) db.studentMonthly[idx] = next;
      else db.studentMonthly.push(next);
      savedCount++;
    }

    saveDb(db);
    const entries = db.studentMonthly.filter((m) => String(m.academicYear || '').trim() === rawYear);
    res.json({
      success: true,
      savedCount,
      clearedCount,
      entries,
      message:
        savedCount > 0
          ? `បានរក្សាទុកទិន្នន័យនិទ្ទេស/អវត្តមានសិស្ស ${savedCount} នាក់ជោគជ័យ!`
          : clearedCount > 0
          ? `បានធ្វើបច្ចុប្បន្នភាពទិន្នន័យសិស្សជោគជ័យ!`
          : 'មិនមានទិន្នន័យនិទ្ទេស ឬអវត្តមានថ្មីត្រូវរក្សាទុកទេ។',
    });
  });

  // ---------------- HOMEROOM EXAMS & SEMESTER/ANNUAL GRADING ----------------
  const normalizeClassKeyServer = (raw: string): string => {
    const khDigits: Record<string, string> = {
      '០': '0', '១': '1', '២': '2', '៣': '3', '៤': '4',
      '៥': '5', '៦': '6', '៧': '7', '៨': '8', '៩': '9',
    };
    return String(raw || '')
      .replace(/[០-៩]/g, (d) => khDigits[d] || d)
      .replace(/ថ្នាក់ទី/g, '')
      .replace(/\s+/g, '')
      .toUpperCase();
  };

  app.get('/api/homeroom/exams', (req, res) => {
    const db = loadDb();
    const academicYear = String(req.query.academicYear || '').trim();
    const className = String(req.query.className || '').trim();
    const normCls = className ? normalizeClassKeyServer(className) : '';

    const exams = (db.homeroomExams || []).filter((sheet) => {
      if (academicYear && String(sheet.academicYear || '').trim() !== academicYear) return false;
      if (normCls && normalizeClassKeyServer(sheet.className) !== normCls) return false;
      return true;
    });

    const semesterConfigs = (db.homeroomSemesterConfigs || []).filter((cfg) => {
      if (academicYear && String(cfg.academicYear || '').trim() !== academicYear) return false;
      if (normCls && normalizeClassKeyServer(cfg.className) !== normCls) return false;
      return true;
    });

    // Extract unique subjects per normalized class directly from db.timetable
    const timetableSubjectsByClass: Record<string, string[]> = {};
    for (const entry of db.timetable || []) {
      const cKey = normalizeClassKeyServer(entry.gradeClass || '');
      const subj = String(entry.subject || '').trim();
      if (!cKey || !subj || /^(រដ្ឋបាល|ប្រចាំការ|សម្អាត|គ្មាន)$/i.test(subj)) continue;
      if (!timetableSubjectsByClass[cKey]) timetableSubjectsByClass[cKey] = [];
      if (!timetableSubjectsByClass[cKey].includes(subj)) {
        timetableSubjectsByClass[cKey].push(subj);
      }
    }

    res.json({
      success: true,
      exams,
      semesterConfigs,
      timetableSubjectsByClass,
      examLiveSheetConfig: db.settings.examLiveSheet || null,
    });
  });

  app.post('/api/homeroom/exams/save', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const academicYear = String(body.academicYear || getCurrentAcademicYear()).trim();
    const className = String(body.className || '').trim();
    const periodKey = String(body.periodKey || '').trim();

    if (!className || !periodKey) {
      res.status(400).json({ success: false, message: 'សូមជ្រើសរើសថ្នាក់ និងប្រភេទការប្រឡងជាមុនសិន!' });
      return;
    }

    const subjects = Array.isArray(body.subjects)
      ? body.subjects
          .map((s: any) => ({
            name: String(s?.name || '').trim(),
            maxScore: Math.max(1, Number(s?.maxScore) || 50),
          }))
          .filter((s: { name: string }) => Boolean(s.name))
      : [];

    const divisor = Math.max(0.1, Number(body.divisor) || 10);
    const passThreshold =
      body.passThreshold !== undefined && Number(body.passThreshold) > 0
        ? Number(body.passThreshold)
        : undefined;
    const gradeScale = body.gradeScale === 'KHMER' || body.gradeScale === 'BOTH' ? body.gradeScale : 'ABCDEF';
    const rows = body.rows && typeof body.rows === 'object' ? body.rows : {};

    if (!Array.isArray(db.homeroomExams)) db.homeroomExams = [];
    const normCls = normalizeClassKeyServer(className);
    const sheetId = `${academicYear}__${normCls}__${periodKey}`;

    const nextSheet = {
      id: sheetId,
      academicYear,
      className,
      periodKey,
      subjects,
      divisor,
      passThreshold,
      gradeScale,
      rows,
      updatedAt: getNowDateTime(),
      updatedBy: String(body.updatedBy || ''),
    };

    const existingIdx = db.homeroomExams.findIndex(
      (s) =>
        String(s.academicYear || '').trim() === academicYear &&
        normalizeClassKeyServer(s.className) === normCls &&
        s.periodKey === periodKey
    );
    if (existingIdx !== -1) {
      db.homeroomExams[existingIdx] = nextSheet;
    } else {
      db.homeroomExams.push(nextSheet);
    }

    // Sync monthly grades back into db.studentMonthly so QR Student Portal & legacy views stay in sync
    const monthMatch = periodKey.match(/^M(\d{1,2})$/);
    if (monthMatch) {
      const monthCode = monthMatch[1].padStart(2, '0');
      const totalMax = subjects.reduce((acc: number, s: { maxScore: number }) => acc + s.maxScore, 0);
      const maxAvg = totalMax > 0 ? totalMax / divisor : 50;

      for (const rowVal of Object.values(rows) as any[]) {
        const stuName = String(rowVal?.studentName || '').trim();
        const stuId = String(rowVal?.studentId || '').trim();
        if (!stuName) continue;

        let grade = '';
        if (rowVal?.studentStatus === 'បោះបង់') {
          grade = 'X';
        } else {
          let sum = 0;
          let count = 0;
          for (const sub of subjects) {
            const v = rowVal?.scores?.[sub.name];
            if (v !== '' && v !== undefined && v !== null && !Number.isNaN(Number(v))) {
              sum += Number(v);
              count += 1;
            }
          }
          if (count > 0) {
            const avg = sum / divisor;
            const pct = (avg / (maxAvg || 50)) * 100;
            grade =
              pct >= 90 ? 'A' : pct >= 80 ? 'B' : pct >= 70 ? 'C' : pct >= 60 ? 'D' : pct >= 50 ? 'E' : 'F';
          }
        }

        const mIdx = db.studentMonthly.findIndex(
          (m) =>
            String(m.academicYear || '').trim() === academicYear &&
            String(m.month || '').trim() === monthCode &&
            normalizeClassKeyServer(m.className) === normCls &&
            normalizeName(m.studentName || '') === normalizeName(stuName)
        );
        if (grade) {
          if (mIdx !== -1) {
            db.studentMonthly[mIdx].grade = grade;
          } else {
            db.studentMonthly.push({
              academicYear,
              month: monthCode,
              className,
              studentId: stuId,
              studentName: stuName,
              grade,
              absent: 0,
            });
          }
        }
      }
    }

    saveDb(db);
    res.json({
      success: true,
      sheet: nextSheet,
      message: 'បានរក្សាទុកតារាងពិន្ទុការប្រឡងជោគជ័យ!',
    });
  });

  app.post('/api/homeroom/semester-config/save', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const academicYear = String(body.academicYear || getCurrentAcademicYear()).trim();
    const className = String(body.className || '').trim();
    if (!className) {
      res.status(400).json({ success: false, message: 'សូមជ្រើសរើសថ្នាក់ជាមុនសិន!' });
      return;
    }

    if (!Array.isArray(db.homeroomSemesterConfigs)) db.homeroomSemesterConfigs = [];
    const normCls = normalizeClassKeyServer(className);
    const id = `${academicYear}__${normCls}`;

    const existingIdx = db.homeroomSemesterConfigs.findIndex(
      (c) =>
        String(c.academicYear || '').trim() === academicYear &&
        normalizeClassKeyServer(c.className) === normCls
    );
    const prev = existingIdx !== -1 ? db.homeroomSemesterConfigs[existingIdx] : undefined;

    const nextCfg = {
      id,
      academicYear,
      className,
      sem1Months: Array.isArray(body.sem1Months) && body.sem1Months.length === 3 ? body.sem1Months : prev?.sem1Months || ['M11', 'M12', 'M1'],
      sem2Months: Array.isArray(body.sem2Months) && body.sem2Months.length === 3 ? body.sem2Months : prev?.sem2Months || ['M4', 'M5', 'M6'],
      sem1PassThreshold: body.sem1PassThreshold !== undefined ? Number(body.sem1PassThreshold) || undefined : prev?.sem1PassThreshold,
      sem2PassThreshold: body.sem2PassThreshold !== undefined ? Number(body.sem2PassThreshold) || undefined : prev?.sem2PassThreshold,
      annualPassThreshold: body.annualPassThreshold !== undefined ? Number(body.annualPassThreshold) || undefined : prev?.annualPassThreshold,
      sem1Statuses: body.sem1Statuses !== undefined ? body.sem1Statuses : prev?.sem1Statuses || {},
      sem2Statuses: body.sem2Statuses !== undefined ? body.sem2Statuses : prev?.sem2Statuses || {},
      annualStatuses: body.annualStatuses !== undefined ? body.annualStatuses : prev?.annualStatuses || {},
      sem1PassOverrides: body.sem1PassOverrides !== undefined ? body.sem1PassOverrides : prev?.sem1PassOverrides || {},
      sem2PassOverrides: body.sem2PassOverrides !== undefined ? body.sem2PassOverrides : prev?.sem2PassOverrides || {},
      annualPassOverrides: body.annualPassOverrides !== undefined ? body.annualPassOverrides : prev?.annualPassOverrides || {},
      updatedAt: getNowDateTime(),
    };

    if (existingIdx !== -1) {
      db.homeroomSemesterConfigs[existingIdx] = nextCfg;
    } else {
      db.homeroomSemesterConfigs.push(nextCfg);
    }

    saveDb(db);
    res.json({
      success: true,
      config: nextCfg,
      message: 'បានរក្សាទុកការកំណត់ឆមាស និងប្រចាំឆ្នាំជោគជ័យ!',
    });
  });

  // ---------------- HOMEROOM EXAMS & TESTS GOOGLE SHEET SYNC ----------------
  const resolveExamLinkActorScope = (
    req: express.Request,
    db: import('./src/types').DatabaseSchema
  ) => {
    const actor = resolveAuthenticatedHomeroomActor(req, db);
    if (!actor.ok) return actor;
    if (actor.isAdmin) {
      return { ...actor, allowedClasses: undefined as string[] | undefined };
    }
    const emp = db.employees.find(
      (e) => normalizeName(e.nameKh) === normalizeName(actor.userName)
    );
    const assigned = parseClassList(emp?.homeroomClass || '');
    return { ...actor, allowedClasses: assigned };
  };

  app.get('/api/homeroom/exams/live-sheet/status', (req, res) => {
    const db = loadDb();
    const actor = resolveAuthenticatedHomeroomActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    res.json({
      success: true,
      config: db.settings.examLiveSheet || null,
    });
  });

  app.post('/api/homeroom/exams/live-sheet/discover', async (req, res) => {
    const db = loadDb();
    const actor = resolveExamLinkActorScope(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    if (!actor.isAdmin && (!actor.allowedClasses || actor.allowedClasses.length === 0)) {
      res.status(403).json({
        success: false,
        message: 'មានតែ Admin ឬគ្រូបន្ទុកថ្នាក់ប៉ុណ្ណោះដែលអាចស្វែងរក Tab ពិន្ទុបាន!',
      });
      return;
    }
    const rawUrl = String(req.body?.url || '').trim();
    const result = await discoverTabsFromStudentLink(rawUrl);
    const suggestedMappings = result.success ? suggestPeriodMappingsForTabs(result.tabs) : [];
    res.status(result.success ? 200 : 400).json({
      success: result.success,
      tabs: result.tabs,
      suggestedMappings,
      message:
        result.message ||
        (result.tabs.length > 0
          ? `រកឃើញ ${result.tabs.length} Tab (ផ្គូផ្គងស្វ័យប្រវត្តិ ${suggestedMappings.length} Tab)`
          : 'រកមិនឃើញបញ្ជី Tab ទេ (ប្រហែលជា Link CSV ផ្ទាល់ ឬត្រូវការបើក Share Anyone with the link)'),
    });
  });

  app.post('/api/homeroom/exams/live-sheet/config', (req, res) => {
    const db = loadDb();
    const actor = resolveExamLinkActorScope(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    if (!actor.isAdmin) {
      res.status(403).json({
        success: false,
        message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចរក្សាទុក ឬផ្ដាច់ Link ពិន្ទុរួមរបស់សាលាបាន!',
      });
      return;
    }
    const body = req.body || {};
    if (body.disconnect === true) {
      db.settings.examLiveSheet = {
        url: '',
        discoveredTabs: [],
        tabMappings: [],
        classScope: 'ALL',
        lastStatus: 'idle',
        lastMessage: 'បានផ្ដាច់តំណ Link ពិន្ទុ និងតេស្តរួចរាល់ (ពិន្ទុដែលបានទាញរួចនៅរក្សាដដែល)',
      };
      saveDb(db);
      res.json({
        success: true,
        config: db.settings.examLiveSheet,
        message: 'បានផ្ដាច់ Link ពិន្ទុ និងការធ្វើតេស្តជោគជ័យ!',
      });
      return;
    }

    const rawUrl = String(body.url || '').trim();
    const validated = validateStudentSheetUrl(rawUrl);
    if (!validated.valid || !validated.url) {
      res.status(400).json({
        success: false,
        message: validated.reason || 'តំណ Link Google Sheet មិនត្រឹមត្រូវ!',
      });
      return;
    }

    const tabMappings = Array.isArray(body.tabMappings)
      ? body.tabMappings
          .map((m: any) => ({
            periodKey: String(m?.periodKey || '').trim(),
            gid: String(m?.gid || '').trim().replace(/[^\d]/g, ''),
            sheetName: String(m?.sheetName || '').trim().slice(0, 120),
          }))
          .filter((m: any) => Boolean(m.periodKey) && (Boolean(m.gid) || Boolean(m.sheetName)))
      : [];

    const discoveredTabs = Array.isArray(body.discoveredTabs)
      ? body.discoveredTabs
          .map((t: any) => ({
            gid: String(t?.gid || '').trim().replace(/[^\d]/g, ''),
            name: String(t?.name || '').trim().slice(0, 120),
          }))
          .filter((t: any) => Boolean(t.gid) && Boolean(t.name))
      : db.settings.examLiveSheet?.discoveredTabs || [];

    const prev = db.settings.examLiveSheet;
    db.settings.examLiveSheet = {
      url: rawUrl,
      discoveredTabs,
      tabMappings,
      classScope: String(body.classScope || prev?.classScope || 'ALL').trim() || 'ALL',
      lastSyncedAt: prev?.lastSyncedAt,
      lastStatus: prev?.lastStatus || 'idle',
      lastMessage: 'បានរក្សាទុកការកំណត់ Link និង Tab ពិន្ទុជោគជ័យ!',
      lastImportedSheetsCount: prev?.lastImportedSheetsCount,
      lastImportedScoresCount: prev?.lastImportedScoresCount,
    };
    saveDb(db);
    res.json({
      success: true,
      config: db.settings.examLiveSheet,
      message: 'បានរក្សាទុកការកំណត់ Link និង Tab ពិន្ទុជោគជ័យ!',
    });
  });

  app.post('/api/homeroom/exams/live-sheet/sync', async (req, res) => {
    const db = loadDb();
    const actor = resolveExamLinkActorScope(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    if (!actor.isAdmin && (!actor.allowedClasses || actor.allowedClasses.length === 0)) {
      res.status(403).json({
        success: false,
        message: 'មានតែ Admin ឬគ្រូបន្ទុកថ្នាក់ប៉ុណ្ណោះដែលអាចទាញពិន្ទុពី Link បាន!',
      });
      return;
    }

    const body = req.body || {};
    const academicYear = String(body.academicYear || getCurrentAcademicYear()).trim();
    const rawUrl = String(body.url || db.settings.examLiveSheet?.url || '').trim();
    const targetClass = String(body.className || 'ALL').trim();

    if (!actor.isAdmin && targetClass !== 'ALL') {
      const allowedSet = new Set((actor.allowedClasses || []).map((c) => normalizeClassKeyServer(c)));
      if (!allowedSet.has(normalizeClassKeyServer(targetClass))) {
        res.status(403).json({
          success: false,
          message: `អ្នកមានសិទ្ធិទាញពិន្ទុសម្រាប់តែថ្នាក់បន្ទុករបស់អ្នក (${(actor.allowedClasses || []).join(', ')}) ប៉ុណ្ណោះ!`,
        });
        return;
      }
    }

    let mappings: import('./src/types').ExamLiveSheetTabMapping[] = [];
    if (body.periodKey && (body.gid || body.sheetName)) {
      mappings = [
        {
          periodKey: String(body.periodKey).trim(),
          gid: String(body.gid || '').trim().replace(/[^\d]/g, ''),
          sheetName: String(body.sheetName || '').trim().slice(0, 120),
        },
      ];
    } else if (Array.isArray(body.tabMappings) && body.tabMappings.length > 0) {
      mappings = body.tabMappings
        .map((m: any) => ({
          periodKey: String(m?.periodKey || '').trim(),
          gid: String(m?.gid || '').trim().replace(/[^\d]/g, ''),
          sheetName: String(m?.sheetName || '').trim().slice(0, 120),
        }))
        .filter((m: any) => Boolean(m.periodKey) && (Boolean(m.gid) || Boolean(m.sheetName)));
    } else if (db.settings.examLiveSheet?.tabMappings?.length) {
      mappings = db.settings.examLiveSheet.tabMappings;
    }

    const discoveredTabs = Array.isArray(body.discoveredTabs)
      ? body.discoveredTabs
          .map((t: any) => ({
            gid: String(t?.gid || '').trim().replace(/[^\d]/g, ''),
            name: String(t?.name || '').trim().slice(0, 120),
          }))
          .filter((t: any) => Boolean(t.gid) && Boolean(t.name))
      : undefined;

    const result = await syncExamTabsFromLink(db, {
      url: rawUrl,
      academicYear,
      mappings,
      targetClass,
      allowedClasses: actor.isAdmin ? undefined : actor.allowedClasses,
      updatedBy: actor.userName,
      saveConfig: actor.isAdmin && body.saveConfig !== false,
      discoveredTabs,
    });

    if (result.success || actor.isAdmin) {
      saveDb(db);
    }

    res.status(result.success ? 200 : 400).json(result);
  });

  // ---------------- HOMEROOM REPORTS (AUTO SUPPLEMENTARY & MANUAL ENTRY) ----------------
  const sanitizeNumInt = (v: unknown, max = 9999): number => {
    const n = Math.floor(Number(v));
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(max, n);
  };

  const sanitizeGradeCounts = (raw: any): import('./src/types').HomeroomManualGradeCounts => ({
    A: { t: sanitizeNumInt(raw?.A?.t), f: sanitizeNumInt(raw?.A?.f) },
    B: { t: sanitizeNumInt(raw?.B?.t), f: sanitizeNumInt(raw?.B?.f) },
    C: { t: sanitizeNumInt(raw?.C?.t), f: sanitizeNumInt(raw?.C?.f) },
    D: { t: sanitizeNumInt(raw?.D?.t), f: sanitizeNumInt(raw?.D?.f) },
    E: { t: sanitizeNumInt(raw?.E?.t), f: sanitizeNumInt(raw?.E?.f) },
    F: { t: sanitizeNumInt(raw?.F?.t), f: sanitizeNumInt(raw?.F?.f) },
  });

  const sanitizeDropoutRow = (r: any, fallbackClass: string, idx: number): import('./src/types').HomeroomReportDropoutEntry => ({
    id: String(r?.id || `DROP-${Date.now()}-${idx}`).slice(0, 80),
    studentId: String(r?.studentId || '').slice(0, 80),
    studentName: String(r?.studentName || '').slice(0, 140),
    gender: String(r?.gender || '').trim().slice(0, 20),
    dob: String(r?.dob || '').trim().slice(0, 40),
    className: String(r?.className || fallbackClass).trim().slice(0, 40),
    reason: String(r?.reason || '').trim().slice(0, 120),
    reasonDetail: String(r?.reasonDetail || '').slice(0, 200),
    village: String(r?.village || '').slice(0, 140),
    semester: r?.semester === 'ឆមាសទី១' || r?.semester === 'ឆមាសទី២' ? r.semester : '',
    month: String(r?.month || '').trim().slice(0, 40),
    contactedGuardian:
      r?.contactedGuardian === 'បានទាក់ទងរួច' ||
      r?.contactedGuardian === 'មិនទាន់បានទាក់ទង' ||
      r?.contactedGuardian === 'ទាក់ទងមិនបាន'
        ? r.contactedGuardian
        : '',
    guardianNote: String(r?.guardianNote || '').slice(0, 200),
  });

  const sanitizeTransferRow = (r: any, fallbackClass: string, idx: number): import('./src/types').HomeroomReportTransferEntry => ({
    id: String(r?.id || `TR-${Date.now()}-${idx}`).slice(0, 80),
    studentId: String(r?.studentId || '').slice(0, 80),
    studentName: String(r?.studentName || '').slice(0, 140),
    gender: String(r?.gender || '').trim().slice(0, 20),
    dob: String(r?.dob || '').trim().slice(0, 40),
    className: String(r?.className || fallbackClass).trim().slice(0, 40),
    transferType: r?.transferType === 'ផ្ទេរចូល' ? 'ផ្ទេរចូល' : 'ផ្ទេរចេញ',
    semester: r?.semester === 'ឆមាសទី១' || r?.semester === 'ឆមាសទី២' ? r.semester : '',
    fromToPlace: String(r?.fromToPlace || '').slice(0, 200),
    reason: String(r?.reason || '').slice(0, 200),
    note: String(r?.note || '').slice(0, 200),
  });

  const sanitizePromotionRow = (r: any, fallbackClass: string, idx: number): import('./src/types').HomeroomReportPromotionEntry => {
    const annualStatus: import('./src/types').HomeroomPromotionStatus =
      r?.annualStatus === 'ប្រឡងឡើងថ្នាក់' || r?.annualStatus === 'ត្រួតថ្នាក់'
        ? r.annualStatus
        : 'ឡើងថ្នាក់';
    const allowedReasons = new Set([
      '',
      'ធ្លាក់មធ្យមភាគ',
      'អវត្តមានច្រើន',
      'ធ្លាក់មធ្យមភាគ និងអវត្តមានច្រើន',
      'ផ្សេងៗ',
    ]);
    const rawReason = String(r?.reason || '').trim();
    const reason = (annualStatus === 'ឡើងថ្នាក់'
      ? ''
      : allowedReasons.has(rawReason)
      ? rawReason
      : 'ផ្សេងៗ') as import('./src/types').HomeroomPromotionReason;
    return {
      id: String(r?.id || `PROM-${Date.now()}-${idx}`).slice(0, 80),
      studentId: String(r?.studentId || '').slice(0, 80),
      studentName: String(r?.studentName || '').slice(0, 140),
      gender: String(r?.gender || '').trim().slice(0, 20),
      dob: String(r?.dob || '').trim().slice(0, 40),
      className: String(r?.className || fallbackClass).trim().slice(0, 40),
      annualAverage: String(r?.annualAverage ?? '').trim().slice(0, 20),
      annualAbsences: String(r?.annualAbsences ?? '').trim().slice(0, 20),
      annualStatus,
      reason,
      reasonDetail: annualStatus === 'ឡើងថ្នាក់' ? '' : String(r?.reasonDetail || '').slice(0, 200),
      note: String(r?.note || '').slice(0, 200),
    };
  };

  app.get('/api/homeroom/reports', (req, res) => {
    const db = loadDb();
    const className = String(req.query.className || '').trim();
    const normCls = className ? normalizeClassKeyServer(className) : '';
    const allReports = db.homeroomReports && typeof db.homeroomReports === 'object' ? db.homeroomReports : {};

    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);
    let allowedKeys: Set<string> | null = null;
    if (headerActor) {
      const session = buildUserSession(db, headerActor, false);
      if (!session.isAdmin) {
        allowedKeys = new Set(session.assignedClasses.map((c) => normalizeClassKeyServer(c)));
      }
    }

    const filtered: Record<string, import('./src/types').HomeroomClassReportEntry> = {};
    for (const [key, val] of Object.entries(allReports)) {
      if (normCls && key !== normCls && normalizeClassKeyServer(val?.className || '') !== normCls) {
        continue;
      }
      if (allowedKeys && !allowedKeys.has(normalizeClassKeyServer(val?.className || key))) {
        continue;
      }
      if (val) filtered[key] = val;
    }

    res.json({
      success: true,
      reports: filtered,
    });
  });

  app.post('/api/homeroom/reports/save', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const academicYear = String(body.academicYear || getCurrentAcademicYear()).trim();
    const className = String(body.className || body.report?.className || '').trim();
    const normCls = normalizeClassKeyServer(className);
    if (!normCls) {
      res.status(400).json({ success: false, message: 'សូមជ្រើសរើសថ្នាក់ទីជាមុនសិន!' });
      return;
    }

    const actorName = decodeHeaderActor(req.headers['x-actor-name']) || String(body.userName || '').trim();
    if (!actorName) {
      res.status(401).json({ success: false, message: 'សូមចូលប្រព័ន្ធជាមុនសិន!' });
      return;
    }
    const actorSession = buildUserSession(db, actorName, false);
    const hasClassScope = actorSession.assignedClasses.some(
      (c) => normalizeClassKeyServer(c) === normCls
    );
    if (!actorSession.isAdmin && !hasClassScope) {
      res.status(403).json({
        success: false,
        message: `អ្នកមិនមានសិទ្ធិកែប្រែរបាយការណ៍ថ្នាក់ ${className} ទេ!`,
      });
      return;
    }

    if (!db.homeroomReports || typeof db.homeroomReports !== 'object' || Array.isArray(db.homeroomReports)) {
      db.homeroomReports = {};
    }
    const prev = db.homeroomReports[normCls] || {
      className,
      academicYear,
    };
    const incoming = (body.report || {}) as Partial<import('./src/types').HomeroomClassReportEntry>;

    const nextReport: import('./src/types').HomeroomClassReportEntry = {
      ...prev,
      className,
      academicYear,
      updatedAt: getNowDateTime(),
      updatedBy: actorSession.nameKh || actorName,
    };

    if (incoming.autoDropoutMeta && typeof incoming.autoDropoutMeta === 'object') {
      const cleaned: Record<string, Partial<import('./src/types').HomeroomReportDropoutEntry>> = {};
      for (const [k, v] of Object.entries(incoming.autoDropoutMeta)) {
        if (!v || typeof v !== 'object') continue;
        cleaned[String(k).slice(0, 120)] = {
          reason: String(v.reason || '').slice(0, 120),
          reasonDetail: String(v.reasonDetail || '').slice(0, 200),
          village: String(v.village || '').slice(0, 140),
          semester: v.semester === 'ឆមាសទី១' || v.semester === 'ឆមាសទី២' ? v.semester : '',
          month: String(v.month || '').slice(0, 40),
          contactedGuardian:
            v.contactedGuardian === 'បានទាក់ទងរួច' ||
            v.contactedGuardian === 'មិនទាន់បានទាក់ទង' ||
            v.contactedGuardian === 'ទាក់ទងមិនបាន'
              ? v.contactedGuardian
              : '',
          guardianNote: String(v.guardianNote || '').slice(0, 200),
        };
      }
      nextReport.autoDropoutMeta = cleaned;
    }

    if (incoming.autoTransferMeta && typeof incoming.autoTransferMeta === 'object') {
      const cleaned: Record<string, Partial<import('./src/types').HomeroomReportTransferEntry>> = {};
      for (const [k, v] of Object.entries(incoming.autoTransferMeta)) {
        if (!v || typeof v !== 'object') continue;
        cleaned[String(k).slice(0, 120)] = {
          semester: v.semester === 'ឆមាសទី១' || v.semester === 'ឆមាសទី២' ? v.semester : '',
          fromToPlace: String(v.fromToPlace || '').slice(0, 200),
          reason: String(v.reason || '').slice(0, 200),
          note: String(v.note || '').slice(0, 200),
        };
      }
      nextReport.autoTransferMeta = cleaned;
    }

    if (incoming.autoPromotionMeta && typeof incoming.autoPromotionMeta === 'object') {
      const cleaned: Record<string, Partial<import('./src/types').HomeroomReportPromotionEntry>> = {};
      for (const [k, v] of Object.entries(incoming.autoPromotionMeta)) {
        if (!v || typeof v !== 'object') continue;
        const st =
          v.annualStatus === 'ឡើងថ្នាក់' || v.annualStatus === 'ប្រឡងឡើងថ្នាក់' || v.annualStatus === 'ត្រួតថ្នាក់'
            ? v.annualStatus
            : undefined;
        cleaned[String(k).slice(0, 120)] = {
          annualStatus: st,
          reason: st === 'ឡើងថ្នាក់' ? '' : (String(v.reason || '').slice(0, 120) as any),
          reasonDetail: st === 'ឡើងថ្នាក់' ? '' : String(v.reasonDetail || '').slice(0, 200),
          note: String(v.note || '').slice(0, 200),
        };
      }
      nextReport.autoPromotionMeta = cleaned;
    }

    if (incoming.autoMovementStart && typeof incoming.autoMovementStart === 'object') {
      nextReport.autoMovementStart = {
        startTotal: sanitizeNumInt(incoming.autoMovementStart.startTotal),
        startFemale: sanitizeNumInt(incoming.autoMovementStart.startFemale),
      };
    }

    if (incoming.manualOverallGrades && typeof incoming.manualOverallGrades === 'object') {
      const cleaned: Record<string, import('./src/types').HomeroomManualPeriodGradeEntry> = {};
      for (const [pKey, entry] of Object.entries(incoming.manualOverallGrades)) {
        if (!entry || typeof entry !== 'object') continue;
        cleaned[String(pKey).slice(0, 40)] = {
          totalStudents: sanitizeNumInt(entry.totalStudents),
          femaleStudents: sanitizeNumInt(entry.femaleStudents),
          activeStudents: sanitizeNumInt(entry.activeStudents),
          activeFemale: sanitizeNumInt(entry.activeFemale),
          passTotal: sanitizeNumInt(entry.passTotal),
          passFemale: sanitizeNumInt(entry.passFemale),
          failTotal: sanitizeNumInt(entry.failTotal),
          failFemale: sanitizeNumInt(entry.failFemale),
          dropoutTotal: sanitizeNumInt(entry.dropoutTotal),
          dropoutFemale: sanitizeNumInt(entry.dropoutFemale),
          counts: sanitizeGradeCounts(entry.counts),
        };
      }
      nextReport.manualOverallGrades = cleaned;
    }

    if (incoming.manualSubjectGrades && typeof incoming.manualSubjectGrades === 'object') {
      const cleaned: Record<string, import('./src/types').HomeroomManualSubjectRow[]> = {};
      for (const [pKey, rows] of Object.entries(incoming.manualSubjectGrades)) {
        if (!Array.isArray(rows)) continue;
        cleaned[String(pKey).slice(0, 40)] = rows.slice(0, 50).map((r: any) => ({
          subject: String(r?.subject || '').trim().slice(0, 100),
          totalStudents: sanitizeNumInt(r?.totalStudents),
          femaleStudents: sanitizeNumInt(r?.femaleStudents),
          counts: sanitizeGradeCounts(r?.counts),
        })).filter((r) => Boolean(r.subject));
      }
      nextReport.manualSubjectGrades = cleaned;
    }

    if (Array.isArray(incoming.manualDropouts)) {
      nextReport.manualDropouts = incoming.manualDropouts
        .filter((r) => Boolean(r && typeof r === 'object'))
        .slice(0, 300)
        .map((r, i) => sanitizeDropoutRow(r, className, i));
    }

    if (Array.isArray(incoming.manualTransfers)) {
      nextReport.manualTransfers = incoming.manualTransfers
        .filter((r) => Boolean(r && typeof r === 'object'))
        .slice(0, 300)
        .map((r, i) => sanitizeTransferRow(r, className, i));
    }

    if (Array.isArray(incoming.manualPromotions)) {
      nextReport.manualPromotions = incoming.manualPromotions
        .filter((r) => Boolean(r && typeof r === 'object'))
        .slice(0, 500)
        .map((r, i) => sanitizePromotionRow(r, className, i));
    }

    if (incoming.manualMovement && typeof incoming.manualMovement === 'object') {
      const m = incoming.manualMovement;
      nextReport.manualMovement = {
        className,
        startTotal: sanitizeNumInt(m.startTotal),
        startFemale: sanitizeNumInt(m.startFemale),
        dropSem1Total: sanitizeNumInt(m.dropSem1Total),
        dropSem1Female: sanitizeNumInt(m.dropSem1Female),
        inSem1Total: sanitizeNumInt(m.inSem1Total),
        inSem1Female: sanitizeNumInt(m.inSem1Female),
        outSem1Total: sanitizeNumInt(m.outSem1Total),
        outSem1Female: sanitizeNumInt(m.outSem1Female),
        dropSem2Total: sanitizeNumInt(m.dropSem2Total),
        dropSem2Female: sanitizeNumInt(m.dropSem2Female),
        inSem2Total: sanitizeNumInt(m.inSem2Total),
        inSem2Female: sanitizeNumInt(m.inSem2Female),
        outSem2Total: sanitizeNumInt(m.outSem2Total),
        outSem2Female: sanitizeNumInt(m.outSem2Female),
      };
    }

    db.homeroomReports[normCls] = nextReport;
    saveDb(db);
    res.json({
      success: true,
      report: nextReport,
      reports: db.homeroomReports,
      message: `បានរក្សាទុករបាយការណ៍ថ្នាក់ទី ${className} ជោគជ័យ!`,
    });
  });

  // ---------------- STUDENT DAILY ATTENDANCE ----------------
  const canAccessStudentAttendanceClass = (
    db: import('./src/types').DatabaseSchema,
    actorName: string,
    className: string
  ): {
    allowed: boolean;
    session: import('./src/types').UserSession | null;
    allowedClasses: Set<string>;
  } => {
    const cleanActor = String(actorName || '').trim();
    if (!cleanActor) {
      return { allowed: false, session: null, allowedClasses: new Set() };
    }
    const session = buildUserSession(db, cleanActor);
    const allowedClasses = new Set<string>(
      [...(session.assignedClasses || []), ...(session.teachingClasses || [])]
        .map((c) => normalizeClassKeyServer(c))
        .filter(Boolean)
    );
    if (session.isAdmin) {
      return { allowed: true, session, allowedClasses };
    }
    const targetKey = normalizeClassKeyServer(className);
    return {
      allowed: Boolean(targetKey && allowedClasses.has(targetKey)),
      session,
      allowedClasses,
    };
  };

  app.get('/api/homeroom/attendance', (req, res) => {
    const db = loadDb();
    const academicYear = String(req.query.academicYear || '').trim();
    const className = String(req.query.className || '').trim();
    const normCls = className ? normalizeClassKeyServer(className) : '';
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);

    let allowedScope: Set<string> | null = null;
    if (headerActor) {
      const access = canAccessStudentAttendanceClass(db, headerActor, className);
      if (!access.session) {
        res.status(401).json({ success: false, message: 'សូមចូលប្រើគណនីជាមុនសិន!' });
        return;
      }
      if (!access.session.isAdmin) {
        if (normCls && !access.allowed) {
          res.status(403).json({
            success: false,
            message: `អ្នកមិនមានសិទ្ធិមើលវត្តមានសិស្សថ្នាក់ទី ${className} ទេ!`,
          });
          return;
        }
        allowedScope = access.allowedClasses;
      }
    }

    const records = (db.studentDailyAttendance || []).filter((r) => {
      if (academicYear && String(r.academicYear || '').trim() !== academicYear) return false;
      const recClsKey = normalizeClassKeyServer(r.className);
      if (normCls && recClsKey !== normCls) return false;
      if (allowedScope && !allowedScope.has(recClsKey)) return false;
      return true;
    });

    res.json({ success: true, records });
  });

  app.post('/api/homeroom/attendance/save', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const academicYear = String(body.academicYear || getCurrentAcademicYear()).trim();
    const date = String(body.date || '').trim();
    const className = String(body.className || '').trim();
    const items = Array.isArray(body.items) ? body.items : [];
    const updatedBy = String(body.updatedBy || '');
    const actorName = decodeHeaderActor(req.headers['x-actor-name']) || updatedBy.trim();

    if (!actorName) {
      res.status(401).json({ success: false, message: 'សូមចូលប្រើគណនីជាមុនសិន!' });
      return;
    }

    if (!date || !className) {
      res.status(400).json({ success: false, message: 'សូមជ្រើសរើសកាលបរិច្ឆេទ និងថ្នាក់ជាមុនសិន!' });
      return;
    }

    const access = canAccessStudentAttendanceClass(db, actorName, className);
    if (!access.allowed) {
      res.status(403).json({
        success: false,
        message: `អ្នកមិនមានសិទ្ធិស្រង់វត្តមានសម្រាប់ថ្នាក់ទី ${className} ទេ!`,
      });
      return;
    }

    if (!Array.isArray(db.studentDailyAttendance)) db.studentDailyAttendance = [];
    const normCls = normalizeClassKeyServer(className);

    // Replace records for this academicYear + date + className
    db.studentDailyAttendance = db.studentDailyAttendance.filter(
      (r) =>
        !(
          String(r.academicYear || '').trim() === academicYear &&
          r.date === date &&
          normalizeClassKeyServer(r.className) === normCls
        )
    );

    const now = getNowDateTime();
    let savedCount = 0;
    for (const item of items) {
      const studentId = String(item?.studentId || '').trim();
      const studentName = String(item?.studentName || '').trim();
      const status = String(item?.status || 'PRESENT').trim();
      if (!studentName) continue;
      if (!['PRESENT', 'EXCUSED', 'UNEXCUSED', 'LATE'].includes(status)) continue;

      db.studentDailyAttendance.push({
        id: `${academicYear}__${date}__${normCls}__${studentId || studentName}`,
        academicYear,
        date,
        className,
        studentId,
        studentName,
        status: status as 'PRESENT' | 'EXCUSED' | 'UNEXCUSED' | 'LATE',
        session: item?.session || 'ពេញមួយថ្ងៃ',
        note: String(item?.note || '').trim(),
        updatedAt: now,
        updatedBy: actorName || updatedBy,
      });
      savedCount++;
    }

    // Also sync monthly absence count for this date's month into db.studentMonthly
    const ymMatch = date.match(/^(\d{4})-(\d{2})-\d{2}$/);
    if (ymMatch) {
      const monthCode = ymMatch[2];
      const absByStudent = new Map<string, { studentId: string; studentName: string; absent: number }>();
      for (const rec of db.studentDailyAttendance) {
        if (
          String(rec.academicYear || '').trim() === academicYear &&
          normalizeClassKeyServer(rec.className) === normCls &&
          rec.date.slice(5, 7) === monthCode
        ) {
          const k = normalizeName(rec.studentName);
          const cur = absByStudent.get(k) || {
            studentId: rec.studentId,
            studentName: rec.studentName,
            absent: 0,
          };
          if (rec.status === 'EXCUSED' || rec.status === 'UNEXCUSED') {
            cur.absent += 1;
          }
          absByStudent.set(k, cur);
        }
      }
      for (const info of absByStudent.values()) {
        const mIdx = db.studentMonthly.findIndex(
          (m) =>
            String(m.academicYear || '').trim() === academicYear &&
            String(m.month || '').trim() === monthCode &&
            normalizeClassKeyServer(m.className) === normCls &&
            normalizeName(m.studentName || '') === normalizeName(info.studentName)
        );
        if (mIdx !== -1) {
          db.studentMonthly[mIdx].absent = info.absent;
        } else if (info.absent > 0) {
          db.studentMonthly.push({
            academicYear,
            month: monthCode,
            className,
            studentId: info.studentId,
            studentName: info.studentName,
            grade: '',
            absent: info.absent,
          });
        }
      }
    }

    saveDb(db);
    const records = db.studentDailyAttendance.filter((r) => {
      if (String(r.academicYear || '').trim() !== academicYear) return false;
      if (access.session && !access.session.isAdmin) {
        return access.allowedClasses.has(normalizeClassKeyServer(r.className));
      }
      return true;
    });
    res.json({
      success: true,
      savedCount,
      records,
      message: `បានរក្សាទុកវត្តមានសិស្សថ្នាក់ ${className} ចំនួន ${savedCount} នាក់ជោគជ័យ!`,
    });
  });

  // ---------------- STUDENT QR ATTENDANCE CONFIG & TEACHER SCANNER ----------------
  const generateRandomPin4 = (): string => {
    const n = randomBytes(2).readUInt16BE(0) % 9000 + 1000;
    return String(n);
  };

  const ensureStudentQrConfig = (
    db: import('./src/types').DatabaseSchema,
    className: string
  ): import('./src/types').StudentQrAttendanceConfig => {
    if (!db.studentQrAttendanceConfigs || typeof db.studentQrAttendanceConfigs !== 'object') {
      db.studentQrAttendanceConfigs = {};
    }
    const key = normalizeClassKeyServer(className);
    const existing = db.studentQrAttendanceConfigs[key];
    if (existing) return existing;
    const created: import('./src/types').StudentQrAttendanceConfig = {
      className,
      enabled: true,
      allowSelfCheckin: false,
      requireClassPin: true,
      classPin: generateRandomPin4(),
      morningStart: '06:30',
      morningLateAfter: '07:15',
      morningEnd: '11:30',
      afternoonStart: '12:30',
      afternoonLateAfter: '13:15',
      afternoonEnd: '17:30',
      defaultSession: 'ពេញមួយថ្ងៃ',
      updatedAt: getNowDateTime(),
      updatedBy: 'System',
    };
    db.studentQrAttendanceConfigs[key] = created;
    return created;
  };

  const sanitizeTimeHHMM = (raw: unknown, fallback: string): string => {
    const s = String(raw || '').trim();
    return /^\d{2}:\d{2}$/.test(s) ? s : fallback;
  };

  app.get('/api/homeroom/qr-attendance/config', (req, res) => {
    const db = loadDb();
    const className = String(req.query.className || '').trim();
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);
    if (className) {
      if (headerActor) {
        const access = canAccessStudentAttendanceClass(db, headerActor, className);
        if (!access.allowed) {
          res.status(403).json({
            success: false,
            message: `អ្នកមិនមានសិទ្ធិមើលការកំណត់ QR ថ្នាក់ទី ${className} ទេ!`,
          });
          return;
        }
      }
      const hadExisting = Boolean(
        db.studentQrAttendanceConfigs?.[normalizeClassKeyServer(className)]
      );
      const config = ensureStudentQrConfig(db, className);
      if (!hadExisting) saveDb(db);
      res.json({ success: true, config });
      return;
    }
    if (headerActor) {
      const access = canAccessStudentAttendanceClass(db, headerActor, '');
      if (access.session && !access.session.isAdmin) {
        const scopedConfigs: Record<string, import('./src/types').StudentQrAttendanceConfig> = {};
        Object.entries(db.studentQrAttendanceConfigs || {}).forEach(([k, v]) => {
          if (access.allowedClasses.has(normalizeClassKeyServer(k))) {
            scopedConfigs[k] = v;
          }
        });
        res.json({ success: true, configs: scopedConfigs });
        return;
      }
    }
    res.json({ success: true, configs: db.studentQrAttendanceConfigs || {} });
  });

  app.post('/api/homeroom/qr-attendance/config', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const className = String(body.className || '').trim();
    const actorName =
      decodeHeaderActor(req.headers['x-actor-name']) || String(body.updatedBy || '').trim();
    if (!actorName) {
      res.status(401).json({ success: false, message: 'សូមចូលប្រើគណនីជាមុនសិន!' });
      return;
    }
    if (!className) {
      res.status(400).json({ success: false, message: 'សូមជ្រើសរើសថ្នាក់ជាមុនសិន!' });
      return;
    }
    const access = canAccessStudentAttendanceClass(db, actorName, className);
    if (!access.allowed) {
      res.status(403).json({
        success: false,
        message: `អ្នកមិនមានសិទ្ធិកំណត់ QR វត្តមានសម្រាប់ថ្នាក់ទី ${className} ទេ!`,
      });
      return;
    }

    const current = ensureStudentQrConfig(db, className);
    const key = normalizeClassKeyServer(className);

    let nextPin = current.classPin || generateRandomPin4();
    if (body.regeneratePin === true) {
      nextPin = generateRandomPin4();
    } else if (typeof body.classPin === 'string' && body.classPin.trim()) {
      const cleanedPin = body.classPin.trim().replace(/\s+/g, '').slice(0, 8);
      if (cleanedPin.length < 4) {
        res.status(400).json({ success: false, message: 'លេខកូដ PIN ត្រូវមានយ៉ាងតិច ៤ ខ្ទង់!' });
        return;
      }
      nextPin = cleanedPin;
    }

    const defaultSession =
      body.defaultSession === 'ពេលព្រឹក' ||
      body.defaultSession === 'ពេលរសៀល' ||
      body.defaultSession === 'ពេញមួយថ្ងៃ'
        ? body.defaultSession
        : current.defaultSession;

    const updated: import('./src/types').StudentQrAttendanceConfig = {
      className,
      enabled: body.enabled !== undefined ? Boolean(body.enabled) : current.enabled,
      allowSelfCheckin:
        body.allowSelfCheckin !== undefined
          ? Boolean(body.allowSelfCheckin)
          : current.allowSelfCheckin,
      requireClassPin:
        body.requireClassPin !== undefined ? Boolean(body.requireClassPin) : current.requireClassPin,
      classPin: nextPin,
      morningStart: sanitizeTimeHHMM(body.morningStart, current.morningStart),
      morningLateAfter: sanitizeTimeHHMM(body.morningLateAfter, current.morningLateAfter),
      morningEnd: sanitizeTimeHHMM(body.morningEnd, current.morningEnd),
      afternoonStart: sanitizeTimeHHMM(body.afternoonStart, current.afternoonStart),
      afternoonLateAfter: sanitizeTimeHHMM(body.afternoonLateAfter, current.afternoonLateAfter),
      afternoonEnd: sanitizeTimeHHMM(body.afternoonEnd, current.afternoonEnd),
      defaultSession,
      updatedAt: getNowDateTime(),
      updatedBy: String(actorName || body.updatedBy || 'គ្រូបង្រៀន').slice(0, 100),
    };

    db.studentQrAttendanceConfigs![key] = updated;
    saveDb(db);
    res.json({
      success: true,
      config: updated,
      message: `បានរក្សាទុកការកំណត់ចុះវត្តមានតាម QR សម្រាប់ថ្នាក់ទី ${className} ជោគជ័យ!`,
    });
  });

  app.post('/api/homeroom/qr-attendance/scan', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const academicYear = String(body.academicYear || getCurrentAcademicYear()).trim();
    const date = String(body.date || getTodayYMD()).trim().slice(0, 10);
    const expectedClass = String(body.className || '').trim();
    const rawQr = String(body.qrText || body.studentCode || '').trim();
    const updatedBy = String(body.updatedBy || 'គ្រូបង្រៀន').slice(0, 100);
    const actorName = decodeHeaderActor(req.headers['x-actor-name']) || updatedBy.trim();

    if (!actorName) {
      res.status(401).json({ success: false, message: 'សូមចូលប្រើគណនីជាមុនសិន!' });
      return;
    }

    if (expectedClass && expectedClass !== 'ALL') {
      const expectedAccess = canAccessStudentAttendanceClass(db, actorName, expectedClass);
      if (!expectedAccess.allowed) {
        res.status(403).json({
          success: false,
          message: `អ្នកមិនមានសិទ្ធិស្កែនវត្តមានសម្រាប់ថ្នាក់ទី ${expectedClass} ទេ!`,
        });
        return;
      }
    }

    if (!rawQr) {
      res.status(400).json({ success: false, message: 'មិនមានទិន្នន័យកូដ QR សិស្សទេ!' });
      return;
    }

    // Parse full ?student=CODE URL or raw studentId / id
    let extractedCode = rawQr;
    try {
      if (rawQr.includes('student=')) {
        const match = rawQr.match(/[?&]student=([^&#]+)/i);
        if (match?.[1]) extractedCode = decodeURIComponent(match[1]).trim();
      }
    } catch {
      extractedCode = rawQr;
    }

    const codeLower = extractedCode.toLowerCase();
    const student =
      db.studentsInfor.find((s) => String(s.id || '').trim().toLowerCase() === codeLower) ||
      db.studentsInfor.find((s) => String(s.studentId || '').trim().toLowerCase() === codeLower) ||
      db.studentsInfor.find(
        (s) => normalizeName(s.studentName || '') === normalizeName(extractedCode)
      );

    if (!student) {
      res.status(404).json({
        success: false,
        message: `រកមិនឃើញសិស្សសម្រាប់កូដ «${extractedCode}» ក្នុងប្រព័ន្ធទេ!`,
      });
      return;
    }

    const studentAccess = canAccessStudentAttendanceClass(db, actorName, student.className);
    if (!studentAccess.allowed) {
      res.status(403).json({
        success: false,
        message: `អ្នកមិនមានសិទ្ធិស្កែនវត្តមានសិស្សថ្នាក់ទី ${student.className} ទេ!`,
      });
      return;
    }

    if (
      expectedClass &&
      expectedClass !== 'ALL' &&
      normalizeClassKeyServer(student.className) !== normalizeClassKeyServer(expectedClass)
    ) {
      res.status(400).json({
        success: false,
        message: `សិស្ស ${student.studentName} នៅថ្នាក់ទី ${student.className} (មិនមែនថ្នាក់ទី ${expectedClass} ទេ)!`,
      });
      return;
    }

    const normCls = normalizeClassKeyServer(student.className);
    const cfg = ensureStudentQrConfig(db, student.className);
    if (!cfg.enabled) {
      res.status(403).json({
        success: false,
        message: `ការចុះវត្តមានតាម QR សម្រាប់ថ្នាក់ទី ${student.className} ត្រូវបានបិទ! សូមបើកក្នុងការកំណត់ជាមុនសិន។`,
      });
      return;
    }

    const nowHHMM = getNowHHMMSS().slice(0, 5);
    const sessionChoice: 'ពេញមួយថ្ងៃ' | 'ពេលព្រឹក' | 'ពេលរសៀល' =
      body.session === 'ពេលព្រឹក' || body.session === 'ពេលរសៀល' || body.session === 'ពេញមួយថ្ងៃ'
        ? body.session
        : cfg.defaultSession || 'ពេញមួយថ្ងៃ';

    let finalStatus: 'PRESENT' | 'LATE' = 'PRESENT';
    if (body.forceStatus === 'PRESENT' || body.forceStatus === 'LATE') {
      finalStatus = body.forceStatus;
    } else {
      const lateCutoff =
        sessionChoice === 'ពេលរសៀល'
          ? cfg.afternoonLateAfter || '13:15'
          : cfg.morningLateAfter || '07:15';
      finalStatus = nowHHMM > lateCutoff ? 'LATE' : 'PRESENT';
    }

    if (!Array.isArray(db.studentDailyAttendance)) db.studentDailyAttendance = [];
    const stuIdStr = String(student.studentId || student.id || '').trim();
    const normStuName = normalizeName(student.studentName || '');
    const nowDt = getNowDateTime();

    const record: import('./src/types').StudentDailyAttendanceRecord = {
      id: `${academicYear}__${date}__${normCls}__${stuIdStr || student.studentName}`,
      academicYear,
      date,
      className: student.className,
      studentId: stuIdStr,
      studentName: student.studentName,
      status: finalStatus,
      session: sessionChoice,
      note: `ស្កែន QR (${nowHHMM})`,
      updatedAt: nowDt,
      updatedBy: actorName || updatedBy,
    };

    const existingIdx = db.studentDailyAttendance.findIndex(
      (r) =>
        String(r.academicYear || '').trim() === academicYear &&
        r.date === date &&
        normalizeClassKeyServer(r.className) === normCls &&
        ((stuIdStr && (r.studentId === stuIdStr || r.studentId === student.id)) ||
          normalizeName(r.studentName) === normStuName)
    );

    if (existingIdx !== -1) {
      db.studentDailyAttendance[existingIdx] = record;
    } else {
      db.studentDailyAttendance.push(record);
    }

    // Re-sync monthly absence count for this student's month
    const ymMatch = date.match(/^(\d{4})-(\d{2})-\d{2}$/);
    if (ymMatch) {
      const monthCode = ymMatch[2];
      let absentCount = 0;
      for (const rec of db.studentDailyAttendance) {
        if (
          String(rec.academicYear || '').trim() === academicYear &&
          normalizeClassKeyServer(rec.className) === normCls &&
          rec.date.slice(5, 7) === monthCode &&
          normalizeName(rec.studentName) === normStuName &&
          (rec.status === 'EXCUSED' || rec.status === 'UNEXCUSED')
        ) {
          absentCount += 1;
        }
      }
      const mIdx = db.studentMonthly.findIndex(
        (m) =>
          String(m.academicYear || '').trim() === academicYear &&
          String(m.month || '').trim() === monthCode &&
          normalizeClassKeyServer(m.className) === normCls &&
          normalizeName(m.studentName || '') === normStuName
      );
      if (mIdx !== -1) {
        db.studentMonthly[mIdx].absent = absentCount;
      }
    }

    saveDb(db);
    const records = db.studentDailyAttendance.filter((r) => {
      if (String(r.academicYear || '').trim() !== academicYear) return false;
      if (studentAccess.session && !studentAccess.session.isAdmin) {
        return studentAccess.allowedClasses.has(normalizeClassKeyServer(r.className));
      }
      return true;
    });
    res.json({
      success: true,
      student: {
        id: student.id,
        studentId: student.studentId,
        studentName: student.studentName,
        className: student.className,
        gender: student.gender,
      },
      record,
      records,
      message:
        finalStatus === 'LATE'
          ? `✓ ${student.studentName} (ថ្នាក់ ${student.className}) — មកយឺត (${nowHHMM})`
          : `✓ ${student.studentName} (ថ្នាក់ ${student.className}) — មករៀន (${nowHHMM})`,
    });
  });

  // ---------------- HOMEROOM CLASSROOM INVENTORY (បញ្ជីសារពើភណ្ឌ / តារាងសម្ភារៈ និងសង្ហារិម) ----------------
  const normalizeHomeroomClassKey = (cls: string) =>
    String(cls || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .trim()
      .toUpperCase();

  const hasHomeroomInventoryAccess = (
    db: ReturnType<typeof loadDb>,
    className: string,
    userName: string,
    isAdmin: boolean,
    isLeader: boolean
  ) => {
    if (isAdmin || isLeader) return true;
    const emp = db.employees.find((e) => normalizeName(e.nameKh) === normalizeName(userName));
    if (!emp) return false;
    if (/នាយក|នាយិកា/.test(String(emp.duty || ''))) return true;
    const assigned = parseClassList(emp.homeroomClass || '');
    return assigned.some((c) => normalizeHomeroomClassKey(c) === normalizeHomeroomClassKey(className));
  };

  app.get('/api/homeroom/inventory', (req, res) => {
    const db = loadDb();
    const className = String(req.query.className || '').trim();
    const key = normalizeHomeroomClassKey(className);
    const invMap = db.homeroomInventories || {};

    const principalEmp = db.employees.find(
      (e) => /នាយកវិទ្យាល័យ|នាយកសាលា|នាយិកា|^នាយក$/.test(String(e.duty || '').trim())
    ) || db.employees.find((e) => /នាយក|នាយិកា/.test(String(e.duty || '')) && !/រង/.test(String(e.duty || '')));

    const teacherForClass = key
      ? db.employees.find((e) =>
          parseClassList(e.homeroomClass || '').some((c) => normalizeHomeroomClassKey(c) === key)
        )
      : undefined;

    const summaries = Object.entries(invMap).map(([clsKey, sheet]) => {
      const filledRows = (sheet?.rows || []).filter((r) => String(r.description || '').trim());
      const totalQty = filledRows.reduce((s, r) => s + (Number(r.quantity) || 0), 0);
      const totalValue = filledRows.reduce((s, r) => s + (Number(r.valueRiels) || 0), 0);
      return {
        className: sheet?.className || clsKey,
        itemCount: filledRows.length,
        totalQty,
        totalValue,
        updatedAt: sheet?.updatedAt || '',
        updatedBy: sheet?.updatedBy || '',
      };
    });

    res.json({
      success: true,
      sheet: key ? invMap[key] || null : null,
      summaries,
      defaultPrincipalName: principalEmp?.nameKh || '',
      defaultTeacherName: teacherForClass?.nameKh || '',
    });
  });

  app.post('/api/homeroom/inventory/save', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const className = String(body.className || body.sheet?.className || '').trim();
    const key = normalizeHomeroomClassKey(className);
    if (!key) {
      res.status(400).json({ success: false, message: 'សូមជ្រើសរើសថ្នាក់ទីជាមុនសិន!' });
      return;
    }

    const userName = String(body.userName || '').trim();
    const isAdmin = Boolean(body.isAdmin);
    const isLeader = Boolean(body.isLeader);
    if (!hasHomeroomInventoryAccess(db, className, userName, isAdmin, isLeader)) {
      res.status(403).json({ success: false, message: `អ្នកមិនមានសិទ្ធិកែប្រែបញ្ជីសារពើភណ្ឌថ្នាក់ ${className} ទេ!` });
      return;
    }

    const raw = (body.sheet || {}) as Partial<import('./src/types').HomeroomInventorySheet>;
    const allowedCategories = new Set(['', 'សការិ', 'សភការិ', 'សភពវ', 'សភបទ']);
    const allowedConditions = new Set(['', 'ល្អ', 'មធ្យម', 'អន់', 'ខូច']);

    const rawRows = Array.isArray(raw.rows) ? raw.rows.slice(0, 500) : [];
    const sanitizedRows: import('./src/types').HomeroomInventoryRow[] = rawRows.map((r: any, idx: number) => {
      const cat = String(r?.category || '').trim();
      const cond = String(r?.condition || '').trim();
      return {
        id: String(r?.id || `HINV-${Date.now()}-${idx}`).slice(0, 80),
        category: (allowedCategories.has(cat) ? cat : '') as import('./src/types').HomeroomInventoryCategory,
        description: String(r?.description || '').slice(0, 300),
        useDate: String(r?.useDate || '').slice(0, 60),
        manufacturer: String(r?.manufacturer || '').slice(0, 140),
        modelName: String(r?.modelName || '').slice(0, 140),
        serialNumber: String(r?.serialNumber || '').slice(0, 140),
        quantity: String(r?.quantity ?? '').slice(0, 30),
        valueRiels: String(r?.valueRiels ?? '').slice(0, 40),
        condition: (allowedConditions.has(cond) ? cond : '') as import('./src/types').HomeroomInventoryCondition,
        source: String(r?.source || '').slice(0, 140),
        assignedUser: String(r?.assignedUser || '').slice(0, 140),
        assetTag: String(r?.assetTag || '').slice(0, 100),
      };
    });

    const nowDt = getNowDateTime();
    const nextSheet: import('./src/types').HomeroomInventorySheet = {
      className,
      sheetNo1: String(raw.sheetNo1 || '').slice(0, 40),
      sheetNo2: String(raw.sheetNo2 || '').slice(0, 40),
      orgType: String(raw.orgType || 'រប').slice(0, 40),
      principalName: String(raw.principalName || '').slice(0, 120),
      signDay: String(raw.signDay || '').slice(0, 20),
      signMonth: String(raw.signMonth || '').slice(0, 40),
      signYear: String(raw.signYear || '').slice(0, 30),
      preparerName: String(raw.preparerName || userName || '').slice(0, 120),
      rows: sanitizedRows,
      updatedAt: nowDt,
      updatedBy: userName || 'គ្រូបន្ទុកថ្នាក់',
    };

    if (!db.homeroomInventories || typeof db.homeroomInventories !== 'object' || Array.isArray(db.homeroomInventories)) {
      db.homeroomInventories = {};
    }
    db.homeroomInventories[key] = nextSheet;
    saveDb(db);

    res.json({
      success: true,
      sheet: nextSheet,
      message: `បានរក្សាទុកបញ្ជីសារពើភណ្ឌថ្នាក់ទី ${className} ជោគជ័យ!`,
    });
  });

  app.get('/api/homeroom/textbooks', (req, res) => {
    const db = loadDb();
    const className = String(req.query.className || '').trim();
    const key = normalizeHomeroomClassKey(className);
    const bookMap = db.homeroomTextbooks || {};

    const principalEmp =
      db.employees.find((e) =>
        /នាយកវិទ្យាល័យ|នាយកសាលា|នាយិកា|^នាយក$/.test(String(e.duty || '').trim())
      ) ||
      db.employees.find(
        (e) => /នាយក|នាយិកា/.test(String(e.duty || '')) && !/រង/.test(String(e.duty || ''))
      );

    const librarianEmp = db.employees.find((e) =>
      /បណ្ណារក្ស|បណ្ណាល័យ/.test(String(e.duty || ''))
    );

    const teacherForClass = key
      ? db.employees.find((e) =>
          parseClassList(e.homeroomClass || '').some((c) => normalizeHomeroomClassKey(c) === key)
        )
      : undefined;

    const summaries = Object.entries(bookMap).map(([clsKey, sheet]) => {
      const filledRows = (sheet?.rows || []).filter(
        (r) => String(r.studentName || '').trim() || Number(r.borrowedQty) > 0
      );
      const totalBorrowed = filledRows.reduce((s, r) => s + (Number(r.borrowedQty) || 0), 0);
      const totalReturned = filledRows.reduce((s, r) => s + (Number(r.returnedQty) || 0), 0);
      return {
        className: sheet?.className || clsKey,
        studentCount: filledRows.length,
        totalBorrowed,
        totalReturned,
        updatedAt: sheet?.updatedAt || '',
        updatedBy: sheet?.updatedBy || '',
      };
    });

    const libraryClassLoans = (db.library?.classLoans || []).filter(
      (loan) =>
        loan.loanKind === 'HOMEROOM_TEXTBOOK' &&
        (!key || normalizeHomeroomClassKey(loan.className || '') === key)
    );

    res.json({
      success: true,
      sheet: key ? bookMap[key] || null : null,
      summaries,
      libraryClassLoans,
      defaultPrincipalName: principalEmp?.nameKh || '',
      defaultLibrarianName: librarianEmp?.nameKh || '',
      defaultTeacherName: teacherForClass?.nameKh || '',
    });
  });

  app.post('/api/homeroom/textbooks/save', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const className = String(body.className || body.sheet?.className || '').trim();
    const key = normalizeHomeroomClassKey(className);
    if (!key) {
      res.status(400).json({ success: false, message: 'សូមជ្រើសរើសថ្នាក់ទីជាមុនសិន!' });
      return;
    }

    const userName = String(body.userName || '').trim();
    const isAdmin = Boolean(body.isAdmin);
    const isLeader = Boolean(body.isLeader);
    if (!hasHomeroomInventoryAccess(db, className, userName, isAdmin, isLeader)) {
      res.status(403).json({
        success: false,
        message: `អ្នកមិនមានសិទ្ធិកែប្រែបញ្ជីខ្ចី-សងសៀវភៅសិក្សាគោលថ្នាក់ ${className} ទេ!`,
      });
      return;
    }

    const raw = (body.sheet || {}) as Partial<import('./src/types').HomeroomTextbookSheet>;
    const allowedConditions = new Set(['', 'ល្អ', 'មធ្យម', 'រហែក/ចាស់', 'បាត់']);
    const allowedStatuses = new Set([
      'កំពុងខ្ចី',
      'បានសងគ្រប់',
      'សងមិនទាន់គ្រប់',
      'ខូចខាត/បាត់',
    ]);

    const subjectColumns = Array.isArray(raw.subjectColumns)
      ? raw.subjectColumns
          .map((s) => String(s || '').trim().slice(0, 60))
          .filter(Boolean)
          .slice(0, 24)
      : [];

    const rawRows = Array.isArray(raw.rows) ? raw.rows.slice(0, 400) : [];
    const sanitizedRows: import('./src/types').HomeroomTextbookRow[] = rawRows.map(
      (r: any, idx: number) => {
        const condBorrow = String(r?.conditionBorrow || '').trim();
        const condReturn = String(r?.conditionReturn || '').trim();
        const statusRaw = String(r?.status || '').trim();
        const rawCounts = r?.subjectCounts && typeof r.subjectCounts === 'object' ? r.subjectCounts : {};
        const subjectCounts: Record<string, number> = {};
        for (const [subName, val] of Object.entries(rawCounts)) {
          const cleanSub = String(subName || '').trim().slice(0, 60);
          const n = Math.max(0, Math.min(99, Math.floor(Number(val) || 0)));
          if (cleanSub && n > 0) {
            subjectCounts[cleanSub] = n;
          }
        }
        return {
          id: String(r?.id || `HTB-${Date.now()}-${idx}`).slice(0, 80),
          studentId: String(r?.studentId || '').slice(0, 40),
          studentName: String(r?.studentName || '').slice(0, 120),
          gender: String(r?.gender || '').slice(0, 20),
          borrowDate: String(r?.borrowDate || '').slice(0, 40),
          subjectCounts,
          bookCodes: String(r?.bookCodes || '').slice(0, 160),
          borrowedQty: String(r?.borrowedQty ?? '').slice(0, 20),
          conditionBorrow: (allowedConditions.has(condBorrow)
            ? condBorrow
            : 'ល្អ') as import('./src/types').HomeroomTextbookCondition,
          returnDate: String(r?.returnDate || '').slice(0, 40),
          returnedQty: String(r?.returnedQty ?? '').slice(0, 20),
          conditionReturn: (allowedConditions.has(condReturn)
            ? condReturn
            : '') as import('./src/types').HomeroomTextbookCondition,
          status: (allowedStatuses.has(statusRaw)
            ? statusRaw
            : 'កំពុងខ្ចី') as import('./src/types').HomeroomTextbookStatus,
          borrowerSign: String(r?.borrowerSign || '').slice(0, 80),
          note: String(r?.note || '').slice(0, 200),
        };
      }
    );

    const nowDt = getNowDateTime();
    const nextSheet: import('./src/types').HomeroomTextbookSheet = {
      className,
      docNumber: String(raw.docNumber || '').slice(0, 60),
      subjectColumns,
      defaultBorrowDate: String(raw.defaultBorrowDate || '').slice(0, 40),
      defaultReturnDueDate: String(raw.defaultReturnDueDate || '').slice(0, 40),
      principalName: String(raw.principalName || '').slice(0, 120),
      librarianName: String(raw.librarianName || '').slice(0, 120),
      teacherName: String(raw.teacherName || userName || '').slice(0, 120),
      signDay: String(raw.signDay || '').slice(0, 20),
      signMonth: String(raw.signMonth || '').slice(0, 40),
      signYear: String(raw.signYear || '').slice(0, 30),
      rows: sanitizedRows,
      updatedAt: nowDt,
      updatedBy: userName || 'គ្រូបន្ទុកថ្នាក់',
    };

    if (
      !db.homeroomTextbooks ||
      typeof db.homeroomTextbooks !== 'object' ||
      Array.isArray(db.homeroomTextbooks)
    ) {
      db.homeroomTextbooks = {};
    }
    db.homeroomTextbooks[key] = nextSheet;
    saveDb(db);

    res.json({
      success: true,
      sheet: nextSheet,
      message: `បានរក្សាទុកបញ្ជីខ្ចី-សងសៀវភៅសិក្សាគោលថ្នាក់ទី ${className} ជោគជ័យ!`,
    });
  });

  // ---------------- LESSON TEACHING PROGRESS BY SUBJECT (ស្រង់ភាគរយមេរៀនដែលបង្រៀនបានតាមមុខវិជ្ជា) ----------------
  const extractScheduleSubjectClassesServer = (db: ReturnType<typeof loadDb>, actorFilterName?: string) => {
    const canonicalByClassKey = new Map<string, string>();
    for (const stu of db.studentsInfor || []) {
      const clsRaw = String(stu.className || '').trim();
      const clsKey = normalizeHomeroomClassCode(clsRaw);
      if (clsKey && !canonicalByClassKey.has(clsKey)) {
        canonicalByClassKey.set(clsKey, clsRaw);
      }
    }

    const skipTokens = new Set(['រដ្ឋបាល', 'ប្រចាំការ', 'សម្អាត', 'គ្មាន', 'មិនមាន', '-', '']);
    const subjectMap = new Map<
      string,
      {
        subject: string;
        classesMap: Map<string, string>;
        teachersSet: Set<string>;
        periodsCount: number;
      }
    >();

    const actorNorm = actorFilterName ? normalizeName(actorFilterName) : '';

    for (const entry of db.timetable || []) {
      if (actorNorm && normalizeName(entry.employee || '') !== actorNorm) continue;
      const subj = cleanKhmerText(String(entry.subject || '').trim());
      if (!subj || skipTokens.has(subj)) continue;

      let bucket = subjectMap.get(subj);
      if (!bucket) {
        bucket = {
          subject: subj,
          classesMap: new Map<string, string>(),
          teachersSet: new Set<string>(),
          periodsCount: 0,
        };
        subjectMap.set(subj, bucket);
      }
      bucket.periodsCount++;
      const empName = cleanKhmerText(String(entry.employee || '').trim());
      if (empName) bucket.teachersSet.add(empName);

      for (const tok of parseClassList(entry.gradeClass || '')) {
        const cleanedCls = tok.replace(/^ថ្នាក់ទី\s*/i, '').trim();
        if (!cleanedCls || skipTokens.has(cleanedCls)) continue;
        const cKey = normalizeHomeroomClassCode(cleanedCls);
        if (!cKey) continue;
        if (!bucket.classesMap.has(cKey)) {
          bucket.classesMap.set(cKey, canonicalByClassKey.get(cKey) || cleanedCls);
        }
      }
    }

    return Array.from(subjectMap.values())
      .map((item) => ({
        subject: item.subject,
        classes: Array.from(item.classesMap.values()).sort((a, b) =>
          a.localeCompare(b, undefined, { numeric: true })
        ),
        teachers: Array.from(item.teachersSet).sort((a, b) => a.localeCompare(b, 'km')),
        periodsCount: item.periodsCount,
      }))
      .sort((a, b) => a.subject.localeCompare(b.subject, 'km'));
  };

  const scopeLessonProgressRecordsForTeacher = (
    records: import('./src/types').SubjectLessonProgressRecord[],
    myScheduleSubjects: Array<{ subject: string; classes: string[]; teachers: string[]; periodsCount: number }>,
    teacherDisplayName: string
  ): import('./src/types').SubjectLessonProgressRecord[] => {
    const allowedBySubj = new Map<string, Set<string>>();
    const canonicalClassesBySubj = new Map<string, string[]>();
    for (const s of myScheduleSubjects) {
      allowedBySubj.set(
        s.subject,
        new Set(s.classes.map((c) => normalizeHomeroomClassCode(c)).filter(Boolean))
      );
      canonicalClassesBySubj.set(s.subject, s.classes);
    }

    return records
      .filter((r) => allowedBySubj.has(r.subject))
      .map((r) => {
        const allowedKeys = allowedBySubj.get(r.subject)!;
        const filteredCounts: Record<string, number> = {};
        for (const [k, v] of Object.entries(r.classTaughtCounts || {})) {
          if (allowedKeys.has(normalizeHomeroomClassCode(k))) {
            filteredCounts[k] = v;
          }
        }
        return {
          ...r,
          teacherName: teacherDisplayName || r.teacherName,
          scheduledClasses: canonicalClassesBySubj.get(r.subject) || [],
          classTaughtCounts: filteredCounts,
        };
      });
  };

  app.get('/api/homeroom/lesson-progress', (req, res) => {
    const db = loadDb();
    const academicYear = String(req.query.academicYear || getCurrentAcademicYear()).trim();
    const tokenPayload = verifyAuthSessionToken(resolveSessionTokenFromRequest(req));
    const actorName =
      tokenPayload?.userName ||
      decodeHeaderActor(req.headers['x-actor-name']) ||
      String(req.query.userName || '').trim();

    const actorSession = actorName
      ? buildUserSession(db, actorName, tokenPayload?.isAdmin || false)
      : null;
    const isLeader = Boolean(
      actorSession &&
        (actorSession.isAdmin ||
          actorSession.isApprover ||
          /នាយក|នាយិកា/.test(String(actorSession.duty || '')))
    );

    const allRecords = (db.lessonProgressRecords || []).filter(
      (r) => !academicYear || String(r.academicYear || '').trim() === academicYear
    );
    const myScheduleSubjects = actorName
      ? extractScheduleSubjectClassesServer(db, actorName)
      : [];

    if (isLeader) {
      const scheduleSubjects = extractScheduleSubjectClassesServer(db);
      res.json({
        success: true,
        isLeader: true,
        records: allRecords,
        scheduleSubjects,
        myScheduleSubjects,
      });
      return;
    }

    const scopedRecords = scopeLessonProgressRecordsForTeacher(
      allRecords,
      myScheduleSubjects,
      actorName
    );
    res.json({
      success: true,
      isLeader: false,
      records: scopedRecords,
      scheduleSubjects: myScheduleSubjects,
      myScheduleSubjects,
    });
  });

  app.post('/api/homeroom/lesson-progress/save', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const tokenPayload = verifyAuthSessionToken(resolveSessionTokenFromRequest(req));
    const actorName =
      tokenPayload?.userName ||
      decodeHeaderActor(req.headers['x-actor-name']) ||
      String(body.userName || '').trim();
    if (!actorName) {
      res.status(401).json({ success: false, message: 'សូមចូលប្រព័ន្ធជាមុនសិន!' });
      return;
    }

    const actorSession = buildUserSession(db, actorName, tokenPayload?.isAdmin || Boolean(body.isAdmin));
    const isLeader = Boolean(
      actorSession.isAdmin ||
        actorSession.isApprover ||
        /នាយក|នាយិកា/.test(String(actorSession.duty || ''))
    );

    const actorEmp = db.employees.find(
      (e) => normalizeName(e.nameKh) === normalizeName(actorName)
    );
    if (!actorSession.isAdmin && (!actorEmp || actorEmp.isDenied)) {
      res.status(403).json({ success: false, message: 'គណនីមិនមានសិទ្ធិកែប្រែទិន្នន័យនេះទេ!' });
      return;
    }

    const academicYear = String(body.academicYear || getCurrentAcademicYear()).trim();
    const rawItems = Array.isArray(body.records)
      ? body.records
      : body.record
      ? [body.record]
      : [];
    if (rawItems.length === 0) {
      res.status(400).json({ success: false, message: 'មិនមានទិន្នន័យមេរៀនត្រូវរក្សាទុកទេ!' });
      return;
    }

    if (!Array.isArray(db.lessonProgressRecords)) {
      db.lessonProgressRecords = [];
    }

    const myScheduleSubjects = extractScheduleSubjectClassesServer(db, actorName);
    const myAllowedClassesBySubj = new Map(
      myScheduleSubjects.map((s) => [s.subject, s.classes])
    );
    const scheduleMap = new Map(
      extractScheduleSubjectClassesServer(db).map((s) => [s.subject, s.classes])
    );
    const nowDt = getNowDateTime();
    let savedCount = 0;

    for (const raw of rawItems.slice(0, 60)) {
      if (!raw || typeof raw !== 'object') continue;
      const subject = cleanKhmerText(String(raw.subject || '').trim()).slice(0, 80);
      if (!subject) continue;

      if (!isLeader && !myAllowedClassesBySubj.has(subject)) {
        continue;
      }

      const totalLessons = Math.max(0, Math.min(500, Math.floor(Number(raw.totalLessons) || 0)));
      const allowedTeacherClasses = myAllowedClassesBySubj.get(subject) || [];
      const allowedTeacherKeys = new Set(
        allowedTeacherClasses.map((c) => normalizeHomeroomClassCode(c)).filter(Boolean)
      );

      const rawClasses = !isLeader
        ? allowedTeacherClasses
        : Array.isArray(raw.scheduledClasses)
        ? raw.scheduledClasses
        : scheduleMap.get(subject) || [];
      const seenClsKeys = new Set<string>();
      const scheduledClasses: string[] = [];
      for (const c of rawClasses) {
        const cleanCls = String(c || '').trim().slice(0, 30);
        const cKey = normalizeHomeroomClassCode(cleanCls);
        if (cKey && !seenClsKeys.has(cKey)) {
          seenClsKeys.add(cKey);
          scheduledClasses.push(cleanCls);
        }
      }

      const rawCounts =
        raw.classTaughtCounts && typeof raw.classTaughtCounts === 'object'
          ? (raw.classTaughtCounts as Record<string, unknown>)
          : {};
      const incomingClassCounts: Record<string, number> = {};
      for (const [k, v] of Object.entries(rawCounts)) {
        const cleanKey = String(k || '').trim().slice(0, 30);
        const normKey = normalizeHomeroomClassCode(cleanKey);
        if (!cleanKey || !normKey) continue;
        if (!isLeader && !allowedTeacherKeys.has(normKey)) continue;
        const maxBound = totalLessons > 0 ? totalLessons : 500;
        const numVal = Math.max(0, Math.min(maxBound, Math.floor(Number(v) || 0)));
        incomingClassCounts[cleanKey] = numVal;
      }

      const recId = String(raw.id || '').trim().slice(0, 80);
      const existingIdx = db.lessonProgressRecords.findIndex(
        (item) =>
          String(item.academicYear || '').trim() === academicYear &&
          ((recId && item.id === recId) || item.subject === subject)
      );
      const existing = existingIdx !== -1 ? db.lessonProgressRecords[existingIdx] : undefined;

      // Merge classTaughtCounts safely so a teacher saving their own scheduled classes does not erase another teacher's classes in the same subject
      const mergedCounts: Record<string, number> = !isLeader && existing
        ? { ...(existing.classTaughtCounts || {}) }
        : {};
      for (const [k, val] of Object.entries(incomingClassCounts)) {
        const normK = normalizeHomeroomClassCode(k);
        for (const oldKey of Object.keys(mergedCounts)) {
          if (normalizeHomeroomClassCode(oldKey) === normK && oldKey !== k) {
            delete mergedCounts[oldKey];
          }
        }
        mergedCounts[k] = val;
      }

      const mergedScheduledMap = new Map<string, string>();
      if (!isLeader && existing) {
        for (const c of [...(existing.scheduledClasses || []), ...(scheduleMap.get(subject) || [])]) {
          const ck = normalizeHomeroomClassCode(c);
          if (ck && !mergedScheduledMap.has(ck)) mergedScheduledMap.set(ck, c);
        }
      }
      for (const c of scheduledClasses) {
        const ck = normalizeHomeroomClassCode(c);
        if (ck && !mergedScheduledMap.has(ck)) mergedScheduledMap.set(ck, c);
      }

      const nextRecord: import('./src/types').SubjectLessonProgressRecord = {
        id:
          existing
            ? existing.id
            : recId || `LP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        academicYear,
        subject,
        teacherName: isLeader
          ? cleanKhmerText(String(raw.teacherName || '').trim()).slice(0, 120)
          : existing?.teacherName || actorName,
        scheduledClasses: Array.from(mergedScheduledMap.values()).sort((a, b) =>
          a.localeCompare(b, undefined, { numeric: true })
        ),
        totalLessons,
        classTaughtCounts: mergedCounts,
        note: String(raw.note || '').trim().slice(0, 250),
        updatedAt: nowDt,
        updatedBy: actorName,
      };

      if (existingIdx !== -1) {
        db.lessonProgressRecords[existingIdx] = nextRecord;
      } else {
        db.lessonProgressRecords.push(nextRecord);
      }
      savedCount++;
    }

    saveDb(db);
    const allForYear = db.lessonProgressRecords.filter(
      (r) => String(r.academicYear || '').trim() === academicYear
    );
    const responseRecords = isLeader
      ? allForYear
      : scopeLessonProgressRecordsForTeacher(allForYear, myScheduleSubjects, actorName);

    res.json({
      success: true,
      isLeader,
      records: responseRecords,
      savedCount,
      message: `បានរក្សាទុកភាគរយមេរៀនតាមមុខវិជ្ជា (${savedCount} មុខវិជ្ជា) ជោគជ័យ!`,
    });
  });

  app.delete('/api/homeroom/lesson-progress/:id', (req, res) => {
    const db = loadDb();
    const tokenPayload = verifyAuthSessionToken(resolveSessionTokenFromRequest(req));
    const actorName =
      tokenPayload?.userName ||
      decodeHeaderActor(req.headers['x-actor-name']) ||
      String(req.query.userName || '').trim();
    if (!actorName) {
      res.status(401).json({ success: false, message: 'សូមចូលប្រព័ន្ធជាមុនសិន!' });
      return;
    }
    const targetId = String(req.params.id || '').trim();
    if (!Array.isArray(db.lessonProgressRecords)) {
      db.lessonProgressRecords = [];
    }
    const existing = db.lessonProgressRecords.find((r) => r.id === targetId);
    if (!existing) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញទិន្នន័យមុខវិជ្ជានេះទេ!' });
      return;
    }
    const actorSession = buildUserSession(db, actorName, tokenPayload?.isAdmin || false);
    const isLeader =
      actorSession.isAdmin ||
      actorSession.isApprover ||
      /នាយក|នាយិកា/.test(String(actorSession.duty || ''));
    const isOwner =
      normalizeName(existing.updatedBy || '') === normalizeName(actorName) ||
      normalizeName(existing.teacherName || '') === normalizeName(actorName);
    if (!isLeader && !isOwner) {
      res.status(403).json({
        success: false,
        message: 'អ្នកមិនមានសិទ្ធិលុបកំណត់ត្រាមុខវិជ្ជានេះទេ!',
      });
      return;
    }

    db.lessonProgressRecords = db.lessonProgressRecords.filter((r) => r.id !== targetId);
    saveDb(db);
    res.json({
      success: true,
      message: `បានលុបមុខវិជ្ជា «${existing.subject}» ចេញពីតារាងរួចរាល់!`,
    });
  });

  app.post('/api/homeroom/inventory/sync-state-property', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const className = String(body.className || '').trim();
    const key = normalizeHomeroomClassKey(className);
    if (!key) {
      res.status(400).json({ success: false, message: 'សូមជ្រើសរើសថ្នាក់ទី!' });
      return;
    }

    const userName = String(body.userName || '').trim();
    const isAdmin = Boolean(body.isAdmin);
    const isLeader = Boolean(body.isLeader);
    if (!hasHomeroomInventoryAccess(db, className, userName, isAdmin, isLeader)) {
      res.status(403).json({ success: false, message: 'គ្មានសិទ្ធិបញ្ជូនទិន្នន័យសារពើភណ្ឌថ្នាក់នេះទេ!' });
      return;
    }

    const sheet = db.homeroomInventories?.[key];
    const incomingRows: import('./src/types').HomeroomInventoryRow[] = Array.isArray(body.rows)
      ? body.rows
      : sheet?.rows || [];
    const filled = incomingRows.filter((r) => String(r?.description || '').trim());
    if (filled.length === 0) {
      res.status(400).json({ success: false, message: 'មិនទាន់មានទិន្នន័យសម្ភារៈដើម្បីបញ្ជូនទៅសៀវភៅទ្រព្យសម្បត្តិរដ្ឋទេ!' });
      return;
    }

    const nowDt = getNowDateTime();
    const khDigits = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
    const toKh = (n: number | string) => String(n).replace(/\d/g, (d) => khDigits[Number(d)] || d);
    const year = new Date().getFullYear();
    const currentProps = [...(db.stateProperties || [])];
    if (!db.statePropertyBook) {
      db.statePropertyBook = {
        fields: {},
        buildingSheets: [],
        tables: { s2: [], s3: [], s6: [], s7: [], s8: [] },
      };
    }
    if (!db.statePropertyBook.tables) {
      db.statePropertyBook.tables = { s2: [], s3: [], s6: [], s7: [], s8: [] };
    }
    const s8 = [...(db.statePropertyBook.tables.s8 || [])];

    let added = 0;
    let updated = 0;
    const roomLabel = `ថ្នាក់ទី ${className}`;

    const stripTagRange = (rawTag: string) => rawTag.replace(/-\d{2,3}\s*~\s*\d{2,3}$/, '').trim();
    filled.forEach((r, idx) => {
      const desc = String(r.description || '').trim().slice(0, 240);
      const rawTag = String(r.assetTag || '').trim().slice(0, 80);
      const tag =
        stripTagRange(rawTag) ||
        `SRN-${className.replace(/\s+/g, '')}-${year}-${String(idx + 1).padStart(3, '0')}`;
      const qtyNum = Math.max(1, Math.min(500, Math.floor(Number(r.quantity) || 1)));
      const padLen = qtyNum >= 100 ? 3 : 2;
      const tagRange = qtyNum > 1 ? `${tag}-01 ~ ${String(qtyNum).padStart(padLen, '0')}` : tag;
      const valNum = Math.max(0, Number(r.valueRiels) || 0);
      const condRaw = String(r.condition || 'ល្អ');
      const cond: import('./src/types').StatePropertyItem['condition'] = condRaw.includes('ខូច')
        ? 'ខូច'
        : condRaw.includes('មធ្យម') || condRaw.includes('អន់')
        ? 'មធ្យម'
        : 'ល្អ';
      const propItem: import('./src/types').StatePropertyItem = {
        id: `PROP-HM-${key}-${tag}`,
        assetTag: tag,
        sheetType: '9',
        sheetExtra: {
          c2: String(r.category || 'សភការិ'),
          c3: desc,
          c4: String(r.useDate || getTodayYMD()),
          c5: String(r.manufacturer || ''),
          c6: String(r.modelName || ''),
          c7: String(r.serialNumber || ''),
          c8: String(qtyNum),
          c9: String(valNum),
          c10: String(r.condition || 'ល្អ'),
          c11: String(r.source || 'ថវិការដ្ឋ'),
          c12: String(r.assignedUser || sheet?.preparerName || roomLabel),
          c13: tag,
        },
        category: String(r.category || 'សភការិ'),
        description: desc,
        useDate: String(r.useDate || getTodayYMD()),
        manufacturer: String(r.manufacturer || ''),
        modelName: String(r.modelName || ''),
        serialNumber: String(r.serialNumber || ''),
        quantity: qtyNum,
        valueRiels: valNum,
        condition: cond,
        source: String(r.source || 'ថវិការដ្ឋ'),
        assignedUser: String(r.assignedUser || sheet?.preparerName || roomLabel),
        roomLocation: roomLabel,
        createdAt: nowDt,
        updatedAt: nowDt,
      };

      const pIdx = currentProps.findIndex(
        (p) => stripTagRange(p.assetTag) === tag || p.id === propItem.id
      );
      if (pIdx >= 0) {
        currentProps[pIdx] = { ...propItem, id: currentProps[pIdx].id, createdAt: currentProps[pIdx].createdAt || nowDt };
        updated++;
      } else {
        currentProps.unshift(propItem);
        added++;
      }

      const s8Obj: Record<string, string> = {
        _propId: propItem.id,
        c1: toKh(s8.length + 1),
        c2: String(r.category || 'សភការិ'),
        c3: desc,
        c4: String(r.useDate || ''),
        c5: String(r.manufacturer || ''),
        c6: String(r.modelName || ''),
        c7: String(r.serialNumber || ''),
        c8: String(qtyNum),
        c9: String(valNum),
        c10: String(r.condition || 'ល្អ'),
        c11: String(r.source || ''),
        c12: String(r.assignedUser || roomLabel),
        c13: tagRange,
      };
      const s8Idx = s8.findIndex(
        (row) =>
          row._propId === propItem.id ||
          stripTagRange(String(row.c13 || '').trim()) === tag
      );
      if (s8Idx >= 0) {
        s8[s8Idx] = { ...s8[s8Idx], ...s8Obj, c1: s8[s8Idx].c1 || toKh(s8Idx + 1) };
      } else {
        s8.push(s8Obj);
      }
    });

    db.stateProperties = currentProps.slice(0, 5000);
    db.statePropertyBook.tables.s8 = s8
      .filter((row) => String(row.c3 || '').trim() || String(row.c13 || '').trim())
      .map((row, idx) => ({ ...row, c1: toKh(idx + 1) }))
      .slice(0, 2000);
    db.statePropertyBook.updatedAt = nowDt;
    db.statePropertyBook.updatedBy = `${userName || 'គ្រូបន្ទុកថ្នាក់'} (${roomLabel})`;

    db.notifications = [
      {
        id: `NOTIF-HMINV-${Date.now()}`,
        createdAt: nowDt,
        targetUser: 'LEADERSHIP',
        title: `📦 បញ្ជូនបញ្ជីសារពើភណ្ឌ ${roomLabel}`,
        message: `${userName || 'គ្រូបន្ទុកថ្នាក់'} បានបញ្ជូនសម្ភារៈ ${filled.length} មុខពី ${roomLabel} ចូលសៀវភៅទ្រព្យសម្បត្តិរដ្ឋ (បន្ថែម ${added}, ធ្វើបច្ចុប្បន្នភាព ${updated})`,
        type: 'INFO' as const,
        senderName: userName || 'គ្រូបន្ទុកថ្នាក់',
        readBy: [] as string[],
      },
      ...(db.notifications || []),
    ].slice(0, 400);

    saveDb(db);
    res.json({
      success: true,
      added,
      updated,
      message: `បានបញ្ជូនសម្ភារៈ ${filled.length} មុខ (${roomLabel}) ចូលសៀវភៅទ្រព្យសម្បត្តិរដ្ឋ (តារាង ៩) ជោគជ័យ!`,
    });
  });

  // ---------------- MOEYS STUDENT COUNCIL (ក្រុមប្រឹក្សាសិស្ស ១៥+៥) ----------------
  app.get('/api/student-council', (_req, res) => {
    const db = loadDb();
    res.json({
      success: true,
      data: db.studentCouncilData || null,
    });
  });

  app.post('/api/student-council/save', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const payload = body.data;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      res.status(400).json({ success: false, message: 'ទិន្នន័យក្រុមប្រឹក្សាសិស្សមិនត្រឹមត្រូវ!' });
      return;
    }
    db.studentCouncilData = {
      ...(payload as Record<string, unknown>),
      updatedAt: getNowDateTime(),
      updatedBy: String(body.updatedBy || 'គ្រូបន្ទុកថ្នាក់').slice(0, 120),
    };
    saveDb(db);
    res.json({
      success: true,
      message: 'បានរក្សាទុកទិន្នន័យក្រុមប្រឹក្សាសិស្ស (១៥+៥) ជោគជ័យ!',
    });
  });

  // ---------------- CHILDREN & YOUTH COUNCIL (ក្រុមប្រឹក្សាកុមារ-យុវជនកម្ពុជា) ----------------
  app.get('/api/youth-council', (_req, res) => {
    const db = loadDb();
    const studentPool = (db.studentsInfor || []).map((s) => ({
      id: s.id,
      studentId: s.studentId,
      studentName: s.studentName,
      gender: s.gender,
      className: s.className,
      phone: s.parentPhone || '',
      photo: s.profile?.photo || '',
    }));
    const staffPool = (db.employees || []).map((e) => ({
      id: e.id,
      nameKh: e.nameKh,
      gender: e.gender,
      duty: e.duty,
      phone: e.phone || '',
      photo: e.photoUrl || '',
    }));

    // Build student participation Leaderboard from existing DB records
    interface LeaderboardAcc {
      key: string;
      studentId: string;
      studentName: string;
      gender: string;
      className: string;
      photo: string;
      branch: 'CHILDREN' | 'YOUTH';
      councilRole: string;
      councilPoints: number;
      planActivities: number;
      classCouncilPoints: number;
      classCouncilCount: number;
      meritPoints: number;
      meritCount: number;
      libraryVisits: number;
      libraryBookTxns: number;
      totalPoints: number;
      activitiesCount: number;
    }

    const stuByNormName = new Map<string, (typeof studentPool)[number]>();
    const stuById = new Map<string, (typeof studentPool)[number]>();
    for (const s of studentPool) {
      const nk = normalizeName(s.studentName);
      if (nk && !stuByNormName.has(nk)) stuByNormName.set(nk, s);
      if (s.id) stuById.set(s.id, s);
      if (s.studentId) stuById.set(s.studentId, s);
    }

    const inferBranch = (cls: string): 'CHILDREN' | 'YOUTH' => {
      const m = String(cls || '').match(/(\d+)/);
      const g = m ? Number(m[1]) : 10;
      return g >= 7 && g <= 9 ? 'CHILDREN' : 'YOUTH';
    };

    const boardMap = new Map<string, LeaderboardAcc>();
    const ensureEntry = (rawName: string, classHint = '', studentIdHint = ''): LeaderboardAcc | null => {
      const cleanName = String(rawName || '').trim();
      if (!cleanName) return null;
      const nk = normalizeName(cleanName);
      if (!nk) return null;
      const matched = (studentIdHint ? stuById.get(studentIdHint) : undefined) || stuByNormName.get(nk);
      const cls = matched?.className || String(classHint || '').trim();
      const existing = boardMap.get(nk);
      if (existing) {
        if (!existing.className && cls) existing.className = cls;
        if (!existing.photo && matched?.photo) existing.photo = matched.photo;
        if (!existing.gender && matched?.gender) existing.gender = matched.gender;
        return existing;
      }
      const created: LeaderboardAcc = {
        key: nk,
        studentId: matched?.studentId || matched?.id || studentIdHint || '',
        studentName: matched?.studentName || cleanName,
        gender: matched?.gender || '',
        className: cls,
        photo: matched?.photo || '',
        branch: inferBranch(cls),
        councilRole: '',
        councilPoints: 0,
        planActivities: 0,
        classCouncilPoints: 0,
        classCouncilCount: 0,
        meritPoints: 0,
        meritCount: 0,
        libraryVisits: 0,
        libraryBookTxns: 0,
        totalPoints: 0,
        activitiesCount: 0,
      };
      boardMap.set(nk, created);
      return created;
    };

    // 1. Youth & Children Council members + active/completed action plans
    const yc = db.youthCouncilData;
    const activeStudentMembers: Array<{ acc: LeaderboardAcc; sectorId: number }> = [];
    for (const m of yc?.members || []) {
      if (m.sourceType === 'STAFF' || m.branch === 'ADVISORY') continue;
      if (m.status && m.status !== 'សកម្ម') continue;
      const acc = ensureEntry(m.fullName, m.className, m.sourceId);
      if (!acc) continue;
      if (m.branch === 'CHILDREN' || m.branch === 'YOUTH') acc.branch = m.branch;
      if (m.photo && !acc.photo) acc.photo = m.photo;
      if (m.gender && !acc.gender) acc.gender = m.gender;
      acc.councilRole = m.role || 'សមាជិក';
      const tierPts =
        m.roleTier === 'PRESIDENT' || /ប្រធាន(?!.*អនុ)/.test(m.role || '')
          ? 15
          : m.roleTier === 'VICE_PRESIDENT' || /អនុប្រធាន/.test(m.role || '')
            ? 12
            : 10;
      acc.councilPoints += tierPts;
      acc.activitiesCount += 1;
      activeStudentMembers.push({ acc, sectorId: Number(m.sectorId || 0) });
    }

    for (const plan of yc?.plans || []) {
      if (plan.status !== 'សម្រេចបាន' && plan.status !== 'កំពុងអនុវត្ត') continue;
      const respNorm = normalizeName(plan.responsible || '');
      const planPts = plan.status === 'សម្រេចបាន' ? 10 : 5;
      const matchedKeys = new Set<string>();
      for (const s of studentPool) {
        const nk = normalizeName(s.studentName);
        if (nk && respNorm.includes(nk)) {
          const acc = ensureEntry(s.studentName, s.className, s.id);
          if (acc) {
            acc.councilPoints += planPts;
            acc.planActivities += 1;
            acc.activitiesCount += 1;
            matchedKeys.add(acc.key);
          }
        }
      }
      if (plan.status === 'សម្រេចបាន' && Number(plan.sectorId || 0) > 0) {
        for (const item of activeStudentMembers) {
          if (item.sectorId === Number(plan.sectorId) && !matchedKeys.has(item.acc.key)) {
            item.acc.councilPoints += 3;
            item.acc.planActivities += 1;
            item.acc.activitiesCount += 1;
          }
        }
      }
    }

    // 2. Class Student Council (១៥+៥): officers, branch members, studentPlans, monitoring teams
    const sc = db.studentCouncilData as
      | {
          classes?: Array<{
            name?: string;
            president?: string;
            vp1?: string;
            vp2?: string;
            branches?: Array<{ leader?: string; deputy?: string; members?: string[] }>;
          }>;
          studentPlans?: Array<{ studentName?: string; className?: string }>;
          data155?: Record<string, Record<string, { team?: string[] }>>;
        }
      | undefined;

    if (sc && typeof sc === 'object') {
      const seenClassRole = new Set<string>();
      for (const cls of sc.classes || []) {
        const clsName = String(cls.name || '').trim();
        const addOfficer = (name: string | undefined, roleLabel: string, pts: number) => {
          const clean = String(name || '').trim();
          if (!clean) return;
          const acc = ensureEntry(clean, clsName);
          if (!acc) return;
          const dedup = `${acc.key}|${clsName}|${roleLabel}`;
          if (seenClassRole.has(dedup)) return;
          seenClassRole.add(dedup);
          if (!acc.councilRole) acc.councilRole = roleLabel;
          acc.classCouncilPoints += pts;
          acc.classCouncilCount += 1;
          acc.activitiesCount += 1;
        };
        addOfficer(cls.president, 'ប្រធានក្រុមប្រឹក្សាថ្នាក់', 10);
        addOfficer(cls.vp1, 'អនុប្រធានទី១ ថ្នាក់', 8);
        addOfficer(cls.vp2, 'អនុប្រធានទី២ ថ្នាក់', 8);
        for (const br of cls.branches || []) {
          addOfficer(br.leader, 'ប្រធានអនុសាខាថ្នាក់', 7);
          addOfficer(br.deputy, 'អនុប្រធានអនុសាខាថ្នាក់', 6);
          for (const mem of br.members || []) {
            addOfficer(mem, 'សមាជិកអនុសាខាថ្នាក់', 4);
          }
        }
      }
      for (const sp of sc.studentPlans || []) {
        const acc = ensureEntry(sp.studentName || '', sp.className || '');
        if (!acc) continue;
        acc.classCouncilPoints += 8;
        acc.classCouncilCount += 1;
        acc.activitiesCount += 1;
      }
      if (sc.data155 && typeof sc.data155 === 'object') {
        const seenTeam = new Set<string>();
        for (const [ckey, tables] of Object.entries(sc.data155)) {
          if (!tables || typeof tables !== 'object') continue;
          for (const [tkey, entry] of Object.entries(tables)) {
            if (!Array.isArray(entry?.team)) continue;
            for (const memberName of entry.team) {
              const clean = String(memberName || '').trim();
              if (!clean) continue;
              const acc = ensureEntry(clean);
              if (!acc) continue;
              const dedup = `${acc.key}|${ckey}|${tkey}`;
              if (seenTeam.has(dedup)) continue;
              seenTeam.add(dedup);
              acc.classCouncilPoints += 3;
              acc.classCouncilCount += 1;
              acc.activitiesCount += 1;
            }
          }
        }
      }
    }

    // 3. Merit records (អំពើល្អ និងការចូលរួមសកម្មភាព)
    for (const rec of db.studentDiscipline || []) {
      if (rec.type !== 'MERIT') continue;
      const acc = ensureEntry(rec.studentName, rec.className, rec.studentId);
      if (!acc) continue;
      const pts = Math.max(1, Math.round(Number(rec.points) || 5));
      acc.meritPoints += pts;
      acc.meritCount += 1;
      acc.activitiesCount += 1;
    }

    // 4. Library reading visits & book transactions
    for (const log of db.library?.readerLogs || []) {
      if (log.visitorType && log.visitorType !== 'STUDENT') continue;
      const acc = ensureEntry(log.studentName, log.className, log.studentId);
      if (!acc) continue;
      acc.libraryVisits += 1;
      acc.activitiesCount += 1;
    }
    for (const txn of db.library?.transactions || []) {
      if (txn.memberCode === 'បុគ្គលិក') continue;
      const acc = ensureEntry(txn.memberName, txn.className || '');
      if (!acc) continue;
      acc.libraryBookTxns += 1;
      acc.activitiesCount += 1;
    }

    const leaderboard = Array.from(boardMap.values())
      .map((item) => {
        const libraryPoints = item.libraryVisits * 3 + item.libraryBookTxns * 2;
        const totalPoints =
          item.councilPoints + item.classCouncilPoints + item.meritPoints + libraryPoints;
        return {
          ...item,
          libraryPoints,
          totalPoints,
        };
      })
      .filter((item) => item.activitiesCount > 0 && item.totalPoints > 0)
      .sort((a, b) => {
        if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
        if (b.activitiesCount !== a.activitiesCount) return b.activitiesCount - a.activitiesCount;
        return a.studentName.localeCompare(b.studentName, 'km');
      })
      .slice(0, 100);

    res.json({
      success: true,
      data: db.youthCouncilData || null,
      studentPool,
      staffPool,
      homeroomCouncil: db.studentCouncilData || null,
      leaderboard,
    });
  });

  app.post('/api/youth-council/save', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const payload = body.data;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      res.status(400).json({ success: false, message: 'ទិន្នន័យក្រុមប្រឹក្សាកុមារ-យុវជនមិនត្រឹមត្រូវ!' });
      return;
    }
    const existing = db.youthCouncilData;
    const raw = payload as import('./src/types').YouthCouncilData;
    const members = Array.isArray(raw.members) ? raw.members : (existing?.members || []);
    const directives = Array.isArray(raw.directives) ? raw.directives : (existing?.directives || []);
    const plans = Array.isArray(raw.plans) ? raw.plans : (existing?.plans || []);
    db.youthCouncilData = {
      academicYear: String(raw.academicYear || existing?.academicYear || '2025-2026').slice(0, 32),
      councilTitle: String(raw.councilTitle ?? existing?.councilTitle ?? '').slice(0, 200),
      members,
      directives,
      plans,
      updatedAt: getNowDateTime(),
      updatedBy: String(body.updatedBy || 'អ្នកគ្រប់គ្រង').slice(0, 120),
    };
    saveDb(db);
    res.json({
      success: true,
      data: db.youthCouncilData,
      message: 'បានរក្សាទុកទិន្នន័យក្រុមប្រឹក្សាកុមារ-យុវជន ជោគជ័យ!',
    });
  });

  // ---------------- SCHOOL ACCOUNTING & FINANCE (MEF / MoEYS SOB & SOF) ----------------
  app.get('/api/finance', (_req, res) => {
    const db = loadDb();
    const students = db.studentsInfor || [];
    const hsStudents = students.filter((s) => {
      const m = String(s.className || '').match(/(\d+)/);
      const g = m ? Number(m[1]) : 0;
      return g >= 10 && g <= 12;
    }).length;
    const lsStudents = students.filter((s) => {
      const m = String(s.className || '').match(/(\d+)/);
      const g = m ? Number(m[1]) : 0;
      return g >= 7 && g <= 9;
    }).length;
    res.json({
      success: true,
      data: db.schoolFinanceData || null,
      studentCounts: {
        highSchool: hsStudents,
        lowerSecondary: lsStudents,
        total: students.length,
      },
    });
  });

  app.post('/api/finance/save', (req, res) => {
    const db = loadDb();
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);
    if (!isFinanceOrLeadershipActor(db, headerActor)) {
      res.status(403).json({
        success: false,
        message: '⛔ មានតែ នាយក នាយករង Admin ឬ គណនេយ្យ ប៉ុណ្ណោះដែលអាចរក្សាទុកទិន្នន័យគណនេយ្យ និងហិរញ្ញវត្ថុបាន!',
      });
      return;
    }
    const body = req.body || {};
    const payload = body.data;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      res.status(400).json({ success: false, message: 'ទិន្នន័យគណនេយ្យ និងហិរញ្ញវត្ថុមិនត្រឹមត្រូវ!' });
      return;
    }
    const existing = db.schoolFinanceData;
    const raw = payload as import('./src/types').SchoolFinanceData;
    db.schoolFinanceData = {
      fiscalYear: String(raw.fiscalYear || existing?.fiscalYear || new Date().getFullYear()).slice(0, 32),
      config: {
        ...(existing?.config || ({} as any)),
        ...(raw.config && typeof raw.config === 'object' ? raw.config : {}),
      },
      cashScheduleRows: Array.isArray(raw.cashScheduleRows)
        ? raw.cashScheduleRows
        : (existing?.cashScheduleRows || []),
      budgetLines: Array.isArray(raw.budgetLines) ? raw.budgetLines : (existing?.budgetLines || []),
      budgetNotices: Array.isArray(raw.budgetNotices)
        ? raw.budgetNotices
        : (existing?.budgetNotices || []),
      bankWithdrawals: Array.isArray(raw.bankWithdrawals)
        ? raw.bankWithdrawals
        : (existing?.bankWithdrawals || []),
      teacherRequests: Array.isArray(raw.teacherRequests)
        ? raw.teacherRequests
        : (existing?.teacherRequests || []),
      cashCounts: Array.isArray(raw.cashCounts) ? raw.cashCounts : (existing?.cashCounts || []),
      procurementItems: Array.isArray(raw.procurementItems)
        ? raw.procurementItems
        : (existing?.procurementItems || []),
      procurementPlans: Array.isArray(raw.procurementPlans)
        ? raw.procurementPlans
        : (existing?.procurementPlans || []),
      materialRequests: Array.isArray(raw.materialRequests)
        ? raw.materialRequests
        : (existing?.materialRequests || []),
      materialDistributions: Array.isArray(raw.materialDistributions)
        ? raw.materialDistributions
        : (existing?.materialDistributions || []),
      ledgerEntries: Array.isArray(raw.ledgerEntries)
        ? raw.ledgerEntries
        : (existing?.ledgerEntries || []),
      quotations: Array.isArray(raw.quotations) ? raw.quotations : (existing?.quotations || []),
      committeeMinutes: Array.isArray(raw.committeeMinutes)
        ? raw.committeeMinutes
        : (existing?.committeeMinutes || []),
      updatedAt: getNowDateTime(),
      updatedBy: String(headerActor || body.updatedBy || 'គណនេយ្យករ/អ្នកគ្រប់គ្រង').slice(0, 120),
    };
    saveDb(db);
    res.json({
      success: true,
      data: db.schoolFinanceData,
      message: 'បានរក្សាទុកទិន្នន័យគណនេយ្យ និងហិរញ្ញវត្ថុជោគជ័យ!',
    });
  });

  app.post('/api/finance/teacher-request', (req, res) => {
    const db = loadDb();
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);
    if (!headerActor) {
      res.status(401).json({ success: false, message: '⛔ សូមចូលគណនីជាមុនសិន!' });
      return;
    }
    const body = req.body || {};
    const requestItem = body.request as import('./src/types').FinanceTeacherRequest | undefined;
    const baseData = body.seedData as import('./src/types').SchoolFinanceData | undefined;
    const isEdit = Boolean(body.isEdit);
    if (!requestItem || !requestItem.requesterName || !requestItem.purpose) {
      res.status(400).json({ success: false, message: 'សូមបំពេញព័ត៌មានស្នើសុំថវិកាឱ្យបានគ្រប់គ្រាន់!' });
      return;
    }
    const canManage = isFinanceOrLeadershipActor(db, headerActor);
    const current: import('./src/types').SchoolFinanceData = db.schoolFinanceData || baseData || ({
      fiscalYear: String(new Date().getFullYear()),
      config: {} as any,
      budgetLines: [],
      budgetNotices: [],
      bankWithdrawals: [],
      teacherRequests: [],
      cashCounts: [],
      procurementItems: [],
      materialRequests: [],
      materialDistributions: [],
      ledgerEntries: [],
      quotations: [],
      committeeMinutes: [],
    });
    const existingItem = (current.teacherRequests || []).find((r) => r.id === requestItem.id);
    if (existingItem && !canManage) {
      if (
        normalizeName(existingItem.requesterName) !== normalizeName(headerActor) ||
        existingItem.status !== 'PENDING'
      ) {
        res.status(403).json({
          success: false,
          message: '⛔ អ្នកអាចកែប្រែបានតែពាក្យស្នើសុំរបស់ខ្លួនឯងដែលកំពុងរង់ចាំអនុម័តប៉ុណ្ណោះ!',
        });
        return;
      }
    }
    const sanitizedItem: import('./src/types').FinanceTeacherRequest = canManage
      ? requestItem
      : {
          ...requestItem,
          requesterName: headerActor,
          status: 'PENDING',
          reviewedBy: undefined,
          reviewedAt: undefined,
          voucherNo: undefined,
        };
    const nextList = existingItem
      ? (current.teacherRequests || []).map((r) => (r.id === sanitizedItem.id ? sanitizedItem : r))
      : [sanitizedItem, ...(current.teacherRequests || [])];
    db.schoolFinanceData = {
      ...current,
      teacherRequests: nextList,
      updatedAt: getNowDateTime(),
      updatedBy: headerActor || sanitizedItem.requesterName,
    };
    if (!isEdit && !existingItem) {
      db.notifications = [
        {
          id: `NOTIF-FIN-TR-${Date.now()}`,
          createdAt: getNowDateTime(),
          targetUser: 'LEADERSHIP',
          title: '💰 មានពាក្យស្នើសុំថវិកាថ្មីពីលោកគ្រូ-អ្នកគ្រូ',
          message: `${sanitizedItem.requesterName} ស្នើសុំថវិកា ${Number(sanitizedItem.totalAmountRiels || 0).toLocaleString()} រៀល — ${sanitizedItem.purpose}`,
          type: 'INFO' as const,
          senderName: sanitizedItem.requesterName,
          readBy: [] as string[],
        },
        ...(db.notifications || []),
      ].slice(0, 400);
    }
    saveDb(db);
    res.json({
      success: true,
      data: db.schoolFinanceData,
      message: isEdit || existingItem ? 'បានកែប្រែពាក្យស្នើសុំថវិកាជោគជ័យ!' : 'បានដាក់ពាក្យស្នើសុំថវិកាជោគជ័យ!',
    });
  });

  app.post('/api/finance/material-request', (req, res) => {
    const db = loadDb();
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);
    if (!headerActor) {
      res.status(401).json({ success: false, message: '⛔ សូមចូលគណនីជាមុនសិន!' });
      return;
    }
    const body = req.body || {};
    const requestItem = body.request as import('./src/types').FinanceMaterialRequest | undefined;
    const baseData = body.seedData as import('./src/types').SchoolFinanceData | undefined;
    const isEdit = Boolean(body.isEdit);
    if (!requestItem || !requestItem.requesterName || !requestItem.purpose) {
      res.status(400).json({ success: false, message: 'សូមបំពេញព័ត៌មានស្នើសុំសម្ភារៈឱ្យបានគ្រប់គ្រាន់!' });
      return;
    }
    const canManage = isFinanceOrLeadershipActor(db, headerActor);
    const current: import('./src/types').SchoolFinanceData = db.schoolFinanceData || baseData || ({
      fiscalYear: String(new Date().getFullYear()),
      config: {} as any,
      budgetLines: [],
      budgetNotices: [],
      bankWithdrawals: [],
      teacherRequests: [],
      cashCounts: [],
      procurementItems: [],
      materialRequests: [],
      materialDistributions: [],
      ledgerEntries: [],
      quotations: [],
      committeeMinutes: [],
    });
    const existingItem = (current.materialRequests || []).find((r) => r.id === requestItem.id);
    if (existingItem && !canManage) {
      if (
        normalizeName(existingItem.requesterName) !== normalizeName(headerActor) ||
        existingItem.status !== 'PENDING'
      ) {
        res.status(403).json({
          success: false,
          message: '⛔ អ្នកអាចកែប្រែបានតែពាក្យស្នើសុំរបស់ខ្លួនឯងដែលកំពុងរង់ចាំអនុម័តប៉ុណ្ណោះ!',
        });
        return;
      }
    }
    const sanitizedItem: import('./src/types').FinanceMaterialRequest = canManage
      ? requestItem
      : {
          ...requestItem,
          requesterName: headerActor,
          status: 'PENDING',
          approvedBy: undefined,
        };
    const nextList = existingItem
      ? (current.materialRequests || []).map((r) => (r.id === sanitizedItem.id ? sanitizedItem : r))
      : [sanitizedItem, ...(current.materialRequests || [])];
    db.schoolFinanceData = {
      ...current,
      materialRequests: nextList,
      updatedAt: getNowDateTime(),
      updatedBy: headerActor || sanitizedItem.requesterName,
    };
    if (!isEdit && !existingItem) {
      db.notifications = [
        {
          id: `NOTIF-FIN-MR-${Date.now()}`,
          createdAt: getNowDateTime(),
          targetUser: 'LEADERSHIP',
          title: '📦 មានពាក្យស្នើសុំសម្ភារៈថ្មី (គណនេយ្យសាលា)',
          message: `${sanitizedItem.requesterName} (${sanitizedItem.departmentOrClass}) ស្នើសុំសម្ភារៈ — ${sanitizedItem.purpose}`,
          type: 'INFO' as const,
          senderName: sanitizedItem.requesterName,
          readBy: [] as string[],
        },
        ...(db.notifications || []),
      ].slice(0, 400);
    }
    saveDb(db);
    res.json({
      success: true,
      data: db.schoolFinanceData,
      message: isEdit || existingItem ? 'បានកែប្រែពាក្យស្នើសុំសម្ភារៈជោគជ័យ!' : 'បានដាក់ពាក្យស្នើសុំសម្ភារៈជោគជ័យ!',
    });
  });

  app.get('/api/public/council-member/:code', (req, res) => {
    const db = loadDb();
    const rawCode = decodeURIComponent(String(req.params.code || '')).trim().toLowerCase();
    if (!rawCode) {
      res.status(400).json({ success: false, message: 'លេខកូដសមាជិកមិនត្រឹមត្រូវ!' });
      return;
    }
    const yc = db.youthCouncilData;
    const members = yc?.members || [];
    const member = members.find(
      (m) =>
        String(m.memberCode || '').trim().toLowerCase() === rawCode ||
        String(m.id || '').trim().toLowerCase() === rawCode
    );
    if (!member) {
      res.status(404).json({
        success: false,
        message: 'រកមិនឃើញព័ត៌មានសមាជិកក្រុមប្រឹក្សាកុមារ-យុវជនក្នុងប្រព័ន្ធទេ!',
      });
      return;
    }
    // Find latest directive covering this member's branch
    const latestDirective = (yc?.directives || []).find(
      (d) => d.branchScope === 'ALL' || d.branchScope === member.branch
    ) || (yc?.directives || [])[0] || null;
    // Resolve up-to-date photo from student or employee record if not embedded
    let resolvedPhoto = member.photo || '';
    if (!resolvedPhoto && member.sourceType === 'STUDENT' && member.sourceId) {
      const stu = (db.studentsInfor || []).find((s) => s.id === member.sourceId || s.studentId === member.sourceId);
      if (stu?.profile?.photo) resolvedPhoto = stu.profile.photo;
    } else if (!resolvedPhoto && member.sourceType === 'STAFF' && member.sourceId) {
      const emp = (db.employees || []).find((e) => e.id === member.sourceId || e.nameKh === member.fullName);
      if (emp?.photoUrl) resolvedPhoto = emp.photoUrl;
    }
    res.json({
      success: true,
      orgInfo: db.settings?.orgInfo || null,
      academicYear: yc?.academicYear || member.academicYear || '2025-2026',
      member: {
        id: member.id,
        memberCode: member.memberCode,
        fullName: member.fullName,
        gender: member.gender,
        className: member.className,
        branch: member.branch,
        role: member.role,
        sectorId: member.sectorId,
        photo: resolvedPhoto,
        status: member.status || 'សកម្ម',
        academicYear: member.academicYear || yc?.academicYear || '2025-2026',
      },
      directive: latestDirective
        ? {
            docNumber: latestDirective.docNumber,
            title: latestDirective.title,
            solarDate: latestDirective.solarDate,
            signTitle: latestDirective.signTitle,
            signName: latestDirective.signName,
          }
        : null,
    });
  });

  // ---------------- MEETINGS ----------------
  app.get('/api/meetings', (_req, res) => {
    const db = loadDb();
    res.json({
      success: true,
      meetings: db.meetings,
      minutesMap: db.meetingMinutes,
      standaloneAttendanceDocs: Array.isArray(db.standaloneAttendanceDocs) ? db.standaloneAttendanceDocs : [],
      standaloneMinutesDocs: Array.isArray(db.standaloneMinutesDocs) ? db.standaloneMinutesDocs : [],
    });
  });

  app.post('/api/meetings', (req, res) => {
    const db = loadDb();
    const payload = req.body || {};
    const meetingId = payload.meetingId || `MTG-${Date.now()}`;
    const idx = db.meetings.findIndex((m) => m.meetingId === meetingId);
    const rec = { ...payload, meetingId };
    if (idx !== -1) {
      db.meetings[idx] = { ...db.meetings[idx], ...rec };
    } else {
      db.meetings.unshift(rec);
      db.notifications.unshift({
        id: `NOTIF-${Date.now()}`,
        createdAt: getNowDateTime(),
        targetUser: 'ALL',
        title: `📅 កិច្ចប្រជុំ៖ ${rec.title}`,
        message: `ថ្ងៃទី ${rec.date} (${rec.shift}) • ${rec.locName || 'វិទ្យាល័យ ស្រែណូយ'}`,
        type: 'MEETING',
        refId: meetingId,
        readBy: [],
      });
    }
    saveDb(db);
    res.json({
      success: true,
      message: idx !== -1 ? 'បានកែប្រែព័ត៌មានកិច្ចប្រជុំជោគជ័យ!' : 'បានបង្កើតកិច្ចប្រជុំជោគជ័យ!',
      meeting: idx !== -1 ? db.meetings[idx] : rec,
    });
  });

  app.delete('/api/meetings/:id', (req, res) => {
    const db = loadDb();
    db.meetings = db.meetings.filter((m) => m.meetingId !== req.params.id);
    delete db.meetingMinutes[req.params.id];
    saveDb(db);
    res.json({ success: true, message: 'បានលុបកិច្ចប្រជុំ!' });
  });

  app.post('/api/meetings/:id/minutes', (req, res) => {
    const db = loadDb();
    db.meetingMinutes[req.params.id] = {
      ...req.body,
      meetingId: req.params.id,
      updatedAt: getNowDateTime(),
    };
    saveDb(db);
    res.json({ success: true, message: 'បានរក្សាទុកកំណត់ហេតុប្រជុំជោគជ័យ!' });
  });

  // Standalone Attendance Sheets (no meeting scheduling required)
  app.post('/api/meetings/standalone-attendance', (req, res) => {
    const db = loadDb();
    const payload = req.body || {};
    const id = String(payload.id || '').trim() || `ST-ATT-${Date.now()}`;
    const list = Array.isArray(db.standaloneAttendanceDocs) ? [...db.standaloneAttendanceDocs] : [];
    const now = getNowDateTime();
    const idx = list.findIndex((d) => d.id === id);
    const record = {
      id,
      title: cleanKhmerText(payload.title || 'បញ្ជីវត្តមាន'),
      date: String(payload.date || '').slice(0, 10),
      shift:
        payload.shift === 'វេនរសៀល' || payload.shift === 'ពេញមួយថ្ងៃ' ? payload.shift : 'វេនព្រឹក',
      locName: cleanKhmerText(payload.locName || ''),
      chairPerson: cleanKhmerText(payload.chairPerson || ''),
      recorder: cleanKhmerText(payload.recorder || ''),
      participantsMode:
        payload.participantsMode === 'CUSTOM' || payload.participantsMode === 'BLANK'
          ? payload.participantsMode
          : 'ALL',
      participants: Array.isArray(payload.participants) ? payload.participants : [],
      showName: payload.showName !== false,
      showGender: payload.showGender !== false,
      showDuty: payload.showDuty !== false,
      showPhone: payload.showPhone !== false,
      showTime: Boolean(payload.showTime),
      showSignCol: payload.showSignCol !== false,
      tableOnly: Boolean(payload.tableOnly),
      padTo50: payload.padTo50 !== false,
      createdAt: idx !== -1 ? list[idx].createdAt : now,
      updatedAt: now,
      createdBy: cleanKhmerText(payload.createdBy || (idx !== -1 ? list[idx].createdBy : '')),
    };
    if (idx !== -1) {
      list[idx] = record;
    } else {
      list.unshift(record);
    }
    db.standaloneAttendanceDocs = list;
    saveDb(db);
    res.json({
      success: true,
      message: idx !== -1 ? 'បានកែប្រែតារាងបញ្ជីវត្តមានដោយឡែកជោគជ័យ!' : 'បានរក្សាទុកតារាងបញ្ជីវត្តមានដោយឡែកជោគជ័យ!',
      doc: record,
    });
  });

  app.delete('/api/meetings/standalone-attendance/:id', (req, res) => {
    const db = loadDb();
    db.standaloneAttendanceDocs = (db.standaloneAttendanceDocs || []).filter((d) => d.id !== req.params.id);
    saveDb(db);
    res.json({ success: true, message: 'បានលុបតារាងបញ្ជីវត្តមានដោយឡែក!' });
  });

  // Standalone Meeting Minutes (no meeting scheduling required)
  app.post('/api/meetings/standalone-minutes', (req, res) => {
    const db = loadDb();
    const payload = req.body || {};
    const id = String(payload.id || '').trim() || `ST-MIN-${Date.now()}`;
    const list = Array.isArray(db.standaloneMinutesDocs) ? [...db.standaloneMinutesDocs] : [];
    const now = getNowDateTime();
    const idx = list.findIndex((d) => d.id === id);
    const record = {
      id,
      title: cleanKhmerText(payload.title || 'កំណត់ហេតុប្រជុំ'),
      date: String(payload.date || '').slice(0, 10),
      locName: cleanKhmerText(payload.locName || ''),
      chairPerson: cleanKhmerText(payload.chairPerson || ''),
      recorder: cleanKhmerText(payload.recorder || ''),
      openingTime: String(payload.openingTime || '08:00'),
      closingTime: String(payload.closingTime || '11:00'),
      attendeeSummary: cleanKhmerText(payload.attendeeSummary || ''),
      agendaNotes: Array.isArray(payload.agendaNotes) ? payload.agendaNotes : [],
      conclusion: cleanKhmerText(payload.conclusion || ''),
      chairTitle: cleanKhmerText(payload.chairTitle || 'ប្រធានអង្គប្រជុំ'),
      recorderTitle: cleanKhmerText(payload.recorderTitle || 'អ្នកធ្វើកំណត់ហេតុ'),
      lunarDate: cleanKhmerText(payload.lunarDate || ''),
      signDate: cleanKhmerText(payload.signDate || ''),
      createdAt: idx !== -1 ? list[idx].createdAt : now,
      updatedAt: now,
      createdBy: cleanKhmerText(payload.createdBy || (idx !== -1 ? list[idx].createdBy : '')),
    };
    if (idx !== -1) {
      list[idx] = record;
    } else {
      list.unshift(record);
    }
    db.standaloneMinutesDocs = list;
    saveDb(db);
    res.json({
      success: true,
      message: idx !== -1 ? 'បានកែប្រែកំណត់ហេតុដោយឡែកជោគជ័យ!' : 'បានរក្សាទុកកំណត់ហេតុដោយឡែកជោគជ័យ!',
      doc: record,
    });
  });

  app.delete('/api/meetings/standalone-minutes/:id', (req, res) => {
    const db = loadDb();
    db.standaloneMinutesDocs = (db.standaloneMinutesDocs || []).filter((d) => d.id !== req.params.id);
    saveDb(db);
    res.json({ success: true, message: 'បានលុបកំណត់ហេតុដោយឡែក!' });
  });

  app.post('/api/meetings/import', (req, res) => {
    const { isAdmin, rows, mode = 'replace' } = req.body || {};
    if (!isAdmin) {
      res.status(403).json({ success: false, message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចនាំចូលកិច្ចប្រជុំ Excel!' });
      return;
    }
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ success: false, message: 'មិនមានទិន្នន័យកិច្ចប្រជុំក្នុងឯកសារ Excel ទេ!' });
      return;
    }
    const db = loadDb();
    if (mode !== 'merge') db.meetings = [];
    const pick = (r: Record<string, any>, keys: string[]) => {
      for (const k of keys) {
        if (r[k] !== undefined && String(r[k]).trim() !== '') return String(r[k]).trim();
      }
      return '';
    };
    let count = 0;
    rows.forEach((raw: any, i: number) => {
      const title = cleanKhmerText(pick(raw, ['title', 'ប្រធានបទ', 'ឈ្មោះកិច្ចប្រជុំ', 'កម្មវិធី']));
      const date = pick(raw, ['date', 'កាលបរិច្ឆេទ', 'ថ្ងៃទី']).slice(0, 10);
      if (!title || !date) return;
      const shiftRaw = cleanKhmerText(pick(raw, ['shift', 'វេន']));
      const shift: 'វេនព្រឹក' | 'វេនរសៀល' | 'ពេញមួយថ្ងៃ' =
        shiftRaw === 'វេនរសៀល' ? 'វេនរសៀល' : shiftRaw === 'ពេញមួយថ្ងៃ' ? 'ពេញមួយថ្ងៃ' : 'វេនព្រឹក';
      const agendaStr = cleanKhmerText(pick(raw, ['agenda', 'agendaItems', 'របៀបវារៈ']));
      db.meetings.unshift({
        meetingId: pick(raw, ['meetingId', 'លេខកូដ']) || `MTG-XL-${Date.now()}-${i}`,
        date,
        title,
        shift,
        purpose: cleanKhmerText(pick(raw, ['purpose', 'គោលបំណង'])),
        chairPerson: cleanKhmerText(pick(raw, ['chairPerson', 'អធិបតី'])),
        facilitator: cleanKhmerText(pick(raw, ['facilitator', 'អ្នកសម្របសម្រួល'])),
        recorder: cleanKhmerText(pick(raw, ['recorder', 'អ្នកកត់ត្រា'])),
        agendaItems: agendaStr ? agendaStr.split(/[;\n|]+/).map((s) => s.trim()).filter(Boolean) : [],
        participantsMode: 'ALL',
        participants: [],
        timeIn: pick(raw, ['timeIn', 'ម៉ោងចូល']) || '08:00',
        timeOut: pick(raw, ['timeOut', 'ម៉ោងចេញ']) || '11:00',
        locRequired: true,
        locName: cleanKhmerText(pick(raw, ['locName', 'ទីកន្លែង', 'ទីតាំង'])) || 'វិទ្យាល័យ ស្រែណូយ',
        lat: db.settings.latIn,
        lon: db.settings.lonIn,
        maxDist: 150,
        createdBy: 'Admin (Excel)',
      });
      count++;
    });
    saveDb(db);
    res.json({ success: true, count, message: `បាននាំចូលកិច្ចប្រជុំចំនួន ${count} ពី Excel ជោគជ័យ!` });
  });

  // ---------------- TECH & INSPECTION ----------------
  app.get('/api/tech-inspect', (_req, res) => {
    const db = loadDb();
    res.json({
      success: true,
      directives: db.directives,
      plans: db.inspectionPlans,
      inspections: db.inspections,
      reports: db.inspectionReports || [],
      selfEvaluations: db.managementSelfEvaluations || [],
    });
  });

  app.post('/api/tech-inspect/directives', (req, res) => {
    const db = loadDb();
    const payload = req.body || {};
    const id = payload.id || `DIR-${Date.now()}`;
    const idx = db.directives.findIndex((d) => d.id === id);
    const rec = { ...payload, id, createdAt: payload.createdAt || getTodayYMD() };
    if (idx !== -1) db.directives[idx] = rec;
    else db.directives.unshift(rec);
    saveDb(db);
    res.json({ success: true, message: 'បានរក្សាទុកលិខិតបង្គាប់ការជោគជ័យ!', directive: rec });
  });

  app.delete('/api/tech-inspect/directives/:id', (req, res) => {
    const db = loadDb();
    db.directives = db.directives.filter((d) => d.id !== req.params.id);
    saveDb(db);
    res.json({ success: true, message: 'បានលុបលិខិតបង្គាប់ការ!' });
  });

  app.post('/api/tech-inspect/plans', (req, res) => {
    const db = loadDb();
    const payload = req.body || {};
    const id = payload.id || `PLAN-${Date.now()}`;
    const idx = db.inspectionPlans.findIndex((p) => p.id === id);
    const rec = { ...payload, id };
    const isUpdate = idx !== -1;
    if (isUpdate) db.inspectionPlans[idx] = rec;
    else db.inspectionPlans.unshift(rec);

    // Notify target teacher and assigned inspectors per account
    const nowDt = getNowDateTime();
    const targets = new Set<string>();
    const addTarget = (rawName?: string) => {
      const clean = String(rawName || '').trim();
      if (!clean) return;
      const empMatch = db.employees.find((e) => normalizeName(e.nameKh) === normalizeName(clean));
      targets.add(empMatch?.nameKh || clean);
    };
    addTarget(rec.teacherName);
    if (Array.isArray(rec.inspectors)) {
      rec.inspectors.forEach((ins: unknown) => addTarget(String(ins || '')));
    }
    const actorNorm = normalizeName(decodeHeaderActor(req.headers['x-actor-name']) || '');
    for (const targetName of targets) {
      const isTeacher = normalizeName(targetName) === normalizeName(rec.teacherName);
      db.notifications.unshift({
        id: `NOTIF-PLAN-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: nowDt,
        targetUser: targetName,
        title: isTeacher
          ? isUpdate
            ? '📅 កែប្រែផែនការចុះអធិការកិច្ចថ្នាក់រៀនរបស់អ្នក'
            : '📅 ផែនការចុះអធិការកិច្ចថ្មីសម្រាប់អ្នក'
          : '🧭 ភារកិច្ចគណៈកម្មការចុះអធិការកិច្ច',
        message: `${rec.subject || 'មុខវិជ្ជា'} (${rec.gradeClass || '-'}) · គ្រូ៖ ${rec.teacherName} · ថ្ងៃទី ${rec.date} ម៉ោង ${rec.timeSlot || ''}${rec.inspectGroup ? ` · ${rec.inspectGroup}` : ''}`,
        type: 'INFO',
        refId: rec.id,
        readBy: actorNorm && normalizeName(targetName) === actorNorm ? [targetName] : [],
      });
    }

    saveDb(db);
    res.json({ success: true, message: 'បានរក្សាទុកផែនការអធិការកិច្ច និងផ្ញើដំណឹងទៅគណនីពាក់ព័ន្ធ!', plan: rec });
  });

  app.delete('/api/tech-inspect/plans/:id', (req, res) => {
    const db = loadDb();
    db.inspectionPlans = db.inspectionPlans.filter((p) => p.id !== req.params.id);
    saveDb(db);
    res.json({ success: true, message: 'បានលុបផែនការអធិការកិច្ច!' });
  });

  app.post('/api/tech-inspect/evaluations', (req, res) => {
    const db = loadDb();
    const payload = req.body || {};
    const id = payload.id || `INSP-${Date.now()}`;
    const teacherEmp = db.employees.find(
      (e) => normalizeName(e.nameKh) === normalizeName(payload.teacherName || '')
    );
    const isHomeroomTeacher =
      typeof payload.isHomeroomTeacher === 'boolean'
        ? payload.isHomeroomTeacher
        : teacherEmp
        ? isHomeroomTeacherFromEmp(teacherEmp)
        : Number(payload.maxScore) === TI_89_NON_HOMEROOM_MAX_SCORE
        ? false
        : true;
    const rawIndicators = Array.isArray(payload.indicators) ? payload.indicators : [];
    const filteredIndicators = isHomeroomTeacher
      ? rawIndicators
      : rawIndicators.filter((ind: any) => Number(ind?.section) !== 1 && Number(ind?.index) > 8);
    const maxScore = isHomeroomTeacher ? TI_89_TOTAL_SCORE : TI_89_NON_HOMEROOM_MAX_SCORE;
    const computedScore = filteredIndicators.filter((ind: any) => ind?.score === 'GOOD').length;

    const idx = db.inspections.findIndex((i) => i.id === id);
    const rec = {
      ...payload,
      id,
      isHomeroomTeacher,
      indicators: filteredIndicators,
      maxScore,
      totalScore: filteredIndicators.length > 0 ? computedScore : Number(payload.totalScore || 0),
    };
    if (idx !== -1) db.inspections[idx] = rec;
    else db.inspections.unshift(rec);
    saveDb(db);
    res.json({
      success: true,
      message: `បានរក្សាទុកលទ្ធផលអធិការកិច្ច (${maxScore} សូចនាករ) ជោគជ័យ!`,
      inspection: rec,
    });
  });

  app.post('/api/tech-inspect/teacher-comment', (req, res) => {
    const db = loadDb();
    const payload = req.body && typeof req.body === 'object' ? req.body : {};
    const id = String(payload.id || '').trim();
    if (!id) {
      res.status(400).json({ success: false, message: 'ខ្វះលេខសម្គាល់កំណត់ត្រាអធិការកិច្ច!' });
      return;
    }
    const idx = db.inspections.findIndex((i) => i.id === id);
    if (idx === -1) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញកំណត់ត្រាអធិការកិច្ចនេះទេ!' });
      return;
    }

    const actorName =
      decodeHeaderActor(req.headers['x-actor-name']) ||
      String(payload.updatedBy || payload.actor || '').trim();
    if (!actorName) {
      res.status(401).json({ success: false, message: 'សូមចូលប្រើគណនីជាមុនសិន!' });
      return;
    }

    const rec = db.inspections[idx];
    const session = buildUserSession(db, actorName, normalizeName(actorName) === 'admin');
    const isPrivileged = Boolean(session.isAdmin || session.canTechInspect || session.canInspect);
    const isInspectedTeacher =
      Boolean(rec.teacherName) &&
      normalizeName(rec.teacherName) === normalizeName(session.nameKh || actorName);

    if (!isPrivileged && !isInspectedTeacher) {
      res.status(403).json({
        success: false,
        message: 'មានតែគ្រូបង្រៀនម្ចាស់កំណត់ត្រា ឬគណៈអធិការកិច្ចប៉ុណ្ណោះដែលអាចកែប្រែយោបល់គ្រូបង្រៀនបាន!',
      });
      return;
    }

    const nextComment = String(payload.teacherComment ?? '')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .slice(0, 4000);

    const updatedRec = {
      ...rec,
      teacherComment: nextComment,
    };
    db.inspections[idx] = updatedRec;
    saveDb(db);
    res.json({
      success: true,
      message: 'បានរក្សាទុកយោបល់គ្រូបង្រៀនជោគជ័យ!',
      inspection: updatedRec,
    });
  });

  app.delete('/api/tech-inspect/evaluations/:id', (req, res) => {
    const db = loadDb();
    db.inspections = db.inspections.filter((i) => i.id !== req.params.id);
    saveDb(db);
    res.json({ success: true, message: 'បានលុបកំណត់ត្រាអធិការកិច្ច!' });
  });

  app.post('/api/tech-inspect/reports', (req, res) => {
    const db = loadDb();
    if (!db.inspectionReports) db.inspectionReports = [];
    const payload = req.body || {};
    const month = String(payload.month || '1');
    const year = String(payload.year || new Date().getFullYear());
    const id = payload.id || `IREP-${year}-${month}`;
    const rec = {
      id,
      month,
      year,
      sec1Improve: payload.sec1Improve || '',
      sec1Good: payload.sec1Good || '',
      sec2Improve: payload.sec2Improve || '',
      sec2Good: payload.sec2Good || '',
      sec3Improve: payload.sec3Improve || '',
      sec3Good: payload.sec3Good || '',
      priorityRecs: payload.priorityRecs || '',
      lunarDate: payload.lunarDate || '',
      signDate: payload.signDate || '',
      chairTitle: payload.chairTitle || 'ប្រធានក្រុមអធិការកិច្ច',
      updatedAt: getNowDateTime(),
    };
    const idx = db.inspectionReports.findIndex(
      (r) => r.id === id || (r.month === month && r.year === year)
    );
    if (idx !== -1) db.inspectionReports[idx] = rec;
    else db.inspectionReports.unshift(rec);
    saveDb(db);
    res.json({ success: true, message: 'បានរក្សាទុករបាយការណ៍អធិការកិច្ចប្រចាំខែជោគជ័យ!', report: rec });
  });

  app.post('/api/tech-inspect/self-evals', (req, res) => {
    const db = loadDb();
    if (!db.managementSelfEvaluations) db.managementSelfEvaluations = [];
    const payload = req.body || {};
    const id = payload.id || `MSE-${Date.now()}`;
    const idx = db.managementSelfEvaluations.findIndex((s) => s.id === id);
    const rec = {
      ...payload,
      id,
      createdAt: payload.createdAt || getTodayYMD(),
      updatedAt: getNowDateTime(),
    };
    if (idx !== -1) db.managementSelfEvaluations[idx] = rec;
    else db.managementSelfEvaluations.unshift(rec);
    saveDb(db);
    res.json({
      success: true,
      message: 'បានរក្សាទុកប័ណ្ណស្វ័យវាយតម្លៃគណៈគ្រប់គ្រងជោគជ័យ!',
      selfEvaluation: rec,
    });
  });

  app.delete('/api/tech-inspect/self-evals/:id', (req, res) => {
    const db = loadDb();
    db.managementSelfEvaluations = (db.managementSelfEvaluations || []).filter(
      (s) => s.id !== req.params.id
    );
    saveDb(db);
    res.json({ success: true, message: 'បានលុបប័ណ្ណស្វ័យវាយតម្លៃ!' });
  });

  // ---------------- STAFF INSPECTION REQUESTS & ALL-STAFF MONTHLY SELF-INSPECTION ----------------
  function resolveVerifiedInspectionActor(
    req: express.Request,
    db: import('./src/types').DatabaseSchema
  ):
    | {
        ok: true;
        userName: string;
        session: import('./src/types').UserSession;
        emp?: import('./src/types').Employee;
        isReviewer: boolean;
      }
    | { ok: false; status: number; message: string } {
    const tokenPayload = verifyAuthSessionToken(resolveSessionTokenFromRequest(req));
    if (!tokenPayload || !tokenPayload.userName) {
      return { ok: false, status: 401, message: 'សូមចូលប្រើគណនីជាមុនសិន!' };
    }
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);
    if (headerActor && normalizeName(headerActor) !== normalizeName(tokenPayload.userName)) {
      return { ok: false, status: 403, message: 'សិទ្ធិគណនីមិនត្រូវគ្នាទេ!' };
    }
    const isRootToken = Boolean(tokenPayload.isAdmin) || normalizeName(tokenPayload.userName) === 'admin';
    const emp = db.employees.find(
      (e) => normalizeName(e.nameKh) === normalizeName(tokenPayload.userName)
    );
    if (!isRootToken && (!emp || emp.isDenied)) {
      return { ok: false, status: 403, message: 'គណនីមិនមានសុពលភាព ឬត្រូវបានបិទ!' };
    }
    const canonicalName = normalizeName(tokenPayload.userName) === 'admin' ? 'Admin' : emp?.nameKh || tokenPayload.userName;
    const session = buildUserSession(db, canonicalName, Boolean(tokenPayload.isAdmin));
    const isReviewer = Boolean(
      session.isAdmin ||
        session.canTechInspect ||
        session.canInspect ||
        (Array.isArray(session.allowedTabs) && session.allowedTabs.includes('techinspect'))
    );
    return { ok: true, userName: session.nameKh, session, emp, isReviewer };
  }

  function cleanInspStr(val: unknown, maxLen = 500): string {
    return cleanKhmerText(
      String(val ?? '')
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
        .trim()
    ).slice(0, maxLen);
  }

  function normalizeYmdInput(val: unknown, fallback: string): string {
    const raw = String(val ?? '').trim().slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : fallback;
  }

  app.get('/api/tech-inspect/requests', (req, res) => {
    const db = loadDb();
    const actor = resolveVerifiedInspectionActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    const all = Array.isArray(db.inspectionRequests) ? db.inspectionRequests : [];
    const items = actor.isReviewer
      ? all
      : all.filter((r) => normalizeName(r.requesterName) === normalizeName(actor.userName));
    res.json({
      success: true,
      isReviewer: actor.isReviewer,
      items,
    });
  });

  app.post('/api/tech-inspect/requests', (req, res) => {
    const db = loadDb();
    const actor = resolveVerifiedInspectionActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    if (!Array.isArray(db.inspectionRequests)) db.inspectionRequests = [];
    const body = req.body && typeof req.body === 'object' ? req.body : {};

    const requestedStaffName =
      actor.isReviewer && body.requesterName ? cleanInspStr(body.requesterName, 120) : actor.userName;
    const staffEmp = db.employees.find(
      (e) => normalizeName(e.nameKh) === normalizeName(requestedStaffName)
    );
    const requesterName = staffEmp?.nameKh || requestedStaffName || actor.userName;
    const inspectType = cleanInspStr(body.inspectType, 120) || 'អធិការកិច្ចថ្នាក់រៀន';
    const subject = cleanInspStr(body.subject, 120);
    const gradeClass = normClass(cleanInspStr(body.gradeClass, 40));
    const lessonTopic = cleanInspStr(body.lessonTopic, 200);
    const preferredDate = normalizeYmdInput(body.preferredDate, getTodayYMD());
    const timeSlot = cleanInspStr(body.timeSlot, 40) || '08:00 - 09:00';
    const inspectGroup = cleanInspStr(body.inspectGroup, 100);
    const reason = cleanInspStr(body.reason, 1000);

    if (!subject && !lessonTopic && !reason) {
      res.status(400).json({
        success: false,
        message: 'សូមបញ្ចូលមុខវិជ្ជា ឬប្រធានបទ និងមូលហេតុស្នើសុំអធិការកិច្ច!',
      });
      return;
    }

    const reqId = cleanInspStr(body.id, 80);
    const existingIdx = reqId ? db.inspectionRequests.findIndex((r) => r.id === reqId) : -1;
    const nowDt = getNowDateTime();

    if (existingIdx !== -1) {
      const existing = db.inspectionRequests[existingIdx];
      const isOwner = normalizeName(existing.requesterName) === normalizeName(actor.userName);
      if (!actor.isReviewer && (!isOwner || existing.status !== 'PENDING')) {
        res.status(403).json({
          success: false,
          message: 'អ្នកអាចកែប្រែបានតែសំណើផ្ទាល់ខ្លួនដែលកំពុងរង់ចាំការយល់ព្រមប៉ុណ្ណោះ!',
        });
        return;
      }
      const updated: import('./src/types').InspectionRequest = {
        ...existing,
        inspectType,
        subject: subject || existing.subject,
        gradeClass,
        lessonTopic,
        preferredDate,
        timeSlot,
        inspectGroup,
        reason,
        updatedAt: nowDt,
      };
      db.inspectionRequests[existingIdx] = updated;
      saveDb(db);
      res.json({ success: true, message: 'បានកែប្រែសំណើសុំអធិការកិច្ចជោគជ័យ!', request: updated });
      return;
    }

    // Prerequisite: Staff/teacher must complete 89-indicator self-evaluation for current month or preferredDate month first
    const currentMonthParts = parseYmdYearMonth(getTodayYMD());
    const preferredMonthParts = parseYmdYearMonth(preferredDate);
    const allowedMonths: Array<{ year: number; month: number }> = [];
    if (currentMonthParts) allowedMonths.push(currentMonthParts);
    if (
      preferredMonthParts &&
      !allowedMonths.some(
        (m) => m.year === preferredMonthParts.year && m.month === preferredMonthParts.month
      )
    ) {
      allowedMonths.push(preferredMonthParts);
    }
    const completedSelfEval89 = findMatching89SelfEvalForMonths(
      db.staffMonthlySelfInspections || [],
      requesterName,
      allowedMonths
    );
    if (!completedSelfEval89) {
      res.status(400).json({
        success: false,
        message:
          'សូមបំពេញ «ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀនតាមសូចនាករទាំង ៨៩» សម្រាប់ខែបច្ចុប្បន្ន ឬខែនៃថ្ងៃស្នើសុំជាមុនសិន ទើបអាចបញ្ជូនសំណើសុំអធិការកិច្ចថ្មីបាន!',
      });
      return;
    }

    const rec: import('./src/types').InspectionRequest = {
      id: `IREQ-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      academicYear: cleanInspStr(body.academicYear, 30) || getCurrentAcademicYear(),
      requesterName,
      requesterGender: staffEmp?.gender || actor.session.gender || '',
      requesterRole: staffEmp?.duty || actor.session.duty || 'បុគ្គលិក',
      inspectType,
      subject: subject || 'ទូទៅ',
      gradeClass: gradeClass || 'ទូទៅ',
      lessonTopic,
      preferredDate,
      timeSlot,
      inspectGroup,
      reason,
      status: 'PENDING',
      createdAt: nowDt,
      updatedAt: nowDt,
    };

    db.inspectionRequests.unshift(rec);
    db.notifications.unshift({
      id: `NOTIF-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      createdAt: nowDt,
      targetUser: 'ADMIN',
      title: `🔍 សំណើសុំអធិការកិច្ចពី ${rec.requesterName}`,
      message: `${rec.inspectType} · ${rec.subject} (${rec.gradeClass}) — ថ្ងៃស្នើ ${rec.preferredDate} ${rec.timeSlot}`,
      type: 'REQUEST',
      refId: rec.id,
      readBy: [],
    });
    saveDb(db);
    res.json({ success: true, message: 'បានបញ្ជូនសំណើសុំអធិការកិច្ចជោគជ័យ! សូមរង់ចាំការពិនិត្យយល់ព្រម។', request: rec });
  });

  app.post('/api/tech-inspect/requests/:id/review', (req, res) => {
    const db = loadDb();
    const actor = resolveVerifiedInspectionActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    if (!actor.isReviewer) {
      res.status(403).json({
        success: false,
        message: 'មានតែអ្នកគ្រប់គ្រង ឬគណៈកម្មការអធិការកិច្ចប៉ុណ្ណោះដែលមានសិទ្ធិយល់ព្រម ឬបដិសេធសំណើនេះ!',
      });
      return;
    }
    if (!Array.isArray(db.inspectionRequests)) db.inspectionRequests = [];
    const idx = db.inspectionRequests.findIndex((r) => r.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញសំណើសុំអធិការកិច្ចនេះទេ!' });
      return;
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const actionRaw = String(body.action || body.status || '').trim().toUpperCase();
    if (actionRaw !== 'APPROVED' && actionRaw !== 'REJECTED') {
      res.status(400).json({ success: false, message: 'សកម្មភាពពិនិត្យមិនត្រឹមត្រូវ (APPROVED ឬ REJECTED)!' });
      return;
    }
    const reviewNote = cleanInspStr(body.reviewNote, 500);
    if (actionRaw === 'REJECTED' && !reviewNote) {
      res.status(400).json({ success: false, message: 'សូមបញ្ជាក់មូលហេតុបដិសេធនៅក្នុងកំណត់សម្គាល់!' });
      return;
    }

    const nowDt = getNowDateTime();
    const existing = db.inspectionRequests[idx];
    const updated: import('./src/types').InspectionRequest = {
      ...existing,
      status: actionRaw,
      reviewedBy: actor.userName,
      reviewedAt: nowDt,
      reviewNote,
      updatedAt: nowDt,
    };
    db.inspectionRequests[idx] = updated;

    db.notifications.unshift({
      id: `NOTIF-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      createdAt: nowDt,
      targetUser: existing.requesterName,
      title:
        actionRaw === 'APPROVED'
          ? '✅ សំណើសុំអធិការកិច្ចត្រូវបានយល់ព្រម'
          : '❌ សំណើសុំអធិការកិច្ចត្រូវបានបដិសេធ',
      message: `${existing.subject} (${existing.gradeClass}) · ${existing.preferredDate}${reviewNote ? ` — ${reviewNote}` : ''}`,
      type: 'REQUEST',
      refId: existing.id,
      readBy: [],
    });

    saveDb(db);
    res.json({
      success: true,
      message:
        actionRaw === 'APPROVED'
          ? 'បានយល់ព្រមសំណើសុំអធិការកិច្ចជោគជ័យ! ឥឡូវអាចទាញដាក់ក្នុងផែនការអធិការកិច្ចបាន។'
          : 'បានបដិសេធសំណើសុំអធិការកិច្ចជោគជ័យ!',
      request: updated,
    });
  });

  app.post('/api/tech-inspect/requests/:id/pull-to-plan', (req, res) => {
    const db = loadDb();
    const actor = resolveVerifiedInspectionActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    if (!actor.isReviewer) {
      res.status(403).json({
        success: false,
        message: 'មានតែគណៈអធិការកិច្ច ឬ Admin ប៉ុណ្ណោះដែលអាចទាញសំណើដាក់ក្នុងផែនការបាន!',
      });
      return;
    }
    if (!Array.isArray(db.inspectionRequests)) db.inspectionRequests = [];
    const idx = db.inspectionRequests.findIndex((r) => r.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញសំណើសុំអធិការកិច្ចនេះទេ!' });
      return;
    }
    const existing = db.inspectionRequests[idx];
    if (existing.status !== 'APPROVED') {
      res.status(400).json({
        success: false,
        message: 'អាចទាញដាក់ក្នុងផែនការអធិការកិច្ចបានតែសំណើដែលត្រូវបានយល់ព្រម (APPROVED) ប៉ុណ្ណោះ!',
      });
      return;
    }
    if (
      existing.linkedPlanId &&
      db.inspectionPlans.some((p) => p.id === existing.linkedPlanId)
    ) {
      res.status(409).json({
        success: false,
        message: 'សំណើនេះត្រូវបានទាញដាក់ក្នុងផែនការអធិការកិច្ចរួចហើយ!',
      });
      return;
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const planDate = normalizeYmdInput(body.date || existing.preferredDate, getTodayYMD());
    const [yStr, mStr, dStr] = planDate.split('-');
    const year = Math.max(2020, Math.min(2100, parseInt(String(body.year || yStr), 10) || new Date().getFullYear()));
    const month = Math.max(1, Math.min(12, parseInt(String(body.month || mStr), 10) || new Date().getMonth() + 1));
    const dayNum = parseInt(dStr || '1', 10) || 1;
    const computedWeek = Math.min(4, Math.max(1, Math.ceil(dayNum / 7)));
    const weekNum = Math.max(1, Math.min(4, parseInt(String(body.weekNum || computedWeek), 10) || computedWeek));
    const timeSlot = cleanInspStr(body.timeSlot || existing.timeSlot, 40) || '08:00 - 09:00';
    const inspectGroup = cleanInspStr(body.inspectGroup || existing.inspectGroup, 100) || 'ក្រុមទី ១';
    const note = cleanInspStr(
      body.note ||
        [
          'តាមការស្នើសុំរបស់បុគ្គលិក',
          existing.lessonTopic ? `មេរៀន៖ ${existing.lessonTopic}` : '',
          existing.reason,
        ]
          .filter(Boolean)
          .join(' — '),
      300
    );
    const inspectors = Array.isArray(body.inspectors)
      ? body.inspectors.map((x: unknown) => cleanInspStr(x, 80)).filter(Boolean)
      : [actor.userName].filter(Boolean);

    const newPlan: import('./src/types').InspectionPlan = {
      id: `PLAN-REQ-${Date.now()}`,
      month,
      year,
      weekNum,
      date: planDate,
      teacherName: existing.requesterName,
      gender: existing.requesterGender || 'ប្រុស',
      gradeClass: existing.gradeClass || 'ទូទៅ',
      subject: existing.subject || 'ទូទៅ',
      inspectGroup,
      inspectors,
      timeSlot,
      note,
      sourceRequestId: existing.id,
    };

    const nowDt = getNowDateTime();
    db.inspectionPlans.unshift(newPlan);
    const updatedReq: import('./src/types').InspectionRequest = {
      ...existing,
      linkedPlanId: newPlan.id,
      pulledIntoPlanAt: nowDt,
      pulledIntoPlanBy: actor.userName,
      updatedAt: nowDt,
    };
    db.inspectionRequests[idx] = updatedReq;

    const notifiedPlanTargets = new Set<string>();
    const addPlanNotif = (targetUser: string, title: string) => {
      const cleanTarget = String(targetUser || '').trim();
      if (!cleanTarget || notifiedPlanTargets.has(normalizeName(cleanTarget))) return;
      notifiedPlanTargets.add(normalizeName(cleanTarget));
      db.notifications.unshift({
        id: `NOTIF-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: nowDt,
        targetUser: cleanTarget,
        title,
        message: `កាលវិភាគអធិការកិច្ច៖ ${newPlan.subject} (${newPlan.gradeClass}) · គ្រូ៖ ${newPlan.teacherName} · ថ្ងៃទី ${newPlan.date} ម៉ោង ${newPlan.timeSlot}`,
        type: 'REQUEST',
        refId: newPlan.id,
        readBy: [],
      });
    };
    addPlanNotif(existing.requesterName, '📅 សំណើអធិការកិច្ចត្រូវបានបញ្ចូលក្នុងផែនការ');
    for (const ins of inspectors) {
      addPlanNotif(ins, '🧭 ភារកិច្ចគណៈកម្មការចុះអធិការកិច្ចថ្មី');
    }

    saveDb(db);
    res.json({
      success: true,
      message: 'បានទាញសំណើដាក់ក្នុងផែនការអធិការកិច្ចជោគជ័យ!',
      plan: newPlan,
      request: updatedReq,
    });
  });

  app.delete('/api/tech-inspect/requests/:id', (req, res) => {
    const db = loadDb();
    const actor = resolveVerifiedInspectionActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    if (!Array.isArray(db.inspectionRequests)) db.inspectionRequests = [];
    const existing = db.inspectionRequests.find((r) => r.id === req.params.id);
    if (!existing) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញសំណើនេះទេ!' });
      return;
    }
    const isOwner = normalizeName(existing.requesterName) === normalizeName(actor.userName);
    if (!actor.isReviewer && !(isOwner && existing.status === 'PENDING')) {
      res.status(403).json({
        success: false,
        message: 'អ្នកមិនមានសិទ្ធិលុបសំណើនេះទេ!',
      });
      return;
    }
    db.inspectionRequests = db.inspectionRequests.filter((r) => r.id !== req.params.id);
    saveDb(db);
    res.json({ success: true, message: 'បានលុបសំណើសុំអធិការកិច្ចជោគជ័យ!' });
  });

  app.get('/api/tech-inspect/staff-self-inspections', (req, res) => {
    const db = loadDb();
    const actor = resolveVerifiedInspectionActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    const all = Array.isArray(db.staffMonthlySelfInspections) ? db.staffMonthlySelfInspections : [];
    const monthParam = String(req.query.month || '').trim();
    const yearParam = String(req.query.year || '').trim();

    const scopedByRole = actor.isReviewer
      ? all
      : all.filter((item) => normalizeName(item.staffName) === normalizeName(actor.userName));

    const items = scopedByRole.filter((item) => {
      if (monthParam && monthParam !== 'ALL' && String(item.month) !== monthParam) return false;
      if (yearParam && yearParam !== 'ALL' && String(item.year) !== yearParam) return false;
      return true;
    });

    res.json({
      success: true,
      isReviewer: actor.isReviewer,
      totalStaffCount: (db.employees || []).length,
      items,
    });
  });

  app.post('/api/tech-inspect/staff-self-inspections', (req, res) => {
    const db = loadDb();
    const actor = resolveVerifiedInspectionActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    if (!Array.isArray(db.staffMonthlySelfInspections)) db.staffMonthlySelfInspections = [];
    const body = req.body && typeof req.body === 'object' ? req.body : {};

    const month = Math.max(1, Math.min(12, parseInt(String(body.month || ''), 10) || new Date().getMonth() + 1));
    const year = Math.max(2020, Math.min(2100, parseInt(String(body.year || ''), 10) || new Date().getFullYear()));
    const date = normalizeYmdInput(body.date, getTodayYMD());

    const requestedStaffName =
      actor.isReviewer && body.staffName ? cleanInspStr(body.staffName, 120) : actor.userName;
    const emp = db.employees.find(
      (e) => normalizeName(e.nameKh) === normalizeName(requestedStaffName)
    );
    const staffName = emp?.nameKh || requestedStaffName || actor.userName;

    const isHomeroomTeacher =
      typeof body.isHomeroomTeacher === 'boolean'
        ? body.isHomeroomTeacher
        : isHomeroomTeacherFromEmp(emp);

    const rawScores = Array.isArray(body.scores) ? body.scores : [];
    const scoreByIdx = new Map<number, { level: 'GOOD' | 'IMPROVE'; note: string }>();
    rawScores.forEach((s: any) => {
      const idx = Number(s?.index);
      if (idx >= 1 && idx <= TEACHER_SELF_EVAL_89_MAX_SCORE) {
        const lv = s?.level === 'IMPROVE' ? 'IMPROVE' : 'GOOD';
        scoreByIdx.set(idx, { level: lv, note: cleanInspStr(s?.note, 300) });
      }
    });

    const startIdx = isHomeroomTeacher ? 1 : 9;
    const scores: import('./src/types').StaffSelfInspectionCriterionScore[] = [];
    for (let i = startIdx; i <= TEACHER_SELF_EVAL_89_MAX_SCORE; i++) {
      const entry = scoreByIdx.get(i) || { level: 'GOOD' as const, note: '' };
      scores.push({ index: i, level: entry.level, note: entry.note });
    }
    const { totalScore, maxScore, ratingLabel } = computeTeacherSelf89Summary(scores, isHomeroomTeacher);

    const cleanSectionComments: Record<string, string> = {};
    if (body.sectionComments && typeof body.sectionComments === 'object') {
      for (const [k, v] of Object.entries(body.sectionComments as Record<string, unknown>)) {
        if (/^sec-\d+(?:-\d+)?$/.test(k)) {
          if (!isHomeroomTeacher && k === 'sec-1') continue;
          const cleaned = cleanInspStr(v, 500);
          if (cleaned) cleanSectionComments[k] = cleaned;
        }
      }
    }

    const existingIdx = db.staffMonthlySelfInspections.findIndex(
      (item) =>
        (body.id && item.id === String(body.id)) ||
        (Number(item.month) === month &&
          Number(item.year) === year &&
          normalizeName(item.staffName) === normalizeName(staffName))
    );
    const existing = existingIdx !== -1 ? db.staffMonthlySelfInspections[existingIdx] : undefined;
    if (
      existing &&
      !actor.isReviewer &&
      normalizeName(existing.staffName) !== normalizeName(actor.userName)
    ) {
      res.status(403).json({
        success: false,
        message: 'អ្នកមិនអាចកែប្រែស្វ័យវាយតម្លៃការងារគ្រូបង្រៀនរបស់បុគ្គលិកផ្សេងបានទេ!',
      });
      return;
    }

    const nowDt = getNowDateTime();
    const needsInspectionSupport = Boolean(body.needsInspectionSupport);
    const supportTopic = needsInspectionSupport ? cleanInspStr(body.supportTopic, 400) : '';

    const rec: import('./src/types').StaffMonthlySelfInspection = {
      id: existing?.id || `SMSI-${year}-${String(month).padStart(2, '0')}-${Date.now()}`,
      academicYear: cleanInspStr(body.academicYear, 30) || getCurrentAcademicYear(),
      month,
      year,
      date,
      staffId: emp?.id || existing?.staffId || (normalizeName(staffName) === 'admin' ? 'ADMIN' : ''),
      staffName,
      staffGender: emp?.gender || existing?.staffGender || actor.session.gender || '',
      staffDuty: emp?.duty || existing?.staffDuty || actor.session.duty || 'បុគ្គលិក',
      staffSubject: emp?.subject || existing?.staffSubject || '',
      isHomeroomTeacher,
      evaluationMode: '89',
      scores,
      sectionComments: cleanSectionComments,
      totalScore,
      maxScore: maxScore || (isHomeroomTeacher ? TEACHER_SELF_EVAL_89_MAX_SCORE : TEACHER_SELF_EVAL_81_MAX_SCORE),
      ratingLabel,
      completedHighlights: cleanInspStr(body.completedHighlights, 1200),
      challenges: cleanInspStr(body.challenges, 1200),
      selfImprovementPlan: cleanInspStr(body.selfImprovementPlan, 1200),
      needsInspectionSupport,
      supportTopic,
      reviewerAcknowledgeNote: existing?.reviewerAcknowledgeNote,
      acknowledgedBy: existing?.acknowledgedBy,
      acknowledgedAt: existing?.acknowledgedAt,
      submittedAt: existing?.submittedAt || nowDt,
      updatedAt: nowDt,
    };

    if (existingIdx !== -1) {
      db.staffMonthlySelfInspections[existingIdx] = rec;
    } else {
      db.staffMonthlySelfInspections.unshift(rec);
    }

    if (needsInspectionSupport && (!existing || !existing.needsInspectionSupport)) {
      db.notifications.unshift({
        id: `NOTIF-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        createdAt: nowDt,
        targetUser: 'ADMIN',
        title: `🧭 ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន (${staffName}) ស្នើសុំជំនួយបច្ចេកទេស`,
        message: supportTopic || `ខែ ${month}/${year} · ពិន្ទុ ${totalScore}/${maxScore}`,
        type: 'INFO',
        refId: rec.id,
        readBy: [],
      });
    }

    saveDb(db);
    res.json({
      success: true,
      message: 'បានរក្សាទុកស្វ័យវាយតម្លៃការងារគ្រូបង្រៀនតាមសូចនាករទាំង ៨៩ ជោគជ័យ!',
      record: rec,
    });
  });

  app.post('/api/tech-inspect/staff-self-inspections/:id/acknowledge', (req, res) => {
    const db = loadDb();
    const actor = resolveVerifiedInspectionActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    if (!actor.isReviewer) {
      res.status(403).json({
        success: false,
        message: 'មានតែគណៈអធិការកិច្ច ឬ Admin ប៉ុណ្ណោះដែលអាចផ្ដល់មតិទទួលស្គាល់បាន!',
      });
      return;
    }
    if (!Array.isArray(db.staffMonthlySelfInspections)) db.staffMonthlySelfInspections = [];
    const idx = db.staffMonthlySelfInspections.findIndex((r) => r.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញប័ណ្ណស្វ័យវាយតម្លៃការងារគ្រូបង្រៀននេះទេ!' });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const note = cleanInspStr(body.reviewerAcknowledgeNote ?? body.note, 800);
    const nowDt = getNowDateTime();
    const existing = db.staffMonthlySelfInspections[idx];
    const updated: import('./src/types').StaffMonthlySelfInspection = {
      ...existing,
      reviewerAcknowledgeNote: note,
      acknowledgedBy: actor.userName,
      acknowledgedAt: nowDt,
      updatedAt: nowDt,
    };
    db.staffMonthlySelfInspections[idx] = updated;
    db.notifications.unshift({
      id: `NOTIF-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      createdAt: nowDt,
      targetUser: existing.staffName,
      title: '💬 មតិទទួលស្គាល់ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន',
      message: note || `គណៈអធិការកិច្ច (${actor.userName}) បានពិនិត្យទទួលស្គាល់ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀនខែ ${existing.month}/${existing.year}។`,
      type: 'INFO',
      refId: existing.id,
      readBy: [],
    });
    saveDb(db);
    res.json({
      success: true,
      message: 'បានរក្សាទុកមតិទទួលស្គាល់ជោគជ័យ!',
      record: updated,
    });
  });

  app.delete('/api/tech-inspect/staff-self-inspections/:id', (req, res) => {
    const db = loadDb();
    const actor = resolveVerifiedInspectionActor(req, db);
    if (!actor.ok) {
      res.status(actor.status).json({ success: false, message: actor.message });
      return;
    }
    if (!Array.isArray(db.staffMonthlySelfInspections)) db.staffMonthlySelfInspections = [];
    const existing = db.staffMonthlySelfInspections.find((r) => r.id === req.params.id);
    if (!existing) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញប័ណ្ណស្វ័យវាយតម្លៃការងារគ្រូបង្រៀននេះទេ!' });
      return;
    }
    const isOwner = normalizeName(existing.staffName) === normalizeName(actor.userName);
    if (!actor.isReviewer && !isOwner) {
      res.status(403).json({ success: false, message: 'អ្នកមិនមានសិទ្ធិលុបប័ណ្ណស្វ័យវាយតម្លៃការងារគ្រូបង្រៀននេះទេ!' });
      return;
    }
    db.staffMonthlySelfInspections = db.staffMonthlySelfInspections.filter((r) => r.id !== req.params.id);
    saveDb(db);
    res.json({ success: true, message: 'បានលុបប័ណ្ណស្វ័យវាយតម្លៃការងារគ្រូបង្រៀនជោគជ័យ!' });
  });

  app.post('/api/tech-inspect/import', (req, res) => {
    const { isAdmin, canTechInspect, canInspect, kind = 'plans', rows, mode = 'replace' } = req.body || {};
    if (!isAdmin && !canTechInspect && !canInspect) {
      res.status(403).json({ success: false, message: 'អ្នកមិនមានសិទ្ធិនាំចូលទិន្នន័យបច្ចេកទេស/អធិការកិច្ច Excel ទេ!' });
      return;
    }
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ success: false, message: 'មិនមានទិន្នន័យក្នុងឯកសារ Excel ទេ!' });
      return;
    }
    const db = loadDb();
    if (mode !== 'merge') {
      if (kind === 'plans') db.inspectionPlans = [];
      else if (kind === 'evaluations') db.inspections = [];
    }
    const pick = (r: Record<string, any>, keys: string[]) => {
      for (const k of keys) {
        if (r[k] !== undefined && String(r[k]).trim() !== '') return String(r[k]).trim();
      }
      return '';
    };
    const khToNumStr = (s: string) => {
      const kh = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
      return String(s || '').replace(/[០-៩]/g, (c) => {
        const idx = kh.indexOf(c);
        return idx >= 0 ? String(idx) : c;
      });
    };
    const parseIntSafe = (raw: string, fallback = 0) => {
      const cleaned = khToNumStr(raw).replace(/[^\d-]/g, '');
      const n = parseInt(cleaned, 10);
      return Number.isFinite(n) ? n : fallback;
    };
    const parseScoreVal = (raw: string) => {
      const part = khToNumStr(raw).split('/')[0] || '';
      return parseIntSafe(part, 0);
    };
    let count = 0;
    if (kind === 'plans') {
      rows.forEach((raw: any, i: number) => {
        const teacherName = cleanKhmerText(pick(raw, ['teacherName', 'ឈ្មោះគ្រូ', 'គ្រូបង្រៀន', 'ឈ្មោះ']));
        const date = khToNumStr(pick(raw, ['date', 'កាលបរិច្ឆេទ', 'ថ្ងៃទី'])).slice(0, 10);
        const subject = cleanKhmerText(pick(raw, ['subject', 'មុខវិជ្ជា']));
        const gradeClass = normClass(pick(raw, ['gradeClass', 'ថ្នាក់ទី', 'ថ្នាក់']));
        if (!teacherName && !subject) return;
        const dParts = date.split('-');
        const year = parseIntSafe(pick(raw, ['year', 'ឆ្នាំ']), 0) || (dParts[0] ? parseIntSafe(dParts[0], 0) : new Date().getFullYear());
        const month = parseIntSafe(pick(raw, ['month', 'ខែ']), 0) || (dParts[1] ? parseIntSafe(dParts[1], 0) : new Date().getMonth() + 1);
        const insStr = cleanKhmerText(pick(raw, ['inspectors', 'គណៈកម្មការ', 'អ្នកធ្វើអធិការកិច្ច']));
        db.inspectionPlans.unshift({
          id: `PLAN-XL-${Date.now()}-${i}`,
          month,
          year,
          weekNum: parseIntSafe(pick(raw, ['weekNum', 'សប្តាហ៍', 'សប្ដាហ៍']), 1) || 1,
          date: date || getTodayYMD(),
          teacherName,
          gender: cleanKhmerText(pick(raw, ['gender', 'ភេទ'])) || 'ប្រុស',
          gradeClass,
          subject,
          inspectGroup: cleanKhmerText(pick(raw, ['inspectGroup', 'ក្រុមអធិការកិច្ច', 'ក្រុមបច្ចេកទេស', 'ក្រុម'])),
          inspectors: insStr ? insStr.split(/[,;]+/).map((s) => s.trim()).filter(Boolean) : [],
          timeSlot: khToNumStr(pick(raw, ['timeSlot', 'ម៉ោង', 'ម៉ោងសិក្សា'])) || '08:00-09:00',
          note: cleanKhmerText(pick(raw, ['note', 'ផ្សេងៗ', 'កំណត់សម្គាល់'])),
        });
        count++;
      });
    } else if (kind === 'evaluations') {
      rows.forEach((raw: any, i: number) => {
        const teacherName = cleanKhmerText(pick(raw, ['teacherName', 'ឈ្មោះគ្រូ', 'គ្រូបង្រៀន']));
        const date = khToNumStr(pick(raw, ['date', 'កាលបរិច្ឆេទ', 'ថ្ងៃទី'])).slice(0, 10) || getTodayYMD();
        if (!teacherName) return;
        db.inspections.unshift({
          id: `INSP-XL-${Date.now()}-${i}`,
          date,
          duration: pick(raw, ['duration', 'រយៈពេល']) || '50 នាទី',
          startTime: khToNumStr(pick(raw, ['startTime', 'ម៉ោងចាប់ផ្ដើម'])) || '08:00',
          endTime: khToNumStr(pick(raw, ['endTime', 'ម៉ោងបញ្ចប់'])) || '08:50',
          gradeClass: normClass(pick(raw, ['gradeClass', 'ថ្នាក់ទី', 'ថ្នាក់'])),
          totalStudents: parseIntSafe(pick(raw, ['totalStudents', 'សិស្សសរុប']), 0),
          femaleStudents: parseIntSafe(pick(raw, ['femaleStudents', 'ស្រី']), 0),
          absentStudents: parseIntSafe(pick(raw, ['absentStudents', 'អវត្តមាន']), 0),
          absentFemale: parseIntSafe(pick(raw, ['absentFemale', 'អវត្តមានស្រី']), 0),
          subject: cleanKhmerText(pick(raw, ['subject', 'មុខវិជ្ជា'])),
          chapter: cleanKhmerText(pick(raw, ['chapter', 'ជំពូក'])),
          lessonNum: cleanKhmerText(pick(raw, ['lessonNum', 'មេរៀនទី'])),
          lessonTitle: cleanKhmerText(pick(raw, ['lessonTitle', 'ចំណងជើងមេរៀន', 'មេរៀន'])),
          teacherName,
          gender: cleanKhmerText(pick(raw, ['gender', 'ភេទ'])) || 'ប្រុស',
          phone: khToNumStr(pick(raw, ['phone', 'ទូរស័ព្ទ', 'លេខទូរសព្ទ'])),
          teachingExperience: cleanKhmerText(pick(raw, ['teachingExperience', 'បទពិសោធបង្រៀន'])),
          inspectorName: cleanKhmerText(pick(raw, ['inspectorName', 'អ្នកធ្វើអធិការកិច្ច', 'អ្នកសង្កេតការបង្រៀន'])),
          inspectGroup: cleanKhmerText(pick(raw, ['inspectGroup', 'ក្រុមអធិការកិច្ច', 'ក្រុមបច្ចេកទេស', 'ក្រុម'])),
          indicators: [],
          sectionComments: {},
          totalScore: parseScoreVal(pick(raw, ['totalScore', 'ពិន្ទុសរុប', 'ពិន្ទុ'])),
          maxScore: 89,
          recommendations: cleanKhmerText(pick(raw, ['recommendations', 'អនុសាសន៍', 'មតិយោបល់', 'សំណូមពរ'])),
          teacherComment: cleanKhmerText(pick(raw, ['teacherComment', 'យោបល់គ្រូបង្រៀន'])),
        });
        count++;
      });
    }
    saveDb(db);
    res.json({ success: true, count, message: `បាននាំចូលទិន្នន័យ ${count} កំណត់ត្រាពី Excel ជោគជ័យ!` });
  });

  app.post('/api/tech-inspect/import-json', (req, res) => {
    const { isAdmin, canTechInspect, canInspect, data, mode = 'replace' } = req.body || {};
    if (!isAdmin && !canTechInspect && !canInspect) {
      res.status(403).json({ success: false, message: 'អ្នកមិនមានសិទ្ធិនាំចូលទិន្នន័យបច្ចេកទេស និងអធិការកិច្ចទេ!' });
      return;
    }
    if (!data || typeof data !== 'object') {
      res.status(400).json({ success: false, message: 'ទម្រង់ទិន្នន័យ JSON មិនត្រឹមត្រូវទេ!' });
      return;
    }
    const db = loadDb();
    if (!db.inspectionReports) db.inspectionReports = [];
    if (!db.managementSelfEvaluations) db.managementSelfEvaluations = [];
    if (!db.inspectionRequests) db.inspectionRequests = [];
    if (!db.staffMonthlySelfInspections) db.staffMonthlySelfInspections = [];

    if (mode !== 'merge') {
      if (Array.isArray(data.directives)) db.directives = [];
      if (Array.isArray(data.plans)) db.inspectionPlans = [];
      if (Array.isArray(data.inspections)) db.inspections = [];
      if (Array.isArray(data.selfEvaluations)) db.managementSelfEvaluations = [];
      if (Array.isArray(data.reports)) db.inspectionReports = [];
      if (Array.isArray(data.requests)) db.inspectionRequests = [];
      if (Array.isArray(data.staffSelfInspections)) db.staffMonthlySelfInspections = [];
    }

    const upsertById = <T extends { id?: string }>(target: T[], incoming: unknown, prefix: string): number => {
      if (!Array.isArray(incoming)) return 0;
      let n = 0;
      incoming.forEach((raw, idx) => {
        if (!raw || typeof raw !== 'object') return;
        const item = { ...(raw as T) };
        const id = item.id || `${prefix}-${Date.now()}-${idx}`;
        item.id = id;
        const existingIdx = target.findIndex((x) => x.id === id);
        if (existingIdx !== -1) target[existingIdx] = item;
        else target.unshift(item);
        n++;
      });
      return n;
    };

    const dirCount = upsertById(db.directives, data.directives, 'DIR-IMP');
    const planCount = upsertById(db.inspectionPlans, data.plans, 'PLAN-IMP');
    const inspCount = upsertById(db.inspections, data.inspections, 'INSP-IMP');
    const selfCount = upsertById(db.managementSelfEvaluations, data.selfEvaluations, 'MSE-IMP');
    const reqCount = upsertById(db.inspectionRequests, data.requests, 'IREQ-IMP');
    const staffSelfCount = upsertById(db.staffMonthlySelfInspections, data.staffSelfInspections, 'SMSI-IMP');

    let repCount = 0;
    if (Array.isArray(data.reports)) {
      data.reports.forEach((raw: any) => {
        if (!raw || typeof raw !== 'object') return;
        const month = String(raw.month || '1');
        const year = String(raw.year || new Date().getFullYear());
        const id = raw.id || `IREP-${year}-${month}`;
        const rec = { ...raw, id, month, year };
        const existingIdx = db.inspectionReports!.findIndex(
          (r) => r.id === id || (r.month === month && r.year === year)
        );
        if (existingIdx !== -1) db.inspectionReports![existingIdx] = rec;
        else db.inspectionReports!.unshift(rec);
        repCount++;
      });
    }

    const total = dirCount + planCount + inspCount + selfCount + repCount + reqCount + staffSelfCount;
    if (total === 0) {
      res.status(400).json({ success: false, message: 'ឯកសារ JSON មិនមានទិន្នន័យក្រុមបច្ចេកទេស និងអធិការកិច្ចទេ!' });
      return;
    }

    saveDb(db);
    res.json({
      success: true,
      counts: {
        directives: dirCount,
        selfEvaluations: selfCount,
        plans: planCount,
        inspections: inspCount,
        reports: repCount,
        requests: reqCount,
        staffSelfInspections: staffSelfCount,
      },
      message: `បាននាំចូលទិន្នន័យជោគជ័យ (លិខិតបង្គាប់ការ ${dirCount}, ស្វ័យវាយតម្លៃគណៈគ្រប់គ្រង ${selfCount}, ផែនការ ${planCount}, ឧបករណ៍ ៨៩ សូចនាករ ${inspCount}, របាយការណ៍ ${repCount}, សំណើអធិការកិច្ច ${reqCount}, ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន ${staffSelfCount})!`,
    });
  });

  // ---------------- RESOURCE REQUESTS (v6: Admin delete) ----------------
  app.get('/api/requests', (_req, res) => {
    const db = loadDb();
    res.json({ success: true, items: db.resourceRequests });
  });

  app.post('/api/requests', (req, res) => {
    const db = loadDb();
    const { reqType, requesterName, itemName, amountQty, purpose } = req.body || {};
    const rec = {
      id: `REQ-${Date.now()}`,
      createdAt: getNowDateTime(),
      reqType: (reqType === 'BUDGET' || reqType === 'ថវិកា' ? 'ថវិកា' : 'សម្ភារៈ') as 'ថវិកា' | 'សម្ភារៈ',
      requesterName: requesterName || 'បុគ្គលិក',
      itemName: itemName || '',
      amountQty: amountQty || '',
      purpose: purpose || '',
      recipientName: 'គណៈគ្រប់គ្រង / ហេរញ្ញិក',
      status: 'PENDING' as const,
    };
    db.resourceRequests.unshift(rec);
    db.notifications.unshift({
      id: `NOTIF-${Date.now()}`,
      createdAt: getNowDateTime(),
      targetUser: 'ADMIN',
      title: `📦 សំណើសុំ${rec.reqType}ពី ${rec.requesterName}`,
      message: `${rec.reqType === 'សម្ភារៈ' ? `${rec.itemName} (${rec.amountQty})` : rec.amountQty} — ${rec.purpose}`,
      type: 'REQUEST',
      refId: rec.id,
      readBy: [],
    });
    saveDb(db);
    res.json({ success: true, message: 'បានបញ្ជូនសំណើសុំជោគជ័យ!', item: rec });
  });

  app.post('/api/requests/:id/action', (req, res) => {
    const db = loadDb();
    const { action, approver, rejectReason } = req.body || {};
    const rec = db.resourceRequests.find((r) => r.id === req.params.id);
    if (!rec) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញសំណើសុំ!' });
      return;
    }
    rec.status = action === 'APPROVED' ? 'APPROVED' : 'REJECTED';
    rec.approver = approver || 'Admin';
    rec.actionTime = getNowDateTime();
    rec.rejectReason = action === 'REJECTED' ? rejectReason || '' : '';
    saveDb(db);
    res.json({ success: true, message: 'បានធ្វើបច្ចុប្បន្នភាពសំណើសុំ!', item: rec });
  });

  app.delete('/api/requests/:id', (req, res) => {
    const db = loadDb();
    db.resourceRequests = db.resourceRequests.filter((r) => r.id !== req.params.id);
    saveDb(db);
    res.json({ success: true, message: 'បានលុបប្រវត្តិស្នើសុំជោគជ័យ!' });
  });

  app.post('/api/requests/import', (req, res) => {
    const { isAdmin, rows, mode = 'replace' } = req.body || {};
    if (!isAdmin) {
      res.status(403).json({ success: false, message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចនាំចូលសំណើ Excel!' });
      return;
    }
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ success: false, message: 'មិនមានទិន្នន័យសំណើក្នុងឯកសារ Excel ទេ!' });
      return;
    }
    const db = loadDb();
    if (mode !== 'merge') db.resourceRequests = [];
    const pick = (r: Record<string, any>, keys: string[]) => {
      for (const k of keys) {
        if (r[k] !== undefined && String(r[k]).trim() !== '') return String(r[k]).trim();
      }
      return '';
    };
    let count = 0;
    rows.forEach((raw: any, i: number) => {
      const requesterName = cleanKhmerText(pick(raw, ['requesterName', 'អ្នកស្នើ', 'អ្នកស្នើសុំ', 'ឈ្មោះ']));
      const itemName = cleanKhmerText(pick(raw, ['itemName', 'សម្ភារៈ', 'មុខទំនិញ', 'បរិយាយ']));
      const amountQty = cleanKhmerText(pick(raw, ['amountQty', 'បរិមាណ', 'ទឹកប្រាក់', 'ចំនួន']));
      const purpose = cleanKhmerText(pick(raw, ['purpose', 'គោលបំណង']));
      if (!requesterName && !itemName && !amountQty) return;
      const reqTypeRaw = cleanKhmerText(pick(raw, ['reqType', 'ប្រភេទ']));
      const reqType: 'ថវិកា' | 'សម្ភារៈ' = reqTypeRaw.includes('ថវិកា') || reqTypeRaw === 'BUDGET' ? 'ថវិកា' : 'សម្ភារៈ';
      const statusRaw = pick(raw, ['status', 'ស្ថានភាព']).toUpperCase();
      const status: 'PENDING' | 'APPROVED' | 'REJECTED' =
        statusRaw === 'APPROVED' || statusRaw.includes('អនុម័ត')
          ? 'APPROVED'
          : statusRaw === 'REJECTED' || statusRaw.includes('បដិសេធ')
            ? 'REJECTED'
            : 'PENDING';
      db.resourceRequests.unshift({
        id: `REQ-XL-${Date.now()}-${i}`,
        createdAt: pick(raw, ['createdAt', 'កាលបរិច្ឆេទ', 'ថ្ងៃស្នើ']) || getNowDateTime(),
        reqType,
        requesterName: requesterName || 'បុគ្គលិក',
        itemName,
        amountQty,
        purpose,
        recipientName: cleanKhmerText(pick(raw, ['recipientName', 'អ្នកទទួល'])) || 'គណៈគ្រប់គ្រង / ហេរញ្ញិក',
        status,
      });
      count++;
    });
    saveDb(db);
    res.json({ success: true, count, message: `បាននាំចូលសំណើសុំចំនួន ${count} កំណត់ត្រាពី Excel ជោគជ័យ!` });
  });

  // ---------------- STAFF REPORTS (v6: up to 3 images) ----------------
  app.get('/api/reports', (_req, res) => {
    const db = loadDb();
    res.json({ success: true, reports: db.staffReports });
  });

  app.post('/api/reports', (req, res) => {
    const db = loadDb();
    const {
      mode,
      reporterName,
      monthYear,
      reportDate,
      reportTime,
      duty,
      completedWork,
      challenges,
      solutions,
      challengeItems,
      solutionItems,
      nextPlan,
      targetMode,
      targets,
      images,
    } = req.body || {};
    const cleanImages = Array.isArray(images) ? images.slice(0, 3) : [];
    const resolvedTargetMode: 'ALL' | 'CUSTOM' = targetMode === 'CUSTOM' ? 'CUSTOM' : 'ALL';
    const resolvedTargets = Array.isArray(targets)
      ? targets.map((t: any) => String(t).trim()).filter(Boolean)
      : [];

    const rec: StaffReport = {
      id: `REP-${Date.now()}`,
      createdAt: getNowDateTime(),
      mode: mode === 'REALTIME' ? 'REALTIME' : 'MONTHLY',
      reporterName: reporterName || '',
      monthYear: monthYear || '',
      reportDate: reportDate || '',
      reportTime: reportTime || '',
      duty: duty || '',
      completedWork: completedWork || '',
      challenges: challenges || '',
      solutions: solutions || '',
      challengeItems: Array.isArray(challengeItems) ? challengeItems : undefined,
      solutionItems: Array.isArray(solutionItems) ? solutionItems : undefined,
      nextPlan: nextPlan || '',
      targetMode: resolvedTargetMode,
      targets: resolvedTargets,
      images: cleanImages,
    };
    db.staffReports.unshift(rec);

    const modeTitle = rec.mode === 'REALTIME' ? 'របាយការណ៍ប្រចាំថ្ងៃ' : `របាយការណ៍ (${rec.monthYear})`;
    const summaryMsg = `${rec.reporterName}${rec.duty ? ` (${rec.duty})` : ''}៖ ${(rec.completedWork || '').slice(0, 140)}`;
    if (resolvedTargetMode === 'ALL') {
      db.notifications.unshift({
        id: `NOTIF-${Date.now()}`,
        createdAt: getNowDateTime(),
        targetUser: 'ALL',
        title: `📑 ${modeTitle}`,
        message: summaryMsg,
        type: 'INFO',
        refId: rec.id,
        isAnnouncement: true,
        senderName: rec.reporterName,
        readBy: [],
      });
    } else if (resolvedTargets.length > 0) {
      resolvedTargets.forEach((tName, idx) => {
        db.notifications.unshift({
          id: `NOTIF-${Date.now()}-${idx}`,
          createdAt: getNowDateTime(),
          targetUser: tName,
          title: `📑 ${modeTitle} (ផ្ញើផ្ទាល់)`,
          message: summaryMsg,
          type: 'INFO',
          refId: rec.id,
          senderName: rec.reporterName,
          readBy: [],
        });
      });
    }

    saveDb(db);
    res.json({ success: true, message: 'បានរក្សាទុករបាយការណ៍ជោគជ័យ!', report: rec });
  });

  app.delete('/api/reports/:id', (req, res) => {
    const db = loadDb();
    db.staffReports = db.staffReports.filter((r) => r.id !== req.params.id);
    saveDb(db);
    res.json({ success: true, message: 'បានលុបរបាយការណ៍!' });
  });

  // ---------------- SUGGESTIONS (v6: read, reply, admin delete suggestion & reply) ----------------
  app.get('/api/suggestions', (_req, res) => {
    const db = loadDb();
    res.json({ success: true, suggestions: db.suggestions });
  });

  app.post('/api/suggestions', (req, res) => {
    const db = loadDb();
    const { senderName, category, title, content, isAnonymous, targetMode, targets } = req.body || {};
    const resolvedTargetMode: 'ALL' | 'CUSTOM' = targetMode === 'ALL' ? 'ALL' : 'CUSTOM';
    const resolvedTargets = Array.isArray(targets)
      ? targets.map((t: any) => String(t).trim()).filter(Boolean)
      : [];

    const rec: SuggestionRecord = {
      id: `SUG-${Date.now()}`,
      createdAt: getNowDateTime(),
      senderName: isAnonymous ? 'សម្ងាត់ (អនាមិក)' : senderName || 'បុគ្គលិក',
      category: category || 'ទូទៅ',
      title: title || '',
      content: content || '',
      isAnonymous: Boolean(isAnonymous),
      targetMode: resolvedTargetMode,
      targets: resolvedTargets,
      readBy: [],
      replies: [],
    };
    db.suggestions.unshift(rec);

    if (resolvedTargetMode === 'ALL') {
      db.notifications.unshift({
        id: `NOTIF-${Date.now()}`,
        createdAt: getNowDateTime(),
        targetUser: 'ALL',
        title: `💡 សំណូមពរសាធារណៈ៖ ${rec.title}`,
        message: `${rec.senderName} (${rec.category}) — ${rec.content.slice(0, 140)}`,
        type: 'SUGGESTION',
        refId: rec.id,
        isAnnouncement: true,
        senderName: rec.senderName,
        readBy: [],
      });
    } else if (resolvedTargets.length > 0) {
      resolvedTargets.forEach((tName, idx) => {
        db.notifications.unshift({
          id: `NOTIF-${Date.now()}-${idx}`,
          createdAt: getNowDateTime(),
          targetUser: tName,
          title: `💡 សំណូមពរថ្មី៖ ${rec.title}`,
          message: `${rec.senderName} (${rec.category}) — ${rec.content.slice(0, 140)}`,
          type: 'SUGGESTION',
          refId: rec.id,
          senderName: rec.senderName,
          readBy: [],
        });
      });
    } else {
      db.notifications.unshift({
        id: `NOTIF-${Date.now()}`,
        createdAt: getNowDateTime(),
        targetUser: 'ADMIN',
        title: `💡 សំណូមពរថ្មី៖ ${rec.title}`,
        message: `${rec.senderName} — ${rec.category}`,
        type: 'SUGGESTION',
        refId: rec.id,
        senderName: rec.senderName,
        readBy: [],
      });
    }
    saveDb(db);
    res.json({ success: true, message: 'បានផ្ញើសំណូមពរជោគជ័យ!', suggestion: rec });
  });

  app.post('/api/suggestions/:id/read', (req, res) => {
    const db = loadDb();
    const { userName } = req.body || {};
    const rec = db.suggestions.find((s) => s.id === req.params.id);
    if (!rec) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញសំណូមពរ!' });
      return;
    }
    if (userName && !rec.readBy.includes(userName)) {
      rec.readBy.push(userName);
      saveDb(db);
    }
    res.json({ success: true, suggestion: rec });
  });

  app.post('/api/suggestions/:id/reply', (req, res) => {
    const db = loadDb();
    const { author, authorRole, message } = req.body || {};
    const rec = db.suggestions.find((s) => s.id === req.params.id);
    if (!rec) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញសំណូមពរ!' });
      return;
    }
    const reply = {
      id: `SREP-${Date.now()}`,
      author: author || 'Admin',
      authorRole: authorRole || 'គណៈគ្រប់គ្រង',
      message: message || '',
      createdAt: getNowDateTime(),
    };
    rec.replies.push(reply);
    if (author && !rec.readBy.includes(author)) rec.readBy.push(author);

    if (!rec.isAnonymous && rec.senderName) {
      db.notifications.unshift({
        id: `NOTIF-${Date.now()}`,
        createdAt: getNowDateTime(),
        targetUser: rec.senderName,
        title: `💬 មានការឆ្លើយតបសំណូមពរ៖ ${rec.title}`,
        message: `${reply.author}: ${reply.message}`,
        type: 'SUGGESTION',
        refId: rec.id,
        readBy: [],
      });
    }
    saveDb(db);
    res.json({ success: true, message: 'បានឆ្លើយតបសំណូមពរជោគជ័យ!', suggestion: rec });
  });

  app.delete('/api/suggestions/:id', (req, res) => {
    const db = loadDb();
    db.suggestions = db.suggestions.filter((s) => s.id !== req.params.id);
    saveDb(db);
    res.json({ success: true, message: 'បានលុបសំណូមពរជោគជ័យ!' });
  });

  app.delete('/api/suggestions/:id/replies/:replyId', (req, res) => {
    const db = loadDb();
    const rec = db.suggestions.find((s) => s.id === req.params.id);
    if (rec) {
      rec.replies = rec.replies.filter((r) => r.id !== req.params.replyId);
      saveDb(db);
    }
    res.json({ success: true, message: 'បានលុបការឆ្លើយតបសំណូមពរ!' });
  });

  app.post('/api/suggestions/import', (req, res) => {
    const { isAdmin, rows, mode = 'replace' } = req.body || {};
    if (!isAdmin) {
      res.status(403).json({ success: false, message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចនាំចូលសំណូមពរ Excel!' });
      return;
    }
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ success: false, message: 'មិនមានទិន្នន័យសំណូមពរក្នុងឯកសារ Excel ទេ!' });
      return;
    }
    const db = loadDb();
    if (mode !== 'merge') db.suggestions = [];
    const pick = (r: Record<string, any>, keys: string[]) => {
      for (const k of keys) {
        if (r[k] !== undefined && String(r[k]).trim() !== '') return String(r[k]).trim();
      }
      return '';
    };
    let count = 0;
    rows.forEach((raw: any, i: number) => {
      const title = cleanKhmerText(pick(raw, ['title', 'ប្រធានបទ', 'ចំណងជើង']));
      const content = cleanKhmerText(pick(raw, ['content', 'ខ្លឹមសារ', 'មតិយោបល់']));
      if (!title && !content) return;
      db.suggestions.unshift({
        id: `SUG-XL-${Date.now()}-${i}`,
        createdAt: pick(raw, ['createdAt', 'កាលបរិច្ឆេទ']) || getNowDateTime(),
        senderName: cleanKhmerText(pick(raw, ['senderName', 'អ្នកផ្ញើ', 'ឈ្មោះ'])) || 'បុគ្គលិក',
        category: cleanKhmerText(pick(raw, ['category', 'ផ្នែក', 'ប្រភេទ'])) || 'ទូទៅ',
        title: title || 'សំណូមពរពី Excel',
        content,
        isAnonymous: false,
        readBy: [],
        replies: [],
      });
      count++;
    });
    saveDb(db);
    res.json({ success: true, count, message: `បាននាំចូលសំណូមពរចំនួន ${count} កំណត់ត្រាពី Excel ជោគជ័យ!` });
  });

  // ---------------- NOTIFICATIONS ----------------
  app.post('/api/notifications/broadcast', (req, res) => {
    const db = loadDb();
    const { targetUser, targets, title, message, isAnnouncement, senderName, type } = req.body || {};
    if (!title && !message) {
      res.status(400).json({ success: false, message: 'សូមបញ្ចូលចំណងជើង ឬខ្លឹមសារជូនដំណឹង!' });
      return;
    }

    const notifType = (['INFO', 'LEAVE', 'REQUEST', 'SUGGESTION', 'MEETING', 'ALERT'].includes(type)
      ? type
      : isAnnouncement
        ? 'ALERT'
        : 'INFO') as 'INFO' | 'LEAVE' | 'REQUEST' | 'SUGGESTION' | 'MEETING' | 'ALERT';

    if (Array.isArray(targets) && targets.length > 0) {
      const cleanTargets = Array.from(
        new Set(targets.map((t: any) => String(t).trim()).filter(Boolean))
      );
      cleanTargets.forEach((tName, idx) => {
        db.notifications.unshift({
          id: `NOTIF-${Date.now()}-${idx}`,
          createdAt: getNowDateTime(),
          targetUser: tName,
          title: title || 'ព័ត៌មានផ្ញើផ្ទាល់ពីរដ្ឋបាល',
          message: message || '',
          type: notifType,
          isAnnouncement: false,
          senderName: senderName || 'Admin',
          readBy: [],
        });
      });
      saveDb(db);
      res.json({
        success: true,
        message: `បានផ្ញើព័ត៌មានទៅកាន់បុគ្គលិកចំនួន ${cleanTargets.length} នាក់ជោគជ័យ!`,
      });
      return;
    }

    const finalTarget = targetUser || 'ALL';
    db.notifications.unshift({
      id: `NOTIF-${Date.now()}`,
      createdAt: getNowDateTime(),
      targetUser: finalTarget,
      title: title || 'សេចក្ដីប្រកាសព័ត៌មាន',
      message: message || '',
      type: notifType,
      isAnnouncement: isAnnouncement !== undefined ? Boolean(isAnnouncement) : finalTarget === 'ALL',
      senderName: senderName || 'Admin',
      readBy: [],
    });
    saveDb(db);
    res.json({ success: true, message: 'បានផ្ញើសេចក្ដីប្រកាស/ជូនដំណឹងជោគជ័យ!' });
  });

  app.post('/api/notifications/read-all', (req, res) => {
    const db = loadDb();
    const { userName, isAdmin } = req.body || {};
    if (!userName) {
      res.json({ success: true });
      return;
    }
    const isLeader = isLeadershipUser(db, userName);
    db.notifications.forEach((n) => {
      const visible =
        n.targetUser === 'ALL' ||
        (isLeader && n.targetUser === 'LEADERSHIP') ||
        (Boolean(isAdmin) && n.targetUser === 'ADMIN') ||
        normalizeName(n.targetUser) === normalizeName(userName);
      if (visible && !n.readBy.includes(userName)) {
        n.readBy.push(userName);
      }
    });
    saveDb(db);
    res.json({ success: true, message: 'បានសម្គាល់ថាអានទាំងអស់រួចរាល់!' });
  });

  app.post('/api/notifications/:id/read', (req, res) => {
    const db = loadDb();
    const { userName } = req.body || {};
    const item = db.notifications.find((n) => n.id === req.params.id);
    if (item && userName && !item.readBy.includes(userName)) {
      item.readBy.push(userName);
      saveDb(db);
    }
    res.json({ success: true });
  });

  // Auto-dispatch Web Push Lock Screen notifications whenever new notifications are persisted
  const dispatchedPushIds = new Set<string>();
  let pushIdsSeeded = false;
  const seedDispatchedPushIds = (db: import('./src/types').DatabaseSchema) => {
    if (pushIdsSeeded) return;
    pushIdsSeeded = true;
    for (const n of db.notifications || []) {
      if (n?.id) dispatchedPushIds.add(n.id);
    }
  };
  registerOnDbSavedListener((savedDb) => {
    if (!pushIdsSeeded) {
      seedDispatchedPushIds(savedDb);
      return;
    }
    const recent = (savedDb.notifications || []).slice(0, 30);
    for (const n of recent) {
      if (!n?.id || dispatchedPushIds.has(n.id)) continue;
      dispatchedPushIds.add(n.id);
      sendWebPushToRecipients({
        targetUser: n.targetUser || 'ALL',
        title: n.title || 'វិទ្យាល័យ ស្រែណូយ',
        body: n.message || '',
        tag: n.id,
        type: n.type || 'INFO',
        url: '/',
        staffList: savedDb.employees,
      }).catch(() => {});
    }
    if (dispatchedPushIds.size > 1000) {
      const keep = new Set((savedDb.notifications || []).slice(0, 200).map((n) => n.id));
      dispatchedPushIds.clear();
      keep.forEach((id) => dispatchedPushIds.add(id));
    }
  });

  // Web Push API endpoints (Lock Screen notifications on Mobile & Desktop)
  app.get('/api/push/vapid-public-key', (_req, res) => {
    try {
      const publicKey = getVapidPublicKey();
      res.json({ success: true, publicKey });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'VAPID error' });
    }
  });

  app.post('/api/push/subscribe', (req, res) => {
    const { userName, isAdmin, duty, deviceInfo, subscription } = req.body || {};
    if (
      !userName ||
      !subscription?.endpoint ||
      !subscription?.keys?.p256dh ||
      !subscription?.keys?.auth
    ) {
      res.status(400).json({ success: false, message: 'ទិន្នន័យការជាវ Push Notification មិនត្រឹមត្រូវ!' });
      return;
    }
    const result = savePushSubscription({
      endpoint: String(subscription.endpoint),
      keys: {
        p256dh: String(subscription.keys.p256dh),
        auth: String(subscription.keys.auth),
      },
      userName: String(userName).trim(),
      isAdmin: Boolean(isAdmin),
      duty: String(duty || '').trim(),
      deviceInfo: String(deviceInfo || '').trim(),
      updatedAt: getNowDateTime(),
    });
    res.json({
      success: true,
      message: 'បានភ្ជាប់ការជូនដំណឹង Lock Screen ជោគជ័យ!',
      ...result,
    });
  });

  app.post('/api/push/unsubscribe', (req, res) => {
    const { endpoint } = req.body || {};
    if (endpoint) {
      removePushSubscription(String(endpoint));
    }
    res.json({ success: true, message: 'បានផ្ដាច់ការជូនដំណឹង Lock Screen រួចរាល់!' });
  });

  app.post('/api/push/test', async (req, res) => {
    const { userName, delaySeconds } = req.body || {};
    if (!userName) {
      res.status(400).json({ success: false, message: 'ខ្វះឈ្មោះគណនី!' });
      return;
    }
    const cleanUser = String(userName).trim();
    const count = getPushSubscriptionCountForUser(cleanUser);
    const delay = Math.max(0, Math.min(15, Number(delaySeconds) || 0));

    if (count === 0) {
      res.json({ success: true, sent: 0, message: 'ប្រើការជូនដំណឹងលើឧបករណ៍ផ្ទាល់' });
      return;
    }

    const sendNow = () =>
      sendWebPushToUser({
        userName: cleanUser,
        title: '🔔 សាកល្បងជូនដំណឹង Lock Screen — វិទ្យាល័យ ស្រែណូយ',
        body: `សួស្ដី ${cleanUser}! ការជូនដំណឹងពេល Lock Screen កំពុងដំណើរការបានត្រឹមត្រូវ (${getNowHHMMSS().slice(0, 5)})។`,
        tag: `sraenoy-test-${Date.now()}`,
        type: 'INFO',
        url: '/',
      });

    if (delay > 0) {
      setTimeout(() => {
        sendNow().catch(() => {});
      }, delay * 1000);
      res.json({
        success: true,
        sent: count,
        scheduledSeconds: delay,
        message: `បានកំណត់ផ្ញើសារជូនដំណឹងសាកល្បងក្នុង ${delay} វិនាទី`,
      });
      return;
    }

    const delivery = await sendNow();
    res.json({
      success: true,
      sent: delivery.sent,
      failed: delivery.failed,
      message: 'បានផ្ញើសារជូនដំណឹងសាកល្បងជោគជ័យ!',
    });
  });

  app.delete('/api/notifications/:id', (req, res) => {
    const db = loadDb();
    db.notifications = db.notifications.filter((n) => n.id !== req.params.id);
    saveDb(db);
    res.json({ success: true, message: 'បានលុបសេចក្ដីប្រកាស/ជូនដំណឹង!' });
  });

  const sanitizeRolePermissionSettings = (rawRoles: unknown, rawPerms: unknown) => {
    const assignableIds = new Set(ASSIGNABLE_SYSTEM_FEATURES.map((f) => f.id));
    let cleanCustomRoles: string[] | undefined;
    if (Array.isArray(rawRoles)) {
      const seen = new Set<string>();
      cleanCustomRoles = [];
      for (const item of rawRoles.slice(0, 100)) {
        const clean = normalizeRoleName(String(item || '')).slice(0, 120);
        if (!clean || clean === 'ផ្សេងៗ' || seen.has(clean)) continue;
        seen.add(clean);
        cleanCustomRoles.push(clean);
      }
    }
    let cleanRolePerms: Record<string, string[]> | undefined;
    if (rawPerms && typeof rawPerms === 'object' && !Array.isArray(rawPerms)) {
      cleanRolePerms = {};
      for (const [k, v] of Object.entries(rawPerms as Record<string, unknown>).slice(0, 150)) {
        const roleKey = normalizeRoleName(k).slice(0, 120);
        if (!roleKey || roleKey === 'ផ្សេងៗ' || !Array.isArray(v)) continue;
        cleanRolePerms[roleKey] = Array.from(
          new Set(v.map((id) => String(id || '').trim()).filter((id) => assignableIds.has(id)))
        );
      }
    }
    return { cleanCustomRoles, cleanRolePerms };
  };

  // ---------------- SETTINGS ----------------
  app.post('/api/settings', (req, res) => {
    const db = loadDb();
    const tokenPayload = verifyAuthSessionToken(resolveSessionTokenFromRequest(req));
    const headerActor = tokenPayload?.userName || decodeHeaderActor(req.headers['x-actor-name']);
    const isRootAdmin = Boolean(tokenPayload?.isAdmin) || normalizeName(headerActor) === 'admin';
    const actorSession = headerActor ? buildUserSession(db, headerActor, isRootAdmin) : null;
    if (!actorSession?.isAdmin) {
      res.status(403).json({
        success: false,
        message: 'មានតែអ្នកគ្រប់គ្រង (Admin) ប៉ុណ្ណោះដែលអាចកែប្រែការកំណត់ប្រព័ន្ធបាន!',
      });
      return;
    }

    const body = req.body || {};
    const {
      holidays,
      leaveSettings,
      masterPass,
      orgInfo,
      telegramToken: _ignoredToken,
      customAdditionalRoles,
      additionalRolePermissions,
      ...restSettings
    } = body;

    if (typeof restSettings.telegramWebhookUrl === 'string' && restSettings.telegramWebhookUrl.trim()) {
      const check = validateOutboundWebhookUrl(restSettings.telegramWebhookUrl);
      if (!check.valid) {
        res.status(400).json({ success: false, message: check.reason || 'តំណ Telegram Webhook មិនត្រឹមត្រូវ!' });
        return;
      }
      restSettings.telegramWebhookUrl = check.url;
    }

    const { cleanCustomRoles, cleanRolePerms } = sanitizeRolePermissionSettings(
      customAdditionalRoles,
      additionalRolePermissions
    );

    db.settings = {
      ...db.settings,
      ...restSettings,
      ...(cleanCustomRoles !== undefined ? { customAdditionalRoles: cleanCustomRoles } : {}),
      ...(cleanRolePerms !== undefined ? { additionalRolePermissions: cleanRolePerms } : {}),
      globalDailySchedules: restSettings.globalDailySchedules
        ? { ...(db.settings.globalDailySchedules || {}), ...restSettings.globalDailySchedules }
        : db.settings.globalDailySchedules,
      masterPass: masterPass && String(masterPass).trim() ? String(masterPass).trim() : db.settings.masterPass,
      orgInfo: orgInfo ? { ...db.settings.orgInfo, ...orgInfo } : db.settings.orgInfo,
    };

    if (Array.isArray(holidays)) {
      db.holidays = Array.from(new Set(holidays.map((h: any) => String(h).trim()).filter(Boolean))).sort();
    }
    if (leaveSettings && typeof leaveSettings === 'object') {
      db.leaveSettings = { ...db.leaveSettings, ...leaveSettings };
    }

    saveDb(db);
    const { masterPass: _mp, telegramToken: _tt, ...safeSettings } = db.settings;
    res.json({
      success: true,
      message: 'បានរក្សាទុកការកំណត់ប្រព័ន្ធជោគជ័យ!',
      settings: safeSettings,
      holidays: db.holidays,
      leaveSettings: db.leaveSettings,
    });
  });

  app.post('/api/settings/role-permissions', (req, res) => {
    const db = loadDb();
    const tokenPayload = verifyAuthSessionToken(resolveSessionTokenFromRequest(req));
    const headerActor = tokenPayload?.userName || decodeHeaderActor(req.headers['x-actor-name']);
    const isRootAdmin = Boolean(tokenPayload?.isAdmin) || normalizeName(headerActor) === 'admin';
    const actorSession = headerActor ? buildUserSession(db, headerActor, isRootAdmin) : null;
    if (!actorSession?.isAdmin) {
      res.status(403).json({
        success: false,
        message: 'មានតែអ្នកគ្រប់គ្រង (Admin) ប៉ុណ្ណោះដែលអាចកំណត់តួនាទីបន្ថែម និងសិទ្ធិមុខងារបាន!',
      });
      return;
    }

    const body = req.body || {};
    const { cleanCustomRoles, cleanRolePerms } = sanitizeRolePermissionSettings(
      body.customAdditionalRoles,
      body.additionalRolePermissions
    );

    db.settings = {
      ...db.settings,
      ...(cleanCustomRoles !== undefined ? { customAdditionalRoles: cleanCustomRoles } : {}),
      ...(cleanRolePerms !== undefined ? { additionalRolePermissions: cleanRolePerms } : {}),
    };
    saveDb(db);
    const { masterPass: _mp, telegramToken: _tt, ...safeSettings } = db.settings;
    res.json({
      success: true,
      message: 'បានរក្សាទុកការកំណត់តួនាទីបន្ថែម និងសិទ្ធិមុខងារជោគជ័យ!',
      settings: safeSettings,
    });
  });

  app.post('/api/settings/telegram-test', async (req, res) => {
    const db = loadDb();
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);
    const isRootAdmin = normalizeName(headerActor) === 'admin';
    const session = headerActor ? buildUserSession(db, headerActor, isRootAdmin) : null;
    if (!session?.isAdmin) {
      res.status(403).json({
        success: false,
        message: 'មានតែអ្នកគ្រប់គ្រង (Admin) ប៉ុណ្ណោះដែលអាចសាកល្បង Telegram Webhook បាន!',
      });
      return;
    }

    const webhookUrl = typeof req.body?.webhookUrl === 'string' ? req.body.webhookUrl.trim() : undefined;
    const chatId = typeof req.body?.chatId === 'string' ? req.body.chatId.trim() : undefined;
    const orgTitle = escapeTelegramHtml(db.settings.orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ');
    const actorHtml = escapeTelegramHtml(headerActor);
    const textHtml =
      `✅ <b>សារសាកល្បងជូនដំណឹង Telegram Webhook</b>\n` +
      `🏛️ អង្គភាព៖ ${orgTitle}\n` +
      `👤 សាកល្បងដោយ៖ ${actorHtml}\n` +
      `🕒 ពេលវេលា៖ ${getNowDateTime()}\n` +
      `📌 ប្រព័ន្ធបានភ្ជាប់ Webhook ជោគជ័យសម្រាប់ជូនដំណឹងពេលចុះវត្តមានយឺត និងសំណើពាក្យសុំច្បាប់ថ្មី។`;

    const yearHeader = String(req.headers['x-academic-year'] || req.query.academicYear || '').trim();
    const result = await dispatchTelegramAdminAlert({
      event: 'TEST',
      textHtml,
      forceTest: true,
      overrideWebhookUrl: webhookUrl || undefined,
      overrideChatId: chatId || undefined,
      academicYear: yearHeader,
      data: {
        testedBy: headerActor,
        timestamp: getNowDateTime(),
      },
    });

    res.status(result.ok ? 200 : 400).json({
      success: result.ok,
      message: result.message,
      sentAt: result.sentAt,
    });
  });

  // ---------------- USAGE TRACKING (v6 Admin Only) ----------------
  app.get('/api/usage-logs', (_req, res) => {
    const db = loadDb();
    res.json({ success: true, logs: db.usageLogs });
  });

  app.post('/api/usage-logs', (req, res) => {
    const db = loadDb();
    const { userName, userRole, feature, action, durationSec, locationText, lat, lon, deviceInfo, screenSize } =
      req.body || {};
    if (!userName || !feature) {
      res.status(400).json({ success: false });
      return;
    }
    const log: UsageLogRecord = {
      id: `LOG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: `${getTodayYMD()} ${getNowHHMMSS()}`,
      userName,
      userRole: userRole || 'បុគ្គលិក',
      feature,
      action: action || `ចូលប្រើមុខងារ ${feature}`,
      durationSec: durationSec ?? 0,
      locationText: locationText || (lat != null && lon != null ? `${Number(lat).toFixed(4)}, ${Number(lon).toFixed(4)}` : 'មិនបានបើក GPS'),
      lat: lat ?? null,
      lon: lon ?? null,
      deviceInfo: deviceInfo || 'Web Browser',
      screenSize: screenSize || '',
    };
   db.usageLogs.unshift(log);
    if (db.usageLogs.length > 500) db.usageLogs = db.usageLogs.slice(0, 500);
    if (!process.env.VERCEL) {
      saveDb(db);
    }
    res.json({ success: true, log });
  });

  app.delete('/api/usage-logs', (_req, res) => {
    const db = loadDb();
    db.usageLogs = [];
    saveDb(db);
    res.json({ success: true, message: 'បានសម្អាតកំណត់ត្រាការប្រើប្រាស់!' });
  });

  // ---------------- AUDIT LOGS (ADMIN ONLY) ----------------
  app.get('/api/audit-logs', (req, res) => {
    const db = loadDb();
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);
    const queryUser = String(req.query.userName || '').trim().slice(0, 120);
    const candidateUser = headerActor || queryUser;

    if (!candidateUser) {
      res.status(403).json({
        success: false,
        message: 'មានតែអ្នកគ្រប់គ្រង (Admin) ប៉ុណ្ណោះដែលអាចមើលប្រវត្តិសកម្មភាពប្រព័ន្ធបាន!',
      });
      return;
    }

    const isRootAdmin = normalizeName(candidateUser) === 'admin';
    const session = buildUserSession(db, candidateUser, isRootAdmin);
    if (!session.isAdmin) {
      res.status(403).json({
        success: false,
        message: 'គណនីនេះមិនមានសិទ្ធិមើលប្រវត្តិសកម្មភាព (Audit Logs) ទេ!',
      });
      return;
    }

    const allLogs = Array.isArray(db.operationLogs) ? db.operationLogs : [];
    const todayYmd = getTodayYMD();

    const search = String(req.query.search || '').trim().toLowerCase();
    const moduleFilter = String(req.query.module || '').trim();
    const methodFilter = String(req.query.method || '').trim().toUpperCase();
    const actorFilter = String(req.query.actor || '').trim();
    const dateFrom = String(req.query.dateFrom || '').trim();
    const dateTo = String(req.query.dateTo || '').trim();
    const rawLimit = Number(req.query.limit || 500);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.floor(rawLimit), 1), 2000) : 500;

    const moduleSet = new Set<string>();
    const actorSet = new Set<string>();
    let todayCount = 0;
    let createCount = 0;
    let updateCount = 0;
    let deleteCount = 0;

    for (const entry of allLogs) {
      if (entry.module) moduleSet.add(entry.module);
      if (entry.actor) actorSet.add(entry.actor);
      const entryDate = String(entry.timestamp || '').slice(0, 10);
      if (entryDate === todayYmd) todayCount++;
      const m = String(entry.method || '').toUpperCase();
      if (m === 'DELETE') deleteCount++;
      else if (m === 'PUT' || m === 'PATCH') updateCount++;
      else createCount++;
    }

    const filtered = allLogs.filter((entry) => {
      if (moduleFilter && moduleFilter !== 'ALL' && entry.module !== moduleFilter) return false;
      if (actorFilter && actorFilter !== 'ALL' && entry.actor !== actorFilter) return false;
      if (methodFilter && methodFilter !== 'ALL') {
        const em = String(entry.method || '').toUpperCase();
        if (methodFilter === 'UPDATE') {
          if (em !== 'PUT' && em !== 'PATCH') return false;
        } else if (em !== methodFilter) {
          return false;
        }
      }
      const entryDate = String(entry.timestamp || '').slice(0, 10);
      if (dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(dateFrom) && entryDate < dateFrom) return false;
      if (dateTo && /^\d{4}-\d{2}-\d{2}$/.test(dateTo) && entryDate > dateTo) return false;
      if (search) {
        const hay = `${entry.actor || ''} ${entry.module || ''} ${entry.summary || ''} ${entry.path || ''} ${entry.timestamp || ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    res.json({
      success: true,
      total: allLogs.length,
      filteredTotal: filtered.length,
      logs: filtered.slice(0, limit),
      modules: Array.from(moduleSet).sort((a, b) => a.localeCompare(b, 'km')),
      actors: Array.from(actorSet).sort((a, b) => a.localeCompare(b, 'km')),
      stats: {
        totalCount: allLogs.length,
        todayCount,
        createCount,
        updateCount,
        deleteCount,
        uniqueActorsCount: actorSet.size,
      },
    });
  });

  // ---------------- OFFICIAL ATTENDANCE REPORTS (DAILY / WEEKLY / MONTHLY & DETAILED) ----------------
  const KH_DIGITS_SRV = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
  const KH_MONTHS_SRV = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];
  const KH_DAYS_SRV = ['អាទិត្យ', 'ចន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍'];

  function toKhNumSrv(v: string | number): string {
    return String(v).replace(/\d/g, (d) => KH_DIGITS_SRV[Number(d)] ?? d);
  }

  function formatDateKhFull(ymd: string): string {
    const d = new Date(`${ymd}T12:00:00`);
    if (Number.isNaN(d.getTime())) return ymd;
    return `ថ្ងៃ${KH_DAYS_SRV[d.getDay()]} ទី${toKhNumSrv(String(d.getDate()).padStart(2, '0'))} ខែ${KH_MONTHS_SRV[d.getMonth()]} ឆ្នាំ${toKhNumSrv(d.getFullYear())}`;
  }

  function formatDateKhShort(ymd: string): string {
    const parts = ymd.split('-').map((n) => parseInt(n, 10));
    if (parts.length !== 3 || parts.some(Number.isNaN)) return ymd;
    const [y, m, day] = parts;
    return `ថ្ងៃទី${toKhNumSrv(String(day).padStart(2, '0'))} ខែ${KH_MONTHS_SRV[m - 1] || m} ឆ្នាំ${toKhNumSrv(y)}`;
  }

  function enumerateYMD(startYMD: string, endYMD: string, maxDays = 62): string[] {
    if (!startYMD || !endYMD || startYMD > endYMD) return [];
    const out: string[] = [];
    const cur = new Date(`${startYMD}T12:00:00`);
    const end = new Date(`${endYMD}T12:00:00`);
    while (cur <= end && out.length < maxDays) {
      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, '0');
      const d = String(cur.getDate()).padStart(2, '0');
      out.push(`${y}-${m}-${d}`);
      cur.setDate(cur.getDate() + 1);
    }
    return out;
  }

  function evaluateEmployeeDay(db: ReturnType<typeof loadDb>, emp: (typeof db.employees)[number], ymd: string, todayYMD: string) {
    const dObj = new Date(`${ymd}T12:00:00`);
    const dow = String(Number.isNaN(dObj.getTime()) ? 1 : dObj.getDay());
    const globalRule = db.settings.globalDailySchedules?.[dow];
    const dayRule = emp.dailySchedules?.[dow] || globalRule;

    let isOff = false;
    let offReason = '';
    const holidayHit = (db.holidays || []).find((h) => h.startsWith(ymd));
    if (db.settings.effectiveStartDate && ymd < db.settings.effectiveStartDate) {
      isOff = true;
      offReason = 'មុនថ្ងៃចាប់ផ្ដើមអនុវត្ត';
    } else if (holidayHit) {
      isOff = true;
      offReason = holidayHit.includes('|') ? `បុណ្យជាតិ៖ ${holidayHit.split('|')[1]}` : 'ថ្ងៃឈប់សម្រាកបុណ្យជាតិ';
    } else if (
      emp.offDates &&
      emp.offDates
        .split(',')
        .map((s) => s.trim())
        .includes(ymd)
    ) {
      isOff = true;
      offReason = 'ថ្ងៃឈប់ផ្ទាល់ខ្លួន';
    } else if (dayRule?.isOff || (!dayRule && dow === '0')) {
      isOff = true;
      offReason = 'ថ្ងៃឈប់ប្រចាំសប្តាហ៍';
    }

    const morningSchedOff = isOff || Boolean(dayRule?.morningOff);
    const afternoonSchedOff = isOff || Boolean(dayRule?.afternoonOff);
    if (!isOff && morningSchedOff && afternoonSchedOff) {
      isOff = true;
      offReason = 'ថ្ងៃឈប់តាមកាលវិភាគ';
    }

    const leaveMatches = db.leaveHistory.filter((lv) => {
      if (lv.status !== 'APPROVED' || normalizeName(lv.employee) !== normalizeName(emp.nameKh)) return false;
      if (lv.returnDate && lv.returnDate > lv.startDate) {
        return ymd >= lv.startDate && ymd < lv.returnDate;
      }
      return ymd === lv.startDate;
    });
    const leaveMatch = leaveMatches[0] || null;

    const missionMatches = db.missions.filter(
      (ms) =>
        normalizeName(ms.employee) === normalizeName(emp.nameKh) &&
        ymd >= ms.fromDate &&
        ymd <= ms.toDate
    );
    const missionMatch = missionMatches[0] || null;

    let morningLeaveMatch: LeaveRecord | null = null;
    let afternoonLeaveMatch: LeaveRecord | null = null;
    for (const lv of leaveMatches) {
      const multiDay = Boolean(lv.returnDate && lv.returnDate > lv.startDate);
      const p = String(lv.sessionPeriod || '').trim();
      if (multiDay || !p || p === 'ពេញមួយថ្ងៃ') {
        if (!morningLeaveMatch) morningLeaveMatch = lv;
        if (!afternoonLeaveMatch) afternoonLeaveMatch = lv;
      } else if (p === 'ពេលព្រឹក') {
        if (!morningLeaveMatch) morningLeaveMatch = lv;
      } else if (p === 'ពេលរសៀល') {
        if (!afternoonLeaveMatch) afternoonLeaveMatch = lv;
      } else {
        if (!morningLeaveMatch) morningLeaveMatch = lv;
        if (!afternoonLeaveMatch) afternoonLeaveMatch = lv;
      }
    }

    let morningMissionMatch: MissionRecord | null = null;
    let afternoonMissionMatch: MissionRecord | null = null;
    for (const ms of missionMatches) {
      const multiDay = Boolean(ms.fromDate && ms.toDate && ms.fromDate !== ms.toDate);
      const p = String(ms.sessionPeriod || '').trim();
      if (multiDay || !p || p === 'ពេញមួយថ្ងៃ') {
        if (!morningMissionMatch) morningMissionMatch = ms;
        if (!afternoonMissionMatch) afternoonMissionMatch = ms;
      } else if (p === 'ពេលព្រឹក') {
        if (!morningMissionMatch) morningMissionMatch = ms;
      } else if (p === 'ពេលរសៀល') {
        if (!afternoonMissionMatch) afternoonMissionMatch = ms;
      } else {
        if (!morningMissionMatch) morningMissionMatch = ms;
        if (!afternoonMissionMatch) afternoonMissionMatch = ms;
      }
    }

    const realAtt = db.attendance.filter(
      (a) =>
        a.date === ymd &&
        normalizeName(a.employee) === normalizeName(emp.nameKh) &&
        a.status !== 'សុំច្បាប់' &&
        a.status !== 'បេសកកម្ម'
    );

    const lateGrace = Number(db.settings.lateGraceMinutes ?? 5);
    const earlyGrace = Number(db.settings.earlyOutGraceMinutes ?? 5);
    const ruleMIn = dayRule?.morningIn || emp.morningIn || '07:00';
    const ruleMOut = dayRule?.morningOut || emp.morningOut || '11:30';
    const ruleAIn = dayRule?.afternoonIn || emp.afternoonIn || '13:30';
    const ruleAOut = dayRule?.afternoonOut || emp.afternoonOut || '17:00';

    const lateLabels: string[] = [];
    const earlyLabels: string[] = [];
    const lateItems: typeof realAtt = [];
    const earlyItems: typeof realAtt = [];

    let mIn = '';
    let mOut = '';
    let aIn = '';
    let aOut = '';

    for (const a of realAtt) {
      const isEvent = a.session.includes('កម្មវិធី') || a.session.includes('ប្រជុំ');
      const isA = a.session === 'ពេលរសៀល' || a.session.includes('រសៀល') || a.session.includes('ល្ងាច');
      const isM = !isA && (a.session === 'ពេលព្រឹក' || a.session.includes('ព្រឹក') || !isEvent);
      const tShort = (a.time || '').slice(0, 5);
      const tMins = timeToMins(tShort);
      const shiftTag = isA ? 'រសៀល' : 'ព្រឹក';

      if (isM && a.type === 'ចូល' && (!mIn || tShort < mIn)) mIn = tShort;
      if (isM && a.type === 'ចេញ' && (!mOut || tShort > mOut)) mOut = tShort;
      if (isA && a.type === 'ចូល' && (!aIn || tShort < aIn)) aIn = tShort;
      if (isA && a.type === 'ចេញ' && (!aOut || tShort > aOut)) aOut = tShort;

      if (a.status.includes('យឺត')) {
        lateItems.push(a);
        lateLabels.push(`${shiftTag}: ${a.status}`);
      } else if (!isEvent && a.type === 'ចូល' && tShort) {
        const expectedIn = timeToMins(isA ? ruleAIn : ruleMIn);
        const diff = tMins - expectedIn;
        if (diff > lateGrace) {
          lateItems.push(a);
          lateLabels.push(`${shiftTag}: មកយឺត ${toKhNumSrv(diff)} នាទី`);
        }
      }

      if (a.status.includes('ចេញមុន')) {
        earlyItems.push(a);
        earlyLabels.push(`${shiftTag}: ${a.status}`);
      } else if (!isEvent && a.type === 'ចេញ' && tShort) {
        const expectedOut = timeToMins(isA ? ruleAOut : ruleMOut);
        const diff = expectedOut - tMins;
        if (diff > earlyGrace) {
          earlyItems.push(a);
          earlyLabels.push(`${shiftTag}: ចេញមុន ${toKhNumSrv(diff)} នាទី`);
        }
      }
    }

    const hasMorningAtt = Boolean(mIn || mOut);
    const hasAfternoonAtt = Boolean(aIn || aOut);
    const isPresent = realAtt.length > 0;

    type SessionState = 'PRESENT' | 'LEAVE' | 'MISSION' | 'OFF' | 'ABSENT' | '';
    const resolveSession = (
      hasAtt: boolean,
      lv: LeaveRecord | null,
      ms: MissionRecord | null,
      schedOff: boolean
    ): SessionState => {
      if (hasAtt) return 'PRESENT';
      if (lv) return 'LEAVE';
      if (ms) return 'MISSION';
      if (schedOff) return 'OFF';
      if (ymd <= todayYMD) return 'ABSENT';
      return '';
    };

    const morningStatus = resolveSession(hasMorningAtt, morningLeaveMatch, morningMissionMatch, morningSchedOff);
    const afternoonStatus = resolveSession(hasAfternoonAtt, afternoonLeaveMatch, afternoonMissionMatch, afternoonSchedOff);

    const isOnLeave = Boolean(leaveMatch) && !isPresent;
    const isOnMission = Boolean(missionMatch) && !isPresent && !leaveMatch;
    const isHolidayOrOff = isOff && !isPresent && !leaveMatch && !missionMatch;
    const isAbsent =
      !isPresent &&
      !leaveMatch &&
      !missionMatch &&
      !isOff &&
      ymd <= todayYMD;

    return {
      dayRule,
      isPresent,
      isOnTime: isPresent && lateItems.length === 0,
      isLate: lateItems.length > 0,
      isEarly: earlyItems.length > 0,
      lateCount: lateItems.length,
      earlyCount: earlyItems.length,
      lateItems,
      earlyItems,
      lateLabels,
      earlyLabels,
      mIn,
      mOut,
      aIn,
      aOut,
      realAtt,
      isOnLeave,
      leaveMatch,
      leaveMatches,
      morningLeaveMatch,
      afternoonLeaveMatch,
      isOnMission,
      missionMatch,
      missionMatches,
      morningMissionMatch,
      afternoonMissionMatch,
      morningSchedOff,
      afternoonSchedOff,
      morningStatus,
      afternoonStatus,
      isHolidayOrOff,
      offReason,
      isAbsent,
    };
  }

  app.get('/api/reports/attendance-official', (req, res) => {
    const db = loadDb();
    const todayYMD = getTodayYMD();
    const periodType = String(req.query.periodType || 'daily');
    const orgInfo = db.settings.orgInfo;

    if (periodType === 'daily') {
      const targetYMD = String(req.query.date || todayYMD);
      const dateTitleKh = formatDateKhFull(targetYMD);
      const withLeave = { total: 0, female: 0 };
      const withoutLeave = { total: 0, female: 0 };
      const unpaidLeave = { total: 0, female: 0 };
      const otherAbsent = { total: 0, female: 0 };

      const rows = db.employees.map((emp, idx) => {
        const ev = evaluateEmployeeDay(db, emp, targetYMD, todayYMD);
        const isFemale = emp.gender === 'ស្រី';

        // Single-session accurate highlight flags: only highlight the session on leave/mission/off!
        const morningOff =
          ev.morningStatus === 'LEAVE' ||
          ev.morningStatus === 'MISSION' ||
          ev.morningStatus === 'OFF';
        const afternoonOff =
          ev.afternoonStatus === 'LEAVE' ||
          ev.afternoonStatus === 'MISSION' ||
          ev.afternoonStatus === 'OFF';

        const certParts: string[] = [];
        const otherParts: string[] = [];

        if (emp.isDenied) {
          certParts.push('ផ្សេងៗ');
          otherParts.push('មិនតម្រូវចុះវត្តមាន');
        } else {
          // Track leaves (supporting single-session leave + working the other session)
          const hasAnyLeave = Boolean(ev.morningLeaveMatch || ev.afternoonLeaveMatch);
          const hasAnyMission = Boolean(ev.morningMissionMatch || ev.afternoonMissionMatch);

          if (hasAnyLeave) {
            const lv = ev.morningLeaveMatch || ev.afternoonLeaveMatch!;
            const lType = lv.leaveType || '';
            const isUnpaid = lType.includes('គ្មានបៀវត្ស') || lType === 'ផ្ទាល់ខ្លួន';
            const leaveScope =
              ev.morningLeaveMatch && ev.afternoonLeaveMatch
                ? ''
                : ev.morningLeaveMatch
                ? ' (ព្រឹក)'
                : ' (រសៀល)';
            certParts.push(`${isUnpaid ? 'ទំនេរគ្មានបៀវត្ស' : 'មានច្បាប់'}${leaveScope}`);
            otherParts.push(`សុំច្បាប់${leaveScope}៖ ${lv.reason || lType || 'ឈប់សម្រាក'}`);

            if (isUnpaid) {
              unpaidLeave.total++;
              if (isFemale) unpaidLeave.female++;
            } else {
              withLeave.total++;
              if (isFemale) withLeave.female++;
            }
          }

          if (hasAnyMission) {
            const ms = ev.morningMissionMatch || ev.afternoonMissionMatch!;
            const msScope =
              ev.morningMissionMatch && ev.afternoonMissionMatch
                ? ''
                : ev.morningMissionMatch
                ? ' (ព្រឹក)'
                : ' (រសៀល)';
            certParts.push(`បេសកកម្ម${msScope}`);
            otherParts.push(`បេសកកម្ម${msScope}៖ ${ms.missionName || 'បេសកកម្ម'}`);
            if (!hasAnyLeave) {
              otherAbsent.total++;
              if (isFemale) otherAbsent.female++;
            }
          }

          if (!hasAnyLeave && !hasAnyMission) {
            if (ev.isHolidayOrOff) {
              certParts.push('ថ្ងៃឈប់');
              if (ev.offReason) otherParts.push(ev.offReason);
            } else if (ev.isAbsent) {
              certParts.push('គ្មានច្បាប់');
              withoutLeave.total++;
              if (isFemale) withoutLeave.female++;
            }
          } else {
            // If half-day leave/mission and absent the other working session
            if (
              (ev.morningStatus === 'ABSENT' && !ev.morningSchedOff) ||
              (ev.afternoonStatus === 'ABSENT' && !ev.afternoonSchedOff)
            ) {
              const absScope = ev.morningStatus === 'ABSENT' ? 'ព្រឹក' : 'រសៀល';
              certParts.push(`អវត្តមាន (${absScope})`);
            }
          }

          const exReasons = ev.realAtt.filter((a) => a.reason).map((a) => a.reason as string);
          if (exReasons.length > 0) otherParts.push(exReasons.join(', '));
          if (!ev.isHolidayOrOff && !hasAnyLeave && !hasAnyMission && (ev.morningSchedOff || ev.afternoonSchedOff)) {
            otherParts.push(`ឈប់តាមកាលវិភាគ (${ev.morningSchedOff ? 'ព្រឹក' : 'រសៀល'})`);
          }
        }

        return {
          no: toKhNumSrv(idx + 1),
          name: emp.nameKh,
          gender: emp.gender || '-',
          duty: emp.duty || emp.level || '-',
          subject: emp.subject || '',
          isDenied: Boolean(emp.isDenied),
          morningOff,
          afternoonOff,
          morningStatus: ev.morningStatus,
          afternoonStatus: ev.afternoonStatus,
          mIn: ev.mIn,
          mOut: ev.mOut,
          aIn: ev.aIn,
          aOut: ev.aOut,
          lateText: ev.lateLabels.join(', '),
          earlyText: ev.earlyLabels.join(', '),
          certText: certParts.join(' / '),
          otherText: otherParts.join(' | '),
        };
      });

      res.json({
        success: true,
        periodType: 'daily',
        date: targetYMD,
        orgInfo,
        dateTitleKh,
        signDateKh: `${orgInfo.placeShort || 'ស្រែណូយ'}, ${dateTitleKh}`,
        summary: {
          totalAbsent: {
            total: withLeave.total + withoutLeave.total + unpaidLeave.total,
            female: withLeave.female + withoutLeave.female + unpaidLeave.female,
          },
          withLeave,
          withoutLeave,
          unpaidLeave,
          otherAbsent,
        },
        rows,
      });
      return;
    }

    // Weekly or Monthly
    let rangeStart = todayYMD;
    let rangeEnd = todayYMD;
    let periodSubtitle = '';
    let signDateKh = '';

    if (periodType === 'weekly') {
      rangeStart = String(req.query.weekStart || todayYMD);
      rangeEnd = String(req.query.weekEnd || rangeStart);
      if (rangeEnd < rangeStart) {
        const tmp = rangeStart;
        rangeStart = rangeEnd;
        rangeEnd = tmp;
      }
      const sObj = new Date(`${rangeStart}T12:00:00`);
      const weekNum = String(req.query.weekNum || '១');
      const mIdx = Number.isNaN(sObj.getTime()) ? new Date().getMonth() : sObj.getMonth();
      const yNum = Number.isNaN(sObj.getTime()) ? new Date().getFullYear() : sObj.getFullYear();
      periodSubtitle = `សប្តាហ៍ទី ${toKhNumSrv(weekNum)}   ខែ${KH_MONTHS_SRV[mIdx]} ឆ្នាំ ${toKhNumSrv(yNum)} (${formatDateKhShort(rangeStart)} ដល់ ${formatDateKhShort(rangeEnd)})`;
      signDateKh = `${orgInfo.placeShort || 'ស្រែណូយ'}, ថ្ងៃទី ........ ខែ${KH_MONTHS_SRV[mIdx]} ឆ្នាំ ${toKhNumSrv(yNum)}`;
    } else {
      const now = new Date();
      const m = parseInt(String(req.query.month || now.getMonth() + 1), 10) || now.getMonth() + 1;
      const y = parseInt(String(req.query.year || now.getFullYear()), 10) || now.getFullYear();
      const mStr = String(m).padStart(2, '0');
      const lastDay = String(new Date(y, m, 0).getDate()).padStart(2, '0');
      rangeStart = `${y}-${mStr}-01`;
      rangeEnd = `${y}-${mStr}-${lastDay}`;
      periodSubtitle = `ខែ ${KH_MONTHS_SRV[m - 1] || m} ឆ្នាំ ${toKhNumSrv(y)}`;
      signDateKh = `${orgInfo.placeShort || 'ស្រែណូយ'}, ថ្ងៃទី ........ ខែ ${KH_MONTHS_SRV[m - 1] || m} ឆ្នាំ ${toKhNumSrv(y)}`;
    }

    const allRangeDates = rangeStart <= rangeEnd ? enumerateYMD(rangeStart, rangeEnd, 31) : [];
    const round1 = (v: number) => Math.round(v * 10) / 10;

    const totals = {
      workingDays: 0,
      presentDays: 0,
      totalAbsent: 0,
      leaveDays: 0,
      absentDays: 0,
      lateCount: 0,
      earlyCount: 0,
      missionDays: 0,
    };

    const rows = db.employees.map((emp, idx) => {
      let workingDays = 0;
      let presentDays = 0;
      let leaveDays = 0;
      let absentDays = 0;
      let lateCount = 0;
      let earlyCount = 0;
      let missionDays = 0;
      const leaveTypes = new Set<string>();
      const leaveReasonEntries = new Set<string>();
      const missionNameEntries = new Set<string>();

      if (!emp.isDenied) {
        allRangeDates.forEach((dStr) => {
          const ev = evaluateEmployeeDay(db, emp, dStr, todayYMD);
          const isPastOrToday = dStr <= todayYMD;
          const shortDate = `${dStr.slice(8, 10)}/${dStr.slice(5, 7)}`;

          // Record late/early counts for any attended day
          lateCount += ev.lateCount;
          earlyCount += ev.earlyCount;

          // Collect approved leave reasons and mission names across the full period
          for (const lv of ev.leaveMatches) {
            if (lv.leaveType) leaveTypes.add(lv.leaveType);
            const scopeTag =
              lv.sessionPeriod && lv.sessionPeriod !== 'ពេញមួយថ្ងៃ' && (!lv.returnDate || lv.returnDate <= lv.startDate)
                ? ` ${lv.sessionPeriod}`
                : '';
            const detail = lv.reason || lv.leaveType || 'សុំច្បាប់';
            leaveReasonEntries.add(`${detail} (${shortDate}${scopeTag})`);
          }
          for (const ms of ev.missionMatches) {
            const scopeTag =
              ms.sessionPeriod && ms.sessionPeriod !== 'ពេញមួយថ្ងៃ' && ms.fromDate === ms.toDate
                ? ` ${ms.sessionPeriod}`
                : '';
            const detail = ms.missionName || ms.location || 'បេសកកម្ម';
            missionNameEntries.add(`${detail} (${shortDate}${scopeTag})`);
          }

          // Determine day-level / session-level weights accurately
          const mActive = !ev.morningSchedOff;
          const aActive = !ev.afternoonSchedOff;
          const hasAnyActivity =
            ev.isPresent || ev.leaveMatches.length > 0 || ev.missionMatches.length > 0;

          if (!hasAnyActivity && (!isPastOrToday || ev.isHolidayOrOff || (!mActive && !aActive))) {
            return;
          }

          // Both sessions scheduled (or general full day): each session counts 0.5 day when split, or 1 full day when uniform
          const activeSessions: Array<'PRESENT' | 'LEAVE' | 'MISSION' | 'ABSENT'> = [];
          if (mActive || ev.morningStatus === 'PRESENT' || ev.morningStatus === 'LEAVE' || ev.morningStatus === 'MISSION') {
            if (ev.morningStatus === 'PRESENT' || ev.morningStatus === 'LEAVE' || ev.morningStatus === 'MISSION' || ev.morningStatus === 'ABSENT') {
              activeSessions.push(ev.morningStatus);
            }
          }
          if (aActive || ev.afternoonStatus === 'PRESENT' || ev.afternoonStatus === 'LEAVE' || ev.afternoonStatus === 'MISSION') {
            if (ev.afternoonStatus === 'PRESENT' || ev.afternoonStatus === 'LEAVE' || ev.afternoonStatus === 'MISSION' || ev.afternoonStatus === 'ABSENT') {
              activeSessions.push(ev.afternoonStatus);
            }
          }

          if (activeSessions.length === 0) return;
          workingDays += 1;
          const weight = 1 / activeSessions.length;
          for (const st of activeSessions) {
            if (st === 'PRESENT') presentDays += weight;
            else if (st === 'LEAVE') leaveDays += weight;
            else if (st === 'MISSION') missionDays += weight;
            else if (st === 'ABSENT') absentDays += weight;
          }
        });
      }

      workingDays = round1(workingDays);
      presentDays = round1(presentDays);
      leaveDays = round1(leaveDays);
      absentDays = round1(absentDays);
      missionDays = round1(missionDays);
      const empTotalAbsent = round1(leaveDays + absentDays);

      totals.workingDays = round1(totals.workingDays + workingDays);
      totals.presentDays = round1(totals.presentDays + presentDays);
      totals.totalAbsent = round1(totals.totalAbsent + empTotalAbsent);
      totals.leaveDays = round1(totals.leaveDays + leaveDays);
      totals.absentDays = round1(totals.absentDays + absentDays);
      totals.lateCount += lateCount;
      totals.earlyCount += earlyCount;
      totals.missionDays = round1(totals.missionDays + missionDays);

      const leaveReasonText = Array.from(leaveReasonEntries).join('; ');
      const missionNameText = Array.from(missionNameEntries).join('; ');
      const otherList: string[] = [];
      if (missionNameText) otherList.push(`បេសកកម្ម៖ ${missionNameText}`);
      if (leaveReasonText) otherList.push(`មូលហេតុច្បាប់៖ ${leaveReasonText}`);

      const leaveTypeText = emp.isDenied
        ? 'មិនតម្រូវចុះវត្តមាន'
        : leaveTypes.size > 0
        ? Array.from(leaveTypes).join(', ')
        : leaveDays > 0
        ? 'មានច្បាប់'
        : '';

      return {
        no: toKhNumSrv(idx + 1),
        name: emp.nameKh,
        gender: emp.gender || '-',
        duty: emp.duty || emp.level || '-',
        isDenied: Boolean(emp.isDenied),
        workingDays,
        presentDays,
        totalAbsent: empTotalAbsent,
        leaveDays,
        absentDays,
        lateCount,
        earlyCount,
        missionDays,
        actionNote: '',
        leaveType: leaveTypeText,
        leaveReason: leaveReasonText,
        missionName: missionNameText,
        otherNote: otherList.join(' | '),
      };
    });

    res.json({
      success: true,
      periodType,
      orgInfo,
      periodSubtitle,
      signDateKh,
      totals,
      rows,
    });
  });

  // ---------------- AUTOMATIC BACKUP & ONE-CLICK RECOVERY ENDPOINTS ----------------
  app.get('/api/backups/list', async (_req, res) => {
    try {
      const localBackups = listRecoveryBackups();
      let cloudBackup: {
        available: boolean;
        updatedAt?: string;
        counts?: {
          employees: number;
          attendance: number;
          leaves: number;
          missions: number;
          students: number;
        };
      } = { available: false };

      try {
        const snap = await loadLatestSnapshotFromSql(getCurrentAcademicYear());
        if (snap?.payload) {
          cloudBackup = {
            available: true,
            updatedAt: snap.updatedAt.toISOString().slice(0, 19).replace('T', ' '),
            counts: {
              employees: snap.payload.employees?.length || 0,
              attendance: snap.payload.attendance?.length || 0,
              leaves: snap.payload.leaveHistory?.length || 0,
              missions: snap.payload.missions?.length || 0,
              students: snap.payload.studentsInfor?.length || 0,
            },
          };
        }
      } catch {
        // Non-fatal
      }

      const currentDb = loadDb();
      res.json({
        success: true,
        currentCounts: {
          employees: currentDb.employees.length,
          attendance: currentDb.attendance.length,
          leaves: currentDb.leaveHistory.length,
          missions: currentDb.missions.length,
          students: currentDb.studentsInfor.length,
        },
        backups: localBackups,
        cloudBackup,
      });
    } catch (error) {
      console.error('GET /api/backups/list failed:', error);
      res.status(500).json({ success: false, message: 'មិនអាចទាញបញ្ជីឯកសារបម្រុងទុកបានទេ។' });
    }
  });

  app.post('/api/backups/create', async (req, res) => {
    try {
      const label = String(req.body?.label || 'manual').trim();
      const db = loadDb();
      const created = createRecoveryBackup(db, label);
      let cloudSaved = false;
      try {
        await persistSnapshotToSql(db, getCurrentAcademicYear());
        cloudSaved = true;
      } catch {
        // Local backup still succeeded cleanly
      }
      res.json({
        success: true,
        backup: created,
        cloudSaved,
        message: 'បានបង្កើតចំណុចបម្រុងទុកទិន្នន័យដោយជោគជ័យ!',
      });
    } catch (error) {
      console.error('POST /api/backups/create failed:', error);
      res.status(500).json({ success: false, message: 'មិនអាចបង្កើតចំណុចបម្រុងទុកបានទេ។' });
    }
  });

  app.get('/api/backups/download', (_req, res) => {
    const db = loadDb();
    clearOldBackups(0);
    const { masterPass: _mp, telegramToken: _tt, ...safeSettings } = db.settings;
    const safeExport = {
      exportedAt: `${getTodayYMD()} ${getNowHHMMSS()}`,
      ...db,
      settings: safeSettings,
    };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="attendance_backup_${getTodayYMD()}.json"`
    );
    res.send(JSON.stringify(safeExport, null, 2));
  });

  app.post('/api/backups/restore', async (req, res) => {
    try {
      const { backupId, source, snapshot } = req.body || {};
      const currentDb = loadDb();

      let restoredData: ReturnType<typeof loadDb> | null = null;
      if (source === 'cloud') {
        const cloudSnap = await loadLatestSnapshotFromSql(getCurrentAcademicYear());
        if (cloudSnap?.payload) {
          restoredData = cloudSnap.payload;
        }
      } else if (backupId) {
        restoredData = loadRecoveryBackupById(String(backupId));
      } else if (snapshot && typeof snapshot === 'object') {
        const candidate = snapshot.data || snapshot;
        if (Array.isArray(candidate.employees)) {
          restoredData = candidate;
        }
      }

      if (!restoredData || !Array.isArray(restoredData.employees)) {
        res.status(400).json({
          success: false,
          message: 'រកមិនឃើញទិន្នន័យបម្រុងទុកត្រឹមត្រូវសម្រាប់ស្ដារឡើងវិញទេ!',
        });
        return;
      }

      const mergedDb = mergeParsedWithSeedDefaults({
        ...restoredData,
        settings: {
          ...currentDb.settings,
          ...(restoredData.settings || {}),
          masterPass: currentDb.settings.masterPass,
          telegramToken: currentDb.settings.telegramToken,
          orgInfo: {
            ...currentDb.settings.orgInfo,
            ...(restoredData.settings?.orgInfo || {}),
          },
        },
      });
      saveDb(mergedDb);
      clearOldBackups(0);

      res.json({
        success: true,
        message: `បានស្ដារទិន្នន័យថ្មី និងលុបទិន្នន័យចាស់ដោយជោគជ័យ (វត្តមាន ${mergedDb.attendance.length} · សុំច្បាប់ ${mergedDb.leaveHistory.length} · បេសកកម្ម ${mergedDb.missions.length})!`,
      });
    } catch (error) {
      console.error('POST /api/backups/restore failed:', error);
      res.status(500).json({ success: false, message: 'មិនអាចស្ដារទិន្នន័យឡើងវិញបានទេ។' });
    }
  });

  // Clear old module data after Export / System Cleanup
  app.post('/api/system/clear-module-data', (req, res) => {
    const body = req.body || {};
    const moduleKey = String(body.moduleKey || '').trim();
    const isAdmin = Boolean(body.isAdmin);
    const canManage = Boolean(
      isAdmin || body.canManage || body.canTechInspect || body.canInspect || body.isLibrarian
    );
    const adminOnlyKeys = new Set([
      'attendance',
      'infor',
      'timetable',
      'leaves',
      'missions',
      'meetings',
      'requests',
      'suggestions',
      'usage_logs',
      'audit_logs',
      'master_all',
      'full_backup',
    ]);
    if (adminOnlyKeys.has(moduleKey) && !isAdmin) {
      res.status(403).json({
        success: false,
        message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចលុបទិន្នន័យចាស់ក្នុងមុខងារនេះបាន!',
      });
      return;
    }
    if (!moduleKey) {
      res.status(400).json({ success: false, message: 'មិនបានបញ្ជាក់មុខងារសម្រាប់លុបទិន្នន័យ!' });
      return;
    }
    if (!canManage && adminOnlyKeys.has(moduleKey)) {
      res.status(403).json({ success: false, message: 'គ្មានសិទ្ធិលុបទិន្នន័យ!' });
      return;
    }

    const db = loadDb();
    let label = moduleKey;
    switch (moduleKey) {
      case 'attendance':
        db.attendance = [];
        label = 'វត្តមានបុគ្គលិក';
        break;
      case 'infor':
        db.inforRecords = [];
        db.employees = [];
        label = 'ព័ត៌មានបុគ្គលិក INFOR';
        break;
      case 'timetable':
        db.timetable = [];
        label = 'កាលវិភាគបង្រៀន';
        break;
      case 'leaves':
        db.leaveHistory = [];
        label = 'ប្រវត្តិសុំច្បាប់';
        break;
      case 'missions':
        db.missions = [];
        label = 'បេសកកម្ម';
        break;
      case 'students':
        db.studentsInfor = [];
        db.studentMonthly = [];
        db.studentDailyAttendance = [];
        label = 'ព័ត៌មានសិស្ស';
        break;
      case 'student_attendance':
        db.studentDailyAttendance = [];
        label = 'វត្តមានសិស្សប្រចាំថ្ងៃ';
        break;
      case 'homeroom_exams':
        db.homeroomExams = [];
        label = 'ពិន្ទុ និងលទ្ធផលប្រឡងសិស្ស';
        break;
      case 'meetings':
        db.meetings = [];
        db.meetingMinutes = {};
        db.standaloneAttendanceDocs = [];
        db.standaloneMinutesDocs = [];
        label = 'កិច្ចប្រជុំ';
        break;
      case 'tech_inspect':
        db.directives = [];
        db.inspectionPlans = [];
        db.inspections = [];
        db.inspectionReports = [];
        db.managementSelfEvaluations = [];
        db.inspectionRequests = [];
        db.staffMonthlySelfInspections = [];
        label = 'ក្រុមបច្ចេកទេស និងអធិការកិច្ច';
        break;
      case 'tech_inspect_plans':
        db.inspectionPlans = [];
        label = 'ផែនការអធិការកិច្ច';
        break;
      case 'tech_inspect_evaluations':
        db.inspections = [];
        label = 'លទ្ធផលអធិការកិច្ច ៨៩ សូចនាករ';
        break;
      case 'tech_inspect_directives':
        db.directives = [];
        label = 'លិខិតបង្គាប់ការ';
        break;
      case 'tech_inspect_reports':
        db.inspectionReports = [];
        label = 'របាយការណ៍អធិការកិច្ច';
        break;
      case 'tech_inspect_self_eval':
        db.managementSelfEvaluations = [];
        label = 'ស្វ័យវាយតម្លៃគណៈគ្រប់គ្រង';
        break;
      case 'tech_inspect_requests':
        db.inspectionRequests = [];
        label = 'សំណើសុំអធិការកិច្ច';
        break;
      case 'tech_inspect_staff_self':
        db.staffMonthlySelfInspections = [];
        label = 'ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន';
        break;
      case 'requests':
        db.resourceRequests = [];
        label = 'សំណើសុំសម្ភារៈ/ថវិកា';
        break;
      case 'reports':
        db.staffReports = [];
        label = 'របាយការណ៍បុគ្គលិក';
        break;
      case 'suggestions':
        db.suggestions = [];
        label = 'សំណូមពរ-មតិយោបល់';
        break;
      case 'usage_logs':
        db.usageLogs = [];
        label = 'កំណត់ហេតុប្រើប្រាស់';
        break;
      case 'audit_logs':
        db.operationLogs = [];
        label = 'កំណត់ហេតុសកម្មភាព (Audit Logs)';
        break;
      case 'scholarship':
        db.scholarshipStudents = [];
        label = 'សិស្សអាហារូបករណ៍';
        break;
      case 'library':
        if (db.library) {
          db.library.books = [];
          db.library.members = [];
          db.library.transactions = [];
          db.library.requests = [];
          db.library.readerLogs = [];
          db.library.classLoans = [];
          db.library.digitalVisits = [];
        }
        label = 'បណ្ណាល័យ';
        break;
      case 'library_books':
        if (db.library) db.library.books = [];
        label = 'បញ្ជីសៀវភៅបណ្ណាល័យ';
        break;
      case 'library_members':
        if (db.library) db.library.members = [];
        label = 'សមាជិកបណ្ណាល័យ';
        break;
      case 'library_transactions':
        if (db.library) {
          db.library.transactions = [];
          db.library.readerLogs = [];
        }
        label = 'ប្រវត្តិខ្ចី-សង និងចូលអានបណ្ណាល័យ';
        break;
      case 'state_property':
        db.stateProperties = [];
        db.statePropertyBook = undefined;
        label = 'ទ្រព្យសម្បត្តិរដ្ឋ';
        break;
      case 'sec_school':
        db.secSchoolForm = {};
        db.secSchoolUpdatedAt = '';
        label = 'ស្ថិតិអប់រំ (SEC_School)';
        break;
      case 'student_council':
        db.studentCouncilData = undefined;
        label = 'ក្រុមប្រឹក្សាសិស្ស (១៥+៥)';
        break;
      case 'youth_council':
        db.youthCouncilData = undefined;
        label = 'ក្រុមប្រឹក្សាកុមារ-យុវជន';
        break;
      case 'school_finance':
        db.schoolFinanceData = undefined;
        label = 'គណនេយ្យ និងហិរញ្ញវត្ថុសាលារៀន';
        break;
      case 'homeroom_inventory':
        db.homeroomInventories = {};
        label = 'បញ្ជីសារពើភណ្ឌថ្នាក់';
        break;
      case 'homeroom_textbooks':
        db.homeroomTextbooks = {};
        label = 'បញ្ជីខ្ចី-សងសៀវភៅសិក្សាគោលថ្នាក់';
        break;
      case 'lesson_progress':
        db.lessonProgressRecords = [];
        label = 'ភាគរយមេរៀនដែលបង្រៀនបានតាមមុខវិជ្ជា';
        break;
      case 'discipline':
        db.studentDiscipline = [];
        label = 'វិន័យ និងអំពើល្អសិស្ស';
        break;
      case 'master_all':
        db.attendance = [];
        db.leaveHistory = [];
        db.missions = [];
        db.holidays = [];
        label = 'ទិន្នន័យ Master Workbook';
        break;
      case 'full_backup':
        db.attendance = [];
        db.leaveHistory = [];
        db.missions = [];
        db.timetable = [];
        db.inforRecords = [];
        db.employees = [];
        db.studentsInfor = [];
        db.studentMonthly = [];
        db.studentDailyAttendance = [];
        db.meetings = [];
        db.meetingMinutes = {};
        db.standaloneAttendanceDocs = [];
        db.standaloneMinutesDocs = [];
        db.directives = [];
        db.inspectionPlans = [];
        db.inspections = [];
        db.inspectionReports = [];
        db.managementSelfEvaluations = [];
        db.inspectionRequests = [];
        db.staffMonthlySelfInspections = [];
        db.resourceRequests = [];
        db.staffReports = [];
        db.suggestions = [];
        db.scholarshipStudents = [];
        db.stateProperties = [];
        db.statePropertyBook = undefined;
        db.secSchoolForm = {};
        db.secSchoolUpdatedAt = '';
        db.studentCouncilData = undefined;
        db.youthCouncilData = undefined;
        db.schoolFinanceData = undefined;
        db.homeroomInventories = {};
        db.homeroomTextbooks = {};
        db.lessonProgressRecords = [];
        db.studentDiscipline = [];
        db.schoolEvents = [];
        db.usageLogs = [];
        db.operationLogs = [];
        if (db.library) {
          db.library.books = [];
          db.library.members = [];
          db.library.transactions = [];
          db.library.requests = [];
          db.library.readerLogs = [];
          db.library.classLoans = [];
          db.library.digitalVisits = [];
        }
        label = 'ទិន្នន័យប្រព័ន្ធទាំងអស់';
        break;
      default:
        res.status(400).json({ success: false, message: `មិនស្គាល់មុខងារ (${moduleKey}) ទេ!` });
        return;
    }

    clearOldBackups(0);
    saveDb(db);
    res.json({
      success: true,
      moduleKey,
      message: `បានលុបទិន្នន័យចាស់សម្រាប់ «${label}» ចេញពីប្រព័ន្ធរួចរាល់!`,
    });
  });

  app.get('/api/reports/attendance-trends', (req, res) => {
    const db = loadDb();
    const todayYMD = getTodayYMD();
    const currentYear = parseInt(todayYMD.slice(0, 4), 10) || new Date().getFullYear();
    const ymdPattern = /^\d{4}-\d{2}-\d{2}$/;

    const rawStart = String(req.query.startDate || '').trim();
    const rawEnd = String(req.query.endDate || '').trim();
    const hasCustomStart = ymdPattern.test(rawStart);
    const hasCustomEnd = ymdPattern.test(rawEnd);

    let year = parseInt(String(req.query.year || ''), 10);
    if (!Number.isFinite(year) || year < 2000 || year > 2100) {
      year = hasCustomEnd
        ? parseInt(rawEnd.slice(0, 4), 10)
        : hasCustomStart
        ? parseInt(rawStart.slice(0, 4), 10)
        : currentYear;
    }

    let rangeStart = hasCustomStart ? rawStart : `${year}-01-01`;
    let rangeEnd = hasCustomEnd ? rawEnd : hasCustomStart ? todayYMD : `${year}-12-31`;
    if (rangeEnd < rangeStart) {
      const tmp = rangeStart;
      rangeStart = rangeEnd;
      rangeEnd = tmp;
    }

    const employeeFilter = String(req.query.employee || 'ALL').trim();
    const dutyFilter = String(req.query.duty || 'ALL').trim();

    // Collect available years from data + surrounding years
    const yearSet = new Set<number>([
      currentYear - 1,
      currentYear,
      currentYear + 1,
      year,
      parseInt(rangeStart.slice(0, 4), 10),
      parseInt(rangeEnd.slice(0, 4), 10),
    ]);
    db.attendance.forEach((a) => {
      const y = parseInt((a.date || '').slice(0, 4), 10);
      if (y >= 2020 && y <= 2100) yearSet.add(y);
    });
    db.leaveHistory.forEach((lv) => {
      const y = parseInt((lv.startDate || '').slice(0, 4), 10);
      if (y >= 2020 && y <= 2100) yearSet.add(y);
    });
    db.missions.forEach((ms) => {
      const y = parseInt((ms.fromDate || '').slice(0, 4), 10);
      if (y >= 2020 && y <= 2100) yearSet.add(y);
    });
    const availableYears = Array.from(yearSet).sort((a, b) => b - a);

    const activeEmployees = db.employees.filter((e) => !e.isDenied);
    const duties = Array.from(
      new Set(activeEmployees.map((e) => (e.duty || e.level || '').trim()).filter(Boolean))
    );

    const normEmpFilter = employeeFilter !== 'ALL' ? normalizeName(employeeFilter) : '';
    const scopedEmployees = activeEmployees.filter((emp) => {
      if (normEmpFilter && normalizeName(emp.nameKh) !== normEmpFilter) return false;
      if (dutyFilter !== 'ALL' && (emp.duty || emp.level || '').trim() !== dutyFilter) return false;
      return true;
    });

    // Pre-index holidays, attendance, leaves, missions for fast range aggregation
    const holidayDates = new Set<string>(
      (db.holidays || []).map((h) => String(h || '').slice(0, 10)).filter((s) => s.length === 10)
    );
    const effectiveStartDate = db.settings.effectiveStartDate || '';

    const attByEmpDate = new Map<string, Map<string, typeof db.attendance>>();
    db.attendance.forEach((a) => {
      if (!a.date || a.date < rangeStart || a.date > rangeEnd) return;
      if (a.status === 'សុំច្បាប់' || a.status === 'បេសកកម្ម') return;
      const empKey = normalizeName(a.employee);
      let dateMap = attByEmpDate.get(empKey);
      if (!dateMap) {
        dateMap = new Map();
        attByEmpDate.set(empKey, dateMap);
      }
      const list = dateMap.get(a.date) || [];
      list.push(a);
      dateMap.set(a.date, list);
    });

    const leavesByEmp = new Map<string, typeof db.leaveHistory>();
    db.leaveHistory.forEach((lv) => {
      if (lv.status !== 'APPROVED') return;
      const empKey = normalizeName(lv.employee);
      const list = leavesByEmp.get(empKey) || [];
      list.push(lv);
      leavesByEmp.set(empKey, list);
    });

    const missionsByEmp = new Map<string, typeof db.missions>();
    db.missions.forEach((ms) => {
      const empKey = normalizeName(ms.employee);
      const list = missionsByEmp.get(empKey) || [];
      list.push(ms);
      missionsByEmp.set(empKey, list);
    });

    const EN_SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const KH_DIGITS = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
    const toKhDigits = (val: string | number) =>
      String(val).replace(/[0-9]/g, (d) => KH_DIGITS[Number(d)] || d);

    interface MonthBucket {
      year: number;
      month: number;
      monthKey: string;
      monthLabel: string;
      monthLabelEn: string;
      expectedWorkDays: number;
      presentDays: number;
      onTimeDays: number;
      lateDays: number;
      earlyOutDays: number;
      missionDays: number;
      leaveDays: number;
      absentDays: number;
      attendanceRate: number | null;
      punctualityRate: number | null;
      absenceRate: number | null;
      hasData: boolean;
    }

    const startY = parseInt(rangeStart.slice(0, 4), 10);
    const startM = parseInt(rangeStart.slice(5, 7), 10);
    const endY = parseInt(rangeEnd.slice(0, 4), 10);
    const endM = parseInt(rangeEnd.slice(5, 7), 10);
    const spansMultipleYears = startY !== endY;

    const monthlyBuckets: MonthBucket[] = [];
    let curY = startY;
    let curM = startM;
    let guard = 0;
    while ((curY < endY || (curY === endY && curM <= endM)) && guard < 24) {
      const mStr = String(curM).padStart(2, '0');
      const shortY = String(curY).slice(-2);
      const baseKh = KH_MONTHS_SRV[curM - 1] || String(curM);
      const baseEn = EN_SHORT_MONTHS[curM - 1] || mStr;
      monthlyBuckets.push({
        year: curY,
        month: curM,
        monthKey: `${curY}-${mStr}`,
        monthLabel: spansMultipleYears ? `${baseKh} ${toKhDigits(shortY)}` : baseKh,
        monthLabelEn: spansMultipleYears ? `${baseEn} '${shortY}` : baseEn,
        expectedWorkDays: 0,
        presentDays: 0,
        onTimeDays: 0,
        lateDays: 0,
        earlyOutDays: 0,
        missionDays: 0,
        leaveDays: 0,
        absentDays: 0,
        attendanceRate: null,
        punctualityRate: null,
        absenceRate: null,
        hasData: false,
      });
      curM += 1;
      if (curM > 12) {
        curM = 1;
        curY += 1;
      }
      guard += 1;
    }

    interface WeeklyBucket {
      weekKey: string;
      weekStart: string;
      weekEnd: string;
      weekLabel: string;
      weekRangeLabel: string;
      expectedWorkDays: number;
      presentDays: number;
      onTimeDays: number;
      lateDays: number;
      earlyOutDays: number;
      missionDays: number;
      leaveDays: number;
      absentDays: number;
      attendanceRate: number | null;
      punctualityRate: number | null;
      absenceRate: number | null;
      hasData: boolean;
    }

    const formatYmdFromDate = (dt: Date): string => {
      const yy = dt.getFullYear();
      const mm = String(dt.getMonth() + 1).padStart(2, '0');
      const dd = String(dt.getDate()).padStart(2, '0');
      return `${yy}-${mm}-${dd}`;
    };

    const getMondayWeekInfo = (ymd: string): { weekKey: string; weekStart: string; weekEnd: string; weekLabel: string; weekRangeLabel: string } => {
      const dt = new Date(`${ymd}T12:00:00`);
      const dayOfWeek = Number.isNaN(dt.getTime()) ? 1 : dt.getDay(); // 0=Sun..6=Sat
      const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      const mon = new Date(dt);
      mon.setDate(dt.getDate() + diffToMonday);
      const sun = new Date(mon);
      sun.setDate(mon.getDate() + 6);

      const ws = formatYmdFromDate(mon);
      const we = formatYmdFromDate(sun);
      const sD = mon.getDate();
      const sM = mon.getMonth() + 1;
      const eD = sun.getDate();
      const eM = sun.getMonth() + 1;
      const sKhM = KH_MONTHS_SRV[sM - 1] || String(sM);
      const eKhM = KH_MONTHS_SRV[eM - 1] || String(eM);
      const weekLabel = `${toKhDigits(String(sD).padStart(2, '0'))}/${toKhDigits(String(sM).padStart(2, '0'))}`;
      const weekRangeLabel =
        sM === eM
          ? `${toKhDigits(sD)}–${toKhDigits(eD)} ${sKhM}`
          : `${toKhDigits(sD)} ${sKhM}–${toKhDigits(eD)} ${eKhM}`;
      return { weekKey: ws, weekStart: ws, weekEnd: we, weekLabel, weekRangeLabel };
    };

    const weeklyBucketMap = new Map<string, WeeklyBucket>();
    const getOrCreateWeekBucket = (ymd: string): WeeklyBucket => {
      const info = getMondayWeekInfo(ymd);
      let wb = weeklyBucketMap.get(info.weekKey);
      if (!wb) {
        wb = {
          ...info,
          expectedWorkDays: 0,
          presentDays: 0,
          onTimeDays: 0,
          lateDays: 0,
          earlyOutDays: 0,
          missionDays: 0,
          leaveDays: 0,
          absentDays: 0,
          attendanceRate: null,
          punctualityRate: null,
          absenceRate: null,
          hasData: false,
        };
        weeklyBucketMap.set(info.weekKey, wb);
      }
      return wb;
    };

    // Precompute dates per month strictly clamped to [rangeStart, min(rangeEnd, todayYMD)]
    const monthDateLists: Array<{ ymd: string; dow: string }[]> = monthlyBuckets.map((b) => {
      const lastDay = new Date(b.year, b.month, 0).getDate();
      const monthFirst = `${b.monthKey}-01`;
      const monthLast = `${b.monthKey}-${String(lastDay).padStart(2, '0')}`;
      const start = monthFirst < rangeStart ? rangeStart : monthFirst;
      const clampedEnd = monthLast > rangeEnd ? rangeEnd : monthLast;
      if (start > todayYMD || start > clampedEnd) return [];
      const effEnd = clampedEnd > todayYMD ? todayYMD : clampedEnd;
      const list = enumerateYMD(start, effEnd, 31).map((ymd) => {
        const dObj = new Date(`${ymd}T12:00:00`);
        const dow = String(Number.isNaN(dObj.getTime()) ? 1 : dObj.getDay());
        return { ymd, dow };
      });
      list.forEach(({ ymd }) => {
        getOrCreateWeekBucket(ymd);
      });
      return list;
    });

    const round1 = (v: number) => Math.round(v * 10) / 10;

    const staffBreakdown = scopedEmployees.map((emp) => {
      const empKey = normalizeName(emp.nameKh);
      const empAttMap = attByEmpDate.get(empKey);
      const empLeaves = leavesByEmp.get(empKey) || [];
      const empMissions = missionsByEmp.get(empKey) || [];
      const empOffDates = new Set(
        (emp.offDates || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );

      let empExpected = 0;
      let empPresent = 0;
      let empOnTime = 0;
      let empLate = 0;
      let empEarly = 0;
      let empMission = 0;
      let empLeave = 0;
      let empAbsent = 0;

      const monthlyRates: Array<{ month: number; monthKey: string; rate: number | null; presentDays: number; expectedWorkDays: number }> = [];

      monthlyBuckets.forEach((bucket, mIdx) => {
        const days = monthDateLists[mIdx];
        let mExpected = 0;
        let mPresent = 0;
        let mOnTime = 0;
        let mLate = 0;
        let mEarly = 0;
        let mMission = 0;
        let mLeave = 0;
        let mAbsent = 0;

        for (const { ymd, dow } of days) {
          const wb = getOrCreateWeekBucket(ymd);
          const realAtt = empAttMap?.get(ymd);
          if (realAtt && realAtt.length > 0) {
            mExpected += 1;
            mPresent += 1;
            wb.expectedWorkDays += 1;
            wb.presentDays += 1;
            const hasLate = realAtt.some((a) => a.status.includes('យឺត'));
            const hasEarly = realAtt.some((a) => a.status.includes('ចេញមុន'));
            if (hasLate) {
              mLate += 1;
              wb.lateDays += 1;
            } else {
              mOnTime += 1;
              wb.onTimeDays += 1;
            }
            if (hasEarly) {
              mEarly += 1;
              wb.earlyOutDays += 1;
            }
            continue;
          }

          const hasLeave = empLeaves.some((lv) => {
            if (lv.returnDate && lv.returnDate > lv.startDate) {
              return ymd >= lv.startDate && ymd < lv.returnDate;
            }
            return ymd === lv.startDate;
          });
          if (hasLeave) {
            mExpected += 1;
            mLeave += 1;
            wb.expectedWorkDays += 1;
            wb.leaveDays += 1;
            continue;
          }

          const hasMission = empMissions.some((ms) => ymd >= ms.fromDate && ymd <= ms.toDate);
          if (hasMission) {
            mExpected += 1;
            mMission += 1;
            wb.expectedWorkDays += 1;
            wb.missionDays += 1;
            continue;
          }

          const dayRule = emp.dailySchedules?.[dow] || db.settings.globalDailySchedules?.[dow];
          const isOff =
            (Boolean(effectiveStartDate) && ymd < effectiveStartDate) ||
            holidayDates.has(ymd) ||
            empOffDates.has(ymd) ||
            Boolean(dayRule?.isOff) ||
            (!dayRule && dow === '0');

          if (!isOff && ymd <= todayYMD) {
            mExpected += 1;
            mAbsent += 1;
            wb.expectedWorkDays += 1;
            wb.absentDays += 1;
          }
        }

        bucket.expectedWorkDays += mExpected;
        bucket.presentDays += mPresent;
        bucket.onTimeDays += mOnTime;
        bucket.lateDays += mLate;
        bucket.earlyOutDays += mEarly;
        bucket.missionDays += mMission;
        bucket.leaveDays += mLeave;
        bucket.absentDays += mAbsent;

        empExpected += mExpected;
        empPresent += mPresent;
        empOnTime += mOnTime;
        empLate += mLate;
        empEarly += mEarly;
        empMission += mMission;
        empLeave += mLeave;
        empAbsent += mAbsent;

        monthlyRates.push({
          month: bucket.month,
          monthKey: bucket.monthKey,
          rate: mExpected > 0 ? round1(((mPresent + mMission) / mExpected) * 100) : null,
          presentDays: mPresent + mMission,
          expectedWorkDays: mExpected,
        });
      });

      return {
        id: emp.id,
        name: emp.nameKh,
        gender: emp.gender || '-',
        duty: emp.duty || emp.level || '-',
        subject: emp.subject || '',
        expectedWorkDays: empExpected,
        presentDays: empPresent,
        onTimeDays: empOnTime,
        lateDays: empLate,
        earlyOutDays: empEarly,
        missionDays: empMission,
        leaveDays: empLeave,
        absentDays: empAbsent,
        attendanceRate: empExpected > 0 ? round1(((empPresent + empMission) / empExpected) * 100) : null,
        punctualityRate: empPresent > 0 ? round1((empOnTime / empPresent) * 100) : null,
        monthlyRates,
      };
    });

    let totalExpected = 0;
    let totalPresent = 0;
    let totalOnTime = 0;
    let totalLate = 0;
    let totalEarly = 0;
    let totalMission = 0;
    let totalLeave = 0;
    let totalAbsent = 0;

    monthlyBuckets.forEach((b) => {
      totalExpected += b.expectedWorkDays;
      totalPresent += b.presentDays;
      totalOnTime += b.onTimeDays;
      totalLate += b.lateDays;
      totalEarly += b.earlyOutDays;
      totalMission += b.missionDays;
      totalLeave += b.leaveDays;
      totalAbsent += b.absentDays;

      b.hasData = b.expectedWorkDays > 0;
      b.attendanceRate =
        b.expectedWorkDays > 0 ? round1(((b.presentDays + b.missionDays) / b.expectedWorkDays) * 100) : null;
      b.punctualityRate =
        b.presentDays > 0 ? round1((b.onTimeDays / b.presentDays) * 100) : null;
      b.absenceRate =
        b.expectedWorkDays > 0 ? round1(((b.absentDays + b.leaveDays) / b.expectedWorkDays) * 100) : null;
    });

    const weeklyBuckets = Array.from(weeklyBucketMap.values())
      .sort((a, b) => a.weekKey.localeCompare(b.weekKey))
      .map((wb) => {
        wb.hasData = wb.expectedWorkDays > 0;
        wb.attendanceRate =
          wb.expectedWorkDays > 0 ? round1(((wb.presentDays + wb.missionDays) / wb.expectedWorkDays) * 100) : null;
        wb.punctualityRate =
          wb.presentDays > 0 ? round1((wb.onTimeDays / wb.presentDays) * 100) : null;
        wb.absenceRate =
          wb.expectedWorkDays > 0 ? round1(((wb.absentDays + wb.leaveDays) / wb.expectedWorkDays) * 100) : null;
        return wb;
      });

    const activeMonths = monthlyBuckets.filter((b) => b.hasData);
    const bestMonth = activeMonths.reduce<MonthBucket | null>(
      (best, cur) =>
        !best || (cur.attendanceRate ?? -1) > (best.attendanceRate ?? -1) ? cur : best,
      null
    );
    const lowestMonth = activeMonths.reduce<MonthBucket | null>(
      (low, cur) =>
        !low || (cur.attendanceRate ?? 999) < (low.attendanceRate ?? 999) ? cur : low,
      null
    );

    const activeWeeks = weeklyBuckets.filter((w) => w.hasData);
    const bestWeek = activeWeeks.reduce<WeeklyBucket | null>(
      (best, cur) =>
        !best || (cur.attendanceRate ?? -1) > (best.attendanceRate ?? -1) ? cur : best,
      null
    );
    const lowestWeek = activeWeeks.reduce<WeeklyBucket | null>(
      (low, cur) =>
        !low || (cur.attendanceRate ?? 999) < (low.attendanceRate ?? 999) ? cur : low,
      null
    );

    res.json({
      success: true,
      year,
      rangeStart,
      rangeEnd,
      spansMultipleYears,
      employeeFilter,
      dutyFilter,
      availableYears,
      duties,
      staffOptions: activeEmployees.map((e) => ({ id: e.id, name: e.nameKh, duty: e.duty || e.level || '' })),
      summary: {
        staffCount: scopedEmployees.length,
        activeMonthsCount: activeMonths.length,
        totalMonthsCount: monthlyBuckets.length,
        activeWeeksCount: activeWeeks.length,
        totalWeeksCount: weeklyBuckets.length,
        expectedWorkDays: totalExpected,
        presentDays: totalPresent,
        onTimeDays: totalOnTime,
        lateDays: totalLate,
        earlyOutDays: totalEarly,
        missionDays: totalMission,
        leaveDays: totalLeave,
        absentDays: totalAbsent,
        overallAttendanceRate:
          totalExpected > 0 ? round1(((totalPresent + totalMission) / totalExpected) * 100) : null,
        overallPunctualityRate:
          totalPresent > 0 ? round1((totalOnTime / totalPresent) * 100) : null,
        bestMonth: bestMonth
          ? { month: bestMonth.month, label: bestMonth.monthLabel, rate: bestMonth.attendanceRate }
          : null,
        lowestMonth: lowestMonth
          ? { month: lowestMonth.month, label: lowestMonth.monthLabel, rate: lowestMonth.attendanceRate }
          : null,
        bestWeek: bestWeek
          ? { weekKey: bestWeek.weekKey, label: bestWeek.weekRangeLabel, rate: bestWeek.attendanceRate }
          : null,
        lowestWeek: lowestWeek
          ? { weekKey: lowestWeek.weekKey, label: lowestWeek.weekRangeLabel, rate: lowestWeek.attendanceRate }
          : null,
      },
      monthly: monthlyBuckets,
      weekly: weeklyBuckets,
      staffBreakdown,
    });
  });

  // ---------------- CLOUD SQL SAVED REPORT RANGES (FIREBASE AUTH PROTECTED) ----------------
  app.get('/api/reports/saved-ranges', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        res.status(401).json({ success: false, message: 'Unauthorized' });
        return;
      }
      const ranges = await listSavedReportRangesByUid(uid);
      res.json({ success: true, ranges });
    } catch (error) {
      console.error('GET /api/reports/saved-ranges failed:', error);
      res.status(500).json({ success: false, message: 'មិនអាចទាញបញ្ជីចន្លោះកាលបរិច្ឆេទដែលបានរក្សាទុកបានទេ។' });
    }
  });

  app.post('/api/reports/saved-ranges', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.user;
      if (!user?.uid) {
        res.status(401).json({ success: false, message: 'Unauthorized' });
        return;
      }
      const { label, startDate, endDate, dutyFilter, employeeFilter } = req.body || {};
      const ymdPattern = /^\d{4}-\d{2}-\d{2}$/;
      const cleanLabel = String(label || '').trim();
      const cleanStart = String(startDate || '').trim();
      const cleanEnd = String(endDate || '').trim();

      if (!cleanLabel || !ymdPattern.test(cleanStart) || !ymdPattern.test(cleanEnd)) {
        res.status(400).json({ success: false, message: 'សូមបញ្ចូលឈ្មោះ និងចន្លោះកាលបរិច្ឆេទឱ្យបានត្រឹមត្រូវ!' });
        return;
      }

      const [orderedStart, orderedEnd] = cleanStart <= cleanEnd ? [cleanStart, cleanEnd] : [cleanEnd, cleanStart];
      const item = await createSavedReportRangeForUser({
        uid: user.uid,
        email: user.email || `${user.uid}@school.local`,
        displayName: user.name,
        label: cleanLabel,
        startDate: orderedStart,
        endDate: orderedEnd,
        dutyFilter: String(dutyFilter || 'ALL'),
        employeeFilter: String(employeeFilter || 'ALL'),
      });
      res.status(201).json({ success: true, range: item });
    } catch (error) {
      console.error('POST /api/reports/saved-ranges failed:', error);
      res.status(500).json({ success: false, message: 'មិនអាចរក្សាទុកចន្លោះកាលបរិច្ឆេទបានទេ។' });
    }
  });

  app.delete('/api/reports/saved-ranges/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      if (!uid) {
        res.status(401).json({ success: false, message: 'Unauthorized' });
        return;
      }
      const rangeId = parseInt(String(req.params.id || ''), 10);
      if (!Number.isFinite(rangeId) || rangeId <= 0) {
        res.status(400).json({ success: false, message: 'លេខសម្គាល់មិនត្រឹមត្រូវ!' });
        return;
      }
      const deleted = await deleteSavedReportRangeByUid(uid, rangeId);
      if (!deleted) {
        res.status(404).json({ success: false, message: 'រកមិនឃើញធាតុនេះទេ។' });
        return;
      }
      res.json({ success: true });
    } catch (error) {
      console.error('DELETE /api/reports/saved-ranges/:id failed:', error);
      res.status(500).json({ success: false, message: 'មិនអាចលុបចន្លោះកាលបរិច្ឆេទបានទេ។' });
    }
  });

  app.post('/api/sql/sync-snapshot', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.user?.uid) {
        res.status(401).json({ success: false, message: 'Unauthorized' });
        return;
      }
      const snapshot = loadDb();
      await persistSnapshotToSql(snapshot, getCurrentAcademicYear());
      res.json({ success: true });
    } catch (error) {
      console.error('POST /api/sql/sync-snapshot failed:', error);
      res.status(500).json({ success: false, message: 'មិនអាចរក្សាទុកទិន្នន័យសង្ខេបបានទេ។' });
    }
  });

  app.get('/api/reports/attendance-detailed', (req, res) => {
    const db = loadDb();
    const todayYMD = getTodayYMD();
    const dateMode = String(req.query.dateMode || 'today');
    const statusFilter = String(req.query.statusFilter || 'ALL');
    const searchQuery = String(req.query.searchQuery || '').trim().toLowerCase();

    let rangeStart = todayYMD;
    let rangeEnd = todayYMD;
    if (dateMode === 'this_month') {
      rangeStart = `${todayYMD.slice(0, 8)}01`;
      rangeEnd = todayYMD;
    } else if (dateMode === 'custom') {
      rangeStart = String(req.query.startDate || todayYMD);
      rangeEnd = String(req.query.endDate || rangeStart);
      if (rangeEnd < rangeStart) {
        const tmp = rangeStart;
        rangeStart = rangeEnd;
        rangeEnd = tmp;
      }
      if (rangeEnd > todayYMD) rangeEnd = todayYMD;
    }

    const dates = rangeStart <= rangeEnd ? enumerateYMD(rangeStart, rangeEnd, 62) : [];
    const isSingleDay = dates.length === 1;
    const rows: any[] = [];

    for (let dIdx = dates.length - 1; dIdx >= 0; dIdx--) {
      const ymd = dates[dIdx];
      for (const emp of db.employees) {
        const department = [emp.duty, emp.subject].filter(Boolean).join(' - ') || emp.level || '-';
        if (
          searchQuery &&
          ![emp.nameKh, emp.id, emp.duty, emp.subject, emp.level, department]
            .join(' ')
            .toLowerCase()
            .includes(searchQuery)
        ) {
          continue;
        }
        const ev = evaluateEmployeeDay(db, emp, ymd, todayYMD);
        if (statusFilter === 'ABSENT' && !ev.isAbsent) continue;
        if (statusFilter === 'LATE' && !ev.isLate) continue;
        if (statusFilter === 'EARLY' && !ev.isEarly) continue;
        if (statusFilter === 'ON_TIME' && !ev.isOnTime) continue;
        if (statusFilter === 'ALL' && !isSingleDay && ev.isHolidayOrOff) continue;

        const statusTags: Array<{ code: string; label: string }> = [];
        const notes: string[] = [];
        if (ev.isAbsent) {
          statusTags.push({ code: 'ABSENT', label: 'អវត្តមាន' });
          notes.push('មិនបានចុះវត្តមាន');
        }
        if (ev.isLate) {
          statusTags.push({ code: 'LATE', label: 'មកយឺត' });
          ev.lateItems.forEach((it) => notes.push(`${it.session}៖ ${it.status}`));
        }
        if (ev.isEarly) {
          statusTags.push({ code: 'EARLY', label: 'ចេញមុន' });
          ev.earlyItems.forEach((it) => notes.push(`${it.session}៖ ${it.status}`));
        }
        if (ev.isPresent && !ev.isLate && !ev.isEarly) {
          statusTags.push({ code: 'PRESENT', label: 'ទាន់ពេល' });
          notes.push('ទាន់ពេល');
        }
        if (ev.isOnLeave) {
          statusTags.push({ code: 'LEAVE', label: 'សុំច្បាប់' });
          notes.push(ev.leaveMatch?.reason || 'ច្បាប់ឈប់សម្រាក');
        }
        if (ev.isOnMission) {
          statusTags.push({ code: 'MISSION', label: 'បេសកកម្ម' });
          notes.push(ev.missionMatch?.missionName || 'បេសកកម្ម');
        }
        if (ev.isHolidayOrOff) {
          statusTags.push({ code: 'OFF', label: 'ថ្ងៃឈប់' });
          notes.push(ev.offReason);
        }

        rows.push({
          date: ymd,
          dateKh: formatDateKhShort(ymd),
          empId: emp.id,
          empName: emp.nameKh,
          department,
          timeDetails:
            ev.realAtt.length > 0
              ? ev.realAtt.map((a) => `${a.session} (${a.type} ${a.time.slice(0, 5)})`).join(' | ')
              : '-',
          statusTags,
          isAbsent: ev.isAbsent,
          isLate: ev.isLate,
          isEarly: ev.isEarly,
          note: notes.join(' • '),
        });
      }
    }

    res.json({ success: true, rangeStart, rangeEnd, rows });
  });

  // ---------------- MASTER DATA SHEET (ADMIN ONLY) ----------------
  app.get('/api/master-data', (req, res) => {
    if (req.query.isAdmin !== 'true') {
      res.status(403).json({ success: false, message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចចូលប្រើ Master Data Sheet!' });
      return;
    }
    const db = loadDb();
    const { masterPass: _mp, telegramToken: _tt, ...safeSettings } = db.settings;
    res.json({
      success: true,
      settings: safeSettings,
      holidays: db.holidays,
      leaveSettings: db.leaveSettings,
      employees: db.employees,
      attendance: db.attendance,
      missions: db.missions,
      leaveHistory: db.leaveHistory,
      attachedCsv: getAttachedCsvInfo(),
      migrations: db.migrations || {},
    });
  });

  app.post('/api/master-data/settings', (req, res) => {
    const body = req.body || {};
    if (!body.isAdmin) {
      res.status(403).json({ success: false, message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចកែប្រែ Master Settings!' });
      return;
    }
    const db = loadDb();
    const { settings: nextSettings, holidays, leaveSettings, masterPass, orgInfo } = body;

    if (nextSettings && typeof nextSettings === 'object') {
      const { masterPass: _ignored, orgInfo: nestedOrg, globalDailySchedules: nestedSchedules, ...rest } = nextSettings;
      db.settings = {
        ...db.settings,
        ...rest,
        globalDailySchedules: nestedSchedules
          ? { ...(db.settings.globalDailySchedules || {}), ...nestedSchedules }
          : db.settings.globalDailySchedules,
        orgInfo: nestedOrg ? { ...db.settings.orgInfo, ...nestedOrg } : db.settings.orgInfo,
      };
    }
    if (orgInfo && typeof orgInfo === 'object') {
      db.settings.orgInfo = { ...db.settings.orgInfo, ...orgInfo };
    }
    if (masterPass && String(masterPass).trim()) {
      db.settings.masterPass = String(masterPass).trim();
    }
    if (Array.isArray(holidays)) {
      db.holidays = Array.from(new Set(holidays.map((h: any) => String(h).trim()).filter(Boolean))).sort();
    }
    if (leaveSettings && typeof leaveSettings === 'object') {
      db.leaveSettings = { ...db.leaveSettings, ...leaveSettings } as LeaveSettings;
    }

    saveDb(db);
    const { masterPass: _mp, telegramToken: _tt, ...safeSettings } = db.settings;
    res.json({
      success: true,
      message: 'បានរក្សាទុកការកំណត់ Master Configuration ជោគជ័យ!',
      settings: safeSettings,
      holidays: db.holidays,
      leaveSettings: db.leaveSettings,
    });
  });

  app.post('/api/master-data/staff', (req, res) => {
    const body = req.body || {};
    if (!body.isAdmin) {
      res.status(403).json({ success: false, message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចកែប្រែ Staff Master!' });
      return;
    }
    const db = loadDb();
    const staffRows = Array.isArray(body.staffRows) ? (body.staffRows as Partial<Employee>[]) : [];
    const deleteIds = Array.isArray(body.deleteIds) ? (body.deleteIds as string[]) : [];

    if (deleteIds.length > 0) {
      const delSet = new Set(deleteIds);
      const deletedNames = new Set(
        db.employees.filter((e) => delSet.has(e.id)).map((e) => normalizeName(e.nameKh))
      );
      db.employees = db.employees.filter((e) => !delSet.has(e.id));
      db.inforRecords = db.inforRecords.filter(
        (r) => !delSet.has(r.id) && !deletedNames.has(normalizeName(r.nameKh))
      );
    }

    let createdCount = 0;
    let updatedCount = 0;
    let nextEmpNum =
      db.employees.reduce((max, e) => {
        const m = String(e.id || '').match(/EMP-(\d+)/i);
        return m ? Math.max(max, parseInt(m[1], 10)) : max;
      }, 0) + 1;

    for (const row of staffRows) {
      const nameKh = cleanKhmerText(row.nameKh || '');
      if (!nameKh) continue;
      const cleanId = cleanKhmerText(row.id || '');
      let emp = db.employees.find(
        (e) => (cleanId && e.id === cleanId) || normalizeName(e.nameKh) === normalizeName(nameKh)
      );

      if (!emp) {
        const assignedId = cleanId || `EMP-${String(nextEmpNum++).padStart(3, '0')}`;
        emp = {
          id: assignedId,
          nameKh,
          nameLatin: cleanKhmerText(row.nameLatin || ''),
          gender: cleanKhmerText(row.gender || 'ប្រុស') || 'ប្រុស',
          dob: cleanKhmerText(row.dob || ''),
          level: cleanKhmerText(row.level || 'គ្រូបង្រៀន'),
          subject: cleanKhmerText(row.subject || ''),
          duty: cleanKhmerText(row.duty || 'គ្រូបង្រៀន') || 'គ្រូបង្រៀន',
          phone: cleanKhmerText(row.phone || ''),
          password: cleanKhmerText(row.password || '1234') || '1234',
          homeroomClass: cleanKhmerText(row.homeroomClass || ''),
          morningIn: row.morningIn || '07:00',
          morningOut: row.morningOut || '11:30',
          afternoonIn: row.afternoonIn || '13:30',
          afternoonOut: row.afternoonOut || '17:00',
          isDenied: Boolean(row.isDenied),
        };
        db.employees.push(emp);
        createdCount++;
      } else {
        if (cleanId) emp.id = cleanId;
        emp.nameKh = nameKh;
        if (row.nameLatin !== undefined) emp.nameLatin = cleanKhmerText(row.nameLatin);
        if (row.gender !== undefined) emp.gender = cleanKhmerText(row.gender) || emp.gender;
        if (row.dob !== undefined) emp.dob = cleanKhmerText(row.dob);
        if (row.level !== undefined) emp.level = cleanKhmerText(row.level);
        if (row.subject !== undefined) emp.subject = cleanKhmerText(row.subject);
        if (row.duty !== undefined) emp.duty = cleanKhmerText(row.duty) || emp.duty;
        if (row.phone !== undefined) emp.phone = cleanKhmerText(row.phone);
        if (row.password && String(row.password).trim()) emp.password = String(row.password).trim();
        if (row.homeroomClass !== undefined) emp.homeroomClass = cleanKhmerText(row.homeroomClass);
        if (row.morningIn) emp.morningIn = row.morningIn;
        if (row.morningOut) emp.morningOut = row.morningOut;
        if (row.afternoonIn) emp.afternoonIn = row.afternoonIn;
        if (row.afternoonOut) emp.afternoonOut = row.afternoonOut;
        if (row.isDenied !== undefined) emp.isDenied = Boolean(row.isDenied);
        updatedCount++;
      }

      // Sync bidirectionally with INFOR records
      const infor = db.inforRecords.find(
        (r) => (emp && r.id === emp.id) || normalizeName(r.nameKh) === normalizeName(emp.nameKh)
      );
      if (infor) {
        const vals = [...(infor.values || new Array(27).fill(''))];
        while (vals.length < 27) vals.push('');
        vals[0] = emp.id;
        vals[1] = emp.nameKh;
        vals[2] = emp.nameLatin;
        vals[3] = emp.gender;
        vals[4] = emp.dob;
        vals[5] = emp.level;
        vals[6] = emp.subject;
        vals[7] = emp.duty;
        vals[8] = emp.phone;
        vals[13] = emp.password;
        vals[15] = emp.homeroomClass;
        infor.id = emp.id;
        infor.nameKh = emp.nameKh;
        infor.values = vals;
      } else {
        const vals = new Array(27).fill('');
        vals[0] = emp.id;
        vals[1] = emp.nameKh;
        vals[2] = emp.nameLatin;
        vals[3] = emp.gender;
        vals[4] = emp.dob;
        vals[5] = emp.level;
        vals[6] = emp.subject;
        vals[7] = emp.duty;
        vals[8] = emp.phone;
        vals[12] = 'ឃុំស្រែណូយ ស្រុកវ៉ារិន ខេត្តសៀមរាប';
        vals[13] = emp.password;
        vals[15] = emp.homeroomClass;
        vals[24] = emp.isDenied ? 'ផ្អាកការងារ' : 'កំពុងបម្រើការងារ';
        const maxRow = db.inforRecords.reduce((m, r) => Math.max(m, r.rowNum || 6), 6);
        const rec: InforRecord = { rowNum: maxRow + 1, id: emp.id, nameKh: emp.nameKh, values: vals };
        db.inforRecords.push(rec);
      }
    }

    saveDb(db);
    res.json({
      success: true,
      message: `បានរក្សាទុកបញ្ជីបុគ្គលិក (កែប្រែ ${updatedCount} • បន្ថែម ${createdCount} • លុប ${deleteIds.length}) ជោគជ័យ!`,
      employees: db.employees,
    });
  });

  app.post('/api/master-data/import', (req, res) => {
    const body = req.body || {};
    if (!body.isAdmin) {
      res.status(403).json({ success: false, message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចនាំចូល Master Data!' });
      return;
    }
    const db = loadDb();
    const mode: 'merge' | 'replace' = body.mode === 'merge' ? 'merge' : 'replace';

    let summary;
    if (body.source === 'attached_v52') {
      summary = importAttachedV52Csv(db, mode);
    } else if (Array.isArray(body.rows)) {
      summary = importMasterRows(db, body.rows as MasterImportRowInput[], mode);
    } else if (typeof body.csvText === 'string' && body.csvText.trim()) {
      const parsedRows = parseCsvToMasterRows(body.csvText);
      summary = importMasterRows(db, parsedRows, mode);
    } else {
      res.status(400).json({ success: false, message: 'មិនមានទិន្នន័យ CSV ឬតារាងសម្រាប់នាំចូលទេ!' });
      return;
    }

    db.migrations = {
      ...(db.migrations || {}),
      v52CsvImported: true,
      v52ImportedAt: getNowDateTime(),
    };
    clearOldBackups(0);
    saveDb(db);

    res.json({
      success: true,
      message: `នាំចូលជោគជ័យ៖ បន្ថែមវត្តមាន ${summary.attendanceAdded} កំណត់ត្រា (រំលងស្ទួន ${summary.attendanceSkipped}) • បុគ្គលិកថ្មី ${summary.employeesCreated.length} • បេសកកម្ម ${summary.missionsSynced} • ច្បាប់ ${summary.leavesSynced}`,
      summary,
      attendance: db.attendance,
      employees: db.employees,
      missions: db.missions,
      leaveHistory: db.leaveHistory,
    });
  });

  app.post('/api/master-data/attendance/upsert', (req, res) => {
    const body = req.body || {};
    if (!body.isAdmin) {
      res.status(403).json({ success: false, message: 'មានតែ Admin ប៉ុណ្ណោះ!' });
      return;
    }
    const rec = body.record as Partial<AttendanceRecord> | undefined;
    if (!rec || !rec.date || !rec.employee) {
      res.status(400).json({ success: false, message: 'សូមបំពេញកាលបរិច្ឆេទ និងឈ្មោះបុគ្គលិក!' });
      return;
    }
    const db = loadDb();
    const cleanEmp = cleanKhmerText(rec.employee);
    if (rec.id) {
      const idx = db.attendance.findIndex((a) => a.id === rec.id);
      if (idx !== -1) {
        db.attendance[idx] = {
          ...db.attendance[idx],
          ...rec,
          employee: cleanEmp,
          session: cleanKhmerText(rec.session || db.attendance[idx].session),
          type: cleanKhmerText(rec.type || db.attendance[idx].type),
          status: cleanKhmerText(rec.status ?? db.attendance[idx].status),
          distance: cleanKhmerText(rec.distance ?? db.attendance[idx].distance),
          method: cleanKhmerText(rec.method ?? db.attendance[idx].method),
          reason: rec.reason !== undefined ? cleanKhmerText(rec.reason) : db.attendance[idx].reason,
        };
        db.attendance.sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
        saveDb(db);
        res.json({ success: true, message: 'បានកែប្រែកំណត់ត្រាវត្តមានជោគជ័យ!', record: db.attendance[idx] });
        return;
      }
    }

    const created: AttendanceRecord = {
      id: `ATT-MD-${Date.now()}`,
      date: rec.date,
      time: rec.time || '07:00:00',
      employee: cleanEmp,
      session: cleanKhmerText(rec.session || 'ពេលព្រឹក'),
      type: cleanKhmerText(rec.type || 'ចូល'),
      status: cleanKhmerText(rec.status || 'ទាន់ពេល'),
      distance: cleanKhmerText(rec.distance || '0 m'),
      method: cleanKhmerText(rec.method || 'Master Data'),
      reason: rec.reason ? cleanKhmerText(rec.reason) : undefined,
    };
    db.attendance.unshift(created);
    db.attendance.sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
    saveDb(db);
    res.json({ success: true, message: 'បានបន្ថែមកំណត់ត្រាវត្តមានជោគជ័យ!', record: created });
  });

  app.delete('/api/master-data/attendance/:id', (req, res) => {
    const isAdmin = req.query.isAdmin === 'true' || req.body?.isAdmin === true;
    if (!isAdmin) {
      res.status(403).json({ success: false, message: 'មានតែ Admin ប៉ុណ្ណោះ!' });
      return;
    }
    const db = loadDb();
    db.attendance = db.attendance.filter((a) => a.id !== req.params.id);
    saveDb(db);
    res.json({ success: true, message: 'បានលុបកំណត់ត្រាវត្តមានជោគជ័យ!' });
  });

  app.post('/api/master-data/restore', (req, res) => {
    const body = req.body || {};
    if (!body.isAdmin) {
      res.status(403).json({ success: false, message: 'មានតែ Admin ប៉ុណ្ណោះ!' });
      return;
    }
    const db = loadDb();
    const snap = body.snapshot || {};
    if (snap.settings && typeof snap.settings === 'object') {
      const { masterPass: snapPass, orgInfo: snapOrg, ...rest } = snap.settings;
      db.settings = {
        ...db.settings,
        ...rest,
        masterPass: snapPass && String(snapPass).trim() ? String(snapPass).trim() : db.settings.masterPass,
        orgInfo: snapOrg ? { ...db.settings.orgInfo, ...snapOrg } : db.settings.orgInfo,
      };
    }
    if (Array.isArray(snap.holidays)) db.holidays = snap.holidays;
    if (snap.leaveSettings && typeof snap.leaveSettings === 'object') db.leaveSettings = snap.leaveSettings;
    if (Array.isArray(snap.employees)) db.employees = snap.employees;
    if (Array.isArray(snap.attendance)) db.attendance = snap.attendance;
    if (Array.isArray(snap.missions)) db.missions = snap.missions;
    if (Array.isArray(snap.leaveHistory)) db.leaveHistory = snap.leaveHistory;
    clearOldBackups(0);
    saveDb(db);
    res.json({ success: true, message: 'បានស្ដារទិន្នន័យ Master Workbook ថ្មី និងលុបទិន្នន័យចាស់ជោគជ័យ!' });
  });

  // ---------------- ASCF SEC_SCHOOL (9-Page MoEYS Census Auto-Fill & Persistence) ----------------
  const DB_OWNED_SEC_PREFIXES = [
    's2a_',
    's2b_dis_',
    's2b_hlt_',
    's2b_vul_mig_',
    's2b_vul_orp_',
    's2b_vul_hiv_',
    's2b_vul_domv_',
    's2b_vul_labor_',
    's2b_vul_poor_',
    's2b_vul_total_',
    's2e_r2_',
    's2e_r5_',
    's2f_r0_',
    's2g_',
    's3b1_r0_',
    's3b1_r2_',
    's3b2_r0_',
    's4a_r',
    's4a_ex1_',
    's4b_r',
    's4c1_r1_',
    's4c1_r2_',
    's4c2_',
    's4d_',
    's4e_',
    'vd_',
  ];

  app.get('/api/sec-school', (_req, res) => {
    const db = loadDb();
    const { fields: autoData, summary } = computeSecSchoolAutoData(db);
    const savedData = db.secSchoolForm && typeof db.secSchoolForm === 'object' ? db.secSchoolForm : {};
    const cleanedSaved: Record<string, string | boolean> = {};
    for (const [k, v] of Object.entries(savedData)) {
      if (DB_OWNED_SEC_PREFIXES.some((p) => k.startsWith(p))) continue;
      cleanedSaved[k] = v;
    }
    const mergedData: Record<string, string | boolean> = { ...autoData, ...cleanedSaved };
    res.json({
      success: true,
      autoData,
      savedData,
      mergedData,
      summary,
      updatedAt: db.secSchoolUpdatedAt || '',
    });
  });

  app.post('/api/sec-school', (req, res) => {
    const body = req.body || {};
    const data = body.data;
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      res.status(400).json({ success: false, message: 'ទម្រង់ទិន្នន័យតារាង SEC_School មិនត្រឹមត្រូវ!' });
      return;
    }
    const sanitized: Record<string, string | boolean> = {};
    for (const [k, v] of Object.entries(data)) {
      if (typeof v === 'boolean') sanitized[k] = v;
      else if (v !== null && v !== undefined && String(v).trim() !== '') sanitized[k] = String(v);
    }
    const db = loadDb();
    db.secSchoolForm = sanitized;
    db.secSchoolUpdatedAt = getNowDateTime();
    saveDb(db);
    res.json({
      success: true,
      message: 'បានរក្សាទុកតារាង SEC_School ជោគជ័យ!',
      updatedAt: db.secSchoolUpdatedAt,
    });
  });

  app.post('/api/sec-school/autofill', (req, res) => {
    const body = req.body || {};
    const resetManual = Boolean(body.resetManual);
    const db = loadDb();
    const { fields: autoData, summary } = computeSecSchoolAutoData(db);
    const existing = !resetManual && db.secSchoolForm && typeof db.secSchoolForm === 'object' ? db.secSchoolForm : {};

    // Clear stale auto-computed DB keys before applying fresh DB counts so removed/changed records don't linger
    const mergedData: Record<string, string | boolean> = {};
    if (!resetManual) {
      for (const [k, v] of Object.entries(existing)) {
        if (DB_OWNED_SEC_PREFIXES.some((p) => k.startsWith(p))) continue;
        mergedData[k] = v;
      }
    }
    Object.assign(mergedData, autoData);

    db.secSchoolForm = mergedData;
    db.secSchoolUpdatedAt = getNowDateTime();
    saveDb(db);
    res.json({
      success: true,
      message: `បានទាញទិន្នន័យស្វ័យប្រវត្តិជោគជ័យ (សិស្ស ${summary.totalStudents} នាក់ • វិទ្យាសាស្ត្រ ${summary.scienceStudents} • សង្គម ${summary.socialStudents} • បុគ្គលិក ${summary.totalStaff} នាក់)!`,
      autoData,
      mergedData,
      summary,
      updatedAt: db.secSchoolUpdatedAt,
    });
  });

  // ---------------- ACADEMIC YEAR MANAGEMENT (2025-2026 .. 2029-2030) ----------------
  app.get('/api/academic-years', (_req, res) => {
    res.json({
      success: true,
      activeYear: getCurrentAcademicYear(),
      years: getAcademicYearSummaries(),
    });
  });

  app.post('/api/academic-year/copy-from', (req, res) => {
    const body = req.body || {};
    const sourceYear = String(body.sourceYear || '').trim();
    const targetYear = String(body.targetYear || getCurrentAcademicYear()).trim();
    try {
      const targetYearNorm = (targetYear || getCurrentAcademicYear()) as import('./src/utils/academicYear').AcademicYear;
      createRecoveryBackup(loadDbForYear(targetYearNorm), `pre-year-copy-${targetYearNorm}`);
      const result = copyDataBetweenAcademicYears({
        sourceYear,
        targetYear,
        includeStaff: Boolean(body.includeStaff),
        includeStudents: Boolean(body.includeStudents),
        promoteGrades: Boolean(body.promoteGrades),
        includeTimetable: Boolean(body.includeTimetable),
        includeScholarship: Boolean(body.includeScholarship),
      });
      res.json({
        success: true,
        message: `បានចម្លងទិន្នន័យពីឆ្នាំសិក្សា ${sourceYear} ទៅ ${targetYear} ជោគជ័យ! (សិស្ស ${result.studentsCopied} នាក់${result.studentsGraduated > 0 ? ` • បញ្ចប់ថ្នាក់ទី១២ ${result.studentsGraduated} នាក់` : ''})`,
        result,
        years: getAcademicYearSummaries(),
      });
    } catch (err: any) {
      res.status(400).json({
        success: false,
        message: err?.message || 'មិនអាចចម្លងទិន្នន័យឆ្លងឆ្នាំសិក្សាបានទេ!',
      });
    }
  });

  // ---------------- SCHOLARSHIP STUDENTS & POOR-CARD / MJJ / OTHER AUTO-IMPORT ----------------
  app.get('/api/scholarship', (req, res) => {
    const db = loadDb();
    const isAdmin = req.query.isAdmin === 'true';
    const assignedClasses = parseClassList(String(req.query.assignedClasses || ''));
    const allowedClasses = !isAdmin && assignedClasses.length > 0 ? assignedClasses : undefined;
    const activeYear = getCurrentAcademicYear();

    // Auto-populate poor-card & scholarship students on very first open so user immediately sees real data
    if (!Array.isArray(db.scholarshipStudents)) {
      syncScholarshipStudentsFromInfor(db, {
        program: 'ALL',
        mode: 'merge',
        academicYear: activeYear,
      });
      saveDb(db);
    }

    const { summary: poorPoolSummary } = getPoorCardPool(db, allowedClasses);
    let list = db.scholarshipStudents || [];
    if (allowedClasses) {
      const set = new Set(allowedClasses.map((c) => c.trim().toUpperCase()));
      list = list.filter((s) => {
        const cls = (s.className || '').trim().toUpperCase();
        return !cls || set.has(cls);
      });
    }

    res.json({
      success: true,
      academicYear: activeYear,
      students: list,
      poorPoolSummary,
    });
  });

  app.post('/api/scholarship/import-poor', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const isAdmin = Boolean(body.isAdmin);
    const assignedClasses = Array.isArray(body.assignedClasses)
      ? body.assignedClasses.map((c: unknown) => String(c || '').trim()).filter(Boolean)
      : parseClassList(String(body.assignedClasses || ''));
    const allowedClasses = !isAdmin && assignedClasses.length > 0 ? assignedClasses : undefined;
    const categories = Array.isArray(body.categories)
      ? body.categories.map((c: unknown) => String(c || '').trim()).filter(Boolean)
      : [];
    const grade = String(body.grade || 'ALL').trim();
    const className = String(body.className || 'ALL').trim();
    const searchName = String(body.searchName || '').trim();
    const mode = body.mode === 'merge' ? 'merge' : 'replace';

    const result = syncPoorCardStudentsToScholarship(db, {
      categories,
      grade,
      className,
      searchName,
      allowedClasses,
      mode,
      academicYear: getCurrentAcademicYear(),
    });
    saveDb(db);

    const { summary: poorPoolSummary } = getPoorCardPool(db, allowedClasses);
    let list = db.scholarshipStudents || [];
    if (allowedClasses) {
      const set = new Set(allowedClasses.map((c: string) => c.trim().toUpperCase()));
      list = list.filter((s) => {
        const cls = (s.className || '').trim().toUpperCase();
        return !cls || set.has(cls);
      });
    }

    const matchedCount = result.importedCount + result.updatedCount;
    const message =
      matchedCount === 0
        ? 'មិនរកឃើញសិស្សមានបណ្ណក្រីក្រតាមថ្នាក់ ឬឈ្មោះដែលបានជ្រើសទេ!'
        : `បានទាញយកសិស្សមានបណ្ណក្រីក្រជោគជ័យ (បន្ថែមថ្មី ${result.importedCount} នាក់ • ធ្វើបច្ចុប្បន្នភាព ${result.updatedCount} នាក់ • សរុប ${list.length} នាក់)!`;

    res.json({
      success: true,
      message,
      ...result,
      students: list,
      poorPoolSummary,
    });
  });

  app.post('/api/scholarship/import-from-students', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const isAdmin = Boolean(body.isAdmin);
    const assignedClasses = Array.isArray(body.assignedClasses)
      ? body.assignedClasses.map((c: unknown) => String(c || '').trim()).filter(Boolean)
      : parseClassList(String(body.assignedClasses || ''));
    const allowedClasses = !isAdmin && assignedClasses.length > 0 ? assignedClasses : undefined;
    const program = String(body.program || 'ALL').trim();
    const categories = Array.isArray(body.categories)
      ? body.categories.map((c: unknown) => String(c || '').trim()).filter(Boolean)
      : [];
    const grade = String(body.grade || 'ALL').trim();
    const className = String(body.className || 'ALL').trim();
    const searchName = String(body.searchName || '').trim();
    const mode = body.mode === 'merge' ? 'merge' : 'replace';

    const result = syncScholarshipStudentsFromInfor(db, {
      program,
      categories,
      grade,
      className,
      searchName,
      allowedClasses,
      mode,
      academicYear: getCurrentAcademicYear(),
    });
    saveDb(db);

    const { summary: poorPoolSummary } = getPoorCardPool(db, allowedClasses);
    let list = db.scholarshipStudents || [];
    if (allowedClasses) {
      const set = new Set(allowedClasses.map((c: string) => c.trim().toUpperCase()));
      list = list.filter((s) => {
        const cls = (s.className || '').trim().toUpperCase();
        return !cls || set.has(cls);
      });
    }

    const matchedCount = result.importedCount + result.updatedCount;
    const labelMap: Record<string, string> = {
      ALL: 'សិស្សអាហារូបករណ៍ និងសិស្សក្រីក្រ',
      POOR: 'សិស្សក្រីក្រ',
      MJJ: 'សិស្សអាហារូបករណ៍ មជជ',
      PB: 'សិស្សអាហារូបករណ៍ PB',
      PEACH: 'សិស្សអាហារូបករណ៍ Peach Foundation',
      OTHER: 'សិស្សអាហារូបករណ៍ផ្សេងៗ',
    };
    const progLabel = labelMap[program] || `សិស្សអាហារូបករណ៍ (${program})`;
    const message =
      matchedCount === 0
        ? `មិនទាន់មានទិន្នន័យ ${progLabel} ក្នុងព័ត៌មានសិស្សតាមតម្រងនេះទេ! សូមកំណត់ប្រភេទអាហារូបករណ៍ក្នុងទម្រង់ «កែប្រែព័ត៌មានសិស្ស» ជាមុនសិន។`
        : `បានទាញយក ${progLabel} ពីព័ត៌មានសិស្សជោគជ័យ (បន្ថែមថ្មី ${result.importedCount} នាក់ • ធ្វើបច្ចុប្បន្នភាព ${result.updatedCount} នាក់)!`;

    res.json({
      success: true,
      message,
      ...result,
      students: list,
      poorPoolSummary,
    });
  });

  app.post('/api/scholarship/import-mjj-excel', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const target = body.target === 'FUND' ? 'FUND' : 'ROSTER';
    const rows = Array.isArray(body.rows) ? body.rows : [];
    const isAdmin = Boolean(body.isAdmin);
    const assignedClasses = Array.isArray(body.assignedClasses)
      ? body.assignedClasses.map((c: unknown) => String(c || '').trim()).filter(Boolean)
      : parseClassList(String(body.assignedClasses || ''));
    const allowedClasses = !isAdmin && assignedClasses.length > 0 ? assignedClasses : undefined;

    if (rows.length === 0) {
      res.status(400).json({
        success: false,
        message: 'មិនមានទិន្នន័យសិស្សនៅក្នុងឯកសារ Excel នេះទេ!',
      });
      return;
    }

    const result = importMjjExcelRows(db, {
      target,
      rows,
      academicYear: getCurrentAcademicYear(),
      mode: body.mode === 'merge' ? 'merge' : 'replace',
    });
    saveDb(db);

    const { summary: poorPoolSummary } = getPoorCardPool(db, allowedClasses);
    let list = db.scholarshipStudents || [];
    if (allowedClasses) {
      const set = new Set(allowedClasses.map((c: string) => c.trim().toUpperCase()));
      list = list.filter((s) => {
        const cls = (s.className || '').trim().toUpperCase();
        return !cls || set.has(cls);
      });
    }

    const kindLabel =
      target === 'FUND' ? 'សិស្សដែលទទួលបានថវិកា មជជ' : 'បញ្ជីឈ្មោះសិស្សអាហារូបករណ៍ មជជ';

    res.json({
      success: true,
      message: `បានទាញយកពី Excel (${kindLabel}) ជោគជ័យ! បន្ថែមថ្មី ${result.importedCount} នាក់ • ធ្វើបច្ចុប្បន្នភាព ${result.updatedCount} នាក់ (ផ្គូផ្គងព័ត៌មានសិស្សសាលា ${result.matchedInforCount} នាក់)`,
      ...result,
      students: list,
      poorPoolSummary,
    });
  });

  app.post('/api/scholarship/update-mjj-fund', (req, res) => {
    const db = loadDb();
    const { id, mjjFundReceived, mjjFundAmount, mjjFundRound, mjjFundDate, mjjNote } =
      req.body || {};
    if (!id) {
      res.status(400).json({ success: false, message: 'មិនស្គាល់អត្តសញ្ញាណសិស្ស!' });
      return;
    }
    if (!Array.isArray(db.scholarshipStudents)) db.scholarshipStudents = [];
    const idx = db.scholarshipStudents.findIndex((s) => s.id === id);
    if (idx === -1) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញទិន្នន័យសិស្សនេះទេ!' });
      return;
    }

    const prev = db.scholarshipStudents[idx];
    const progs = Array.from(new Set([...(prev.scholarshipPrograms || []), 'មជជ']));
    const updated = {
      ...prev,
      scholarshipPrograms: progs,
      mjjFundReceived: Boolean(mjjFundReceived),
      mjjFundAmount: String(mjjFundAmount ?? prev.mjjFundAmount ?? '').trim(),
      mjjFundRound: String(mjjFundRound ?? prev.mjjFundRound ?? '').trim(),
      mjjFundDate: String(mjjFundDate ?? prev.mjjFundDate ?? '').trim(),
      mjjNote: String(mjjNote ?? prev.mjjNote ?? '').trim(),
    };
    db.scholarshipStudents[idx] = updated;
    saveDb(db);
    res.json({
      success: true,
      message: 'បានរក្សាទុកព័ត៌មានថវិកាអាហារូបករណ៍ មជជ ជោគជ័យ!',
      record: updated,
    });
  });

  app.post('/api/scholarship/save', (req, res) => {
    const db = loadDb();
    const record = req.body?.record;
    if (!record || typeof record !== 'object' || !String(record.studentName || '').trim()) {
      res.status(400).json({ success: false, message: 'សូមបញ្ចូលឈ្មោះសិស្សជាមុនសិន!' });
      return;
    }

    if (!Array.isArray(db.scholarshipStudents)) db.scholarshipStudents = [];
    const id = String(record.id || '').trim() || `SCH-${Date.now()}`;
    const progs = new Set<string>(Array.isArray(record.scholarshipPrograms) ? record.scholarshipPrograms : []);
    if (record.hasPoorCard) progs.add('សិស្សក្រីក្រ');
    if (record.scholarshipType && String(record.scholarshipType).trim()) {
      progs.add(String(record.scholarshipType).trim());
    }
    const cleanRec = {
      ...record,
      id,
      studentName: cleanKhmerText(String(record.studentName || '')),
      scholarshipPrograms: Array.from(progs),
      savedAt: getTodayYMD(),
    };

    const idx = db.scholarshipStudents.findIndex((s) => s.id === id);
    if (idx !== -1) {
      db.scholarshipStudents[idx] = { ...db.scholarshipStudents[idx], ...cleanRec };
    } else {
      db.scholarshipStudents.unshift(cleanRec);
    }

    saveDb(db);
    res.json({
      success: true,
      message: idx !== -1 ? 'បានកែប្រែ និងរក្សាទុកទិន្នន័យសិស្សអាហារូបករណ៍ជោគជ័យ!' : 'បានបន្ថែមសិស្សអាហារូបករណ៍ថ្មីជោគជ័យ!',
      record: idx !== -1 ? db.scholarshipStudents[idx] : cleanRec,
    });
  });

  app.delete('/api/scholarship/:id', (req, res) => {
    const db = loadDb();
    if (!Array.isArray(db.scholarshipStudents)) db.scholarshipStudents = [];
    const before = db.scholarshipStudents.length;
    db.scholarshipStudents = db.scholarshipStudents.filter((s) => s.id !== req.params.id);
    if (db.scholarshipStudents.length === before) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញទិន្នន័យសិស្សនេះទេ!' });
      return;
    }
    saveDb(db);
    res.json({ success: true, message: 'បានលុបឈ្មោះសិស្សចេញពីបញ្ជីអាហារូបករណ៍ជោគជ័យ!' });
  });

  app.get('/api/scholarship/mjj-portal', (_req, res) => {
    const db = loadDb();
    res.json({
      success: true,
      data: db.mjjPortal || null,
    });
  });

  app.post('/api/scholarship/mjj-portal/save', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const sheet1 = Array.isArray(body.sheet1) ? body.sheet1 : db.mjjPortal?.sheet1 || [];
    const sheet2 = Array.isArray(body.sheet2) ? body.sheet2 : db.mjjPortal?.sheet2 || [];
    const meta = {
      meta1Date: String(body.meta?.meta1Date ?? db.mjjPortal?.meta?.meta1Date ?? '19-11-2026'),
      meta1From: String(body.meta?.meta1From ?? db.mjjPortal?.meta?.meta1From ?? '01-12-2024'),
      meta1To: String(body.meta?.meta1To ?? db.mjjPortal?.meta?.meta1To ?? '12/24/2024'),
      meta2Month: String(body.meta?.meta2Month ?? db.mjjPortal?.meta?.meta2Month ?? 'ប្រចាំខែ 11-2026'),
    };
    db.mjjPortal = {
      sheet1,
      sheet2,
      meta,
      updatedAt: getNowDateTime(),
    };
    saveDb(db);
    res.json({
      success: true,
      data: db.mjjPortal,
      message: 'បានរក្សាទុកទិន្នន័យ មជជ ជោគជ័យ!',
    });
  });

  // ---------------- SMART LIBRARY & BARCODE API ----------------
  const calcLibraryHaversine = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
    const R = 6371000;
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  };

  const LIB_KH_DIGIT_MAP: Record<string, string> = {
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

  const LIB_KH_MONTH_MAP: Record<string, string> = {
    'មករា': '01',
    'កុម្ភៈ': '02',
    'កុម្ភះ': '02',
    'មីនា': '03',
    'មេសា': '04',
    'ឧសភា': '05',
    'មិថុនា': '06',
    'កក្កដា': '07',
    'សីហា': '08',
    'កញ្ញា': '09',
    'តុលា': '10',
    'វិច្ឆិកា': '11',
    'ធ្នូ': '12',
  };

  const normalizeDobForCompare = (raw: string): string => {
    if (!raw) return '';
    let s = String(raw)
      .trim()
      .replace(/[០-៩]/g, (ch) => LIB_KH_DIGIT_MAP[ch] ?? ch);

    // Replace Khmer month names with numeric month
    for (const [khM, numM] of Object.entries(LIB_KH_MONTH_MAP)) {
      if (s.includes(khM)) {
        s = s.replace(khM, `-${numM}-`);
      }
    }

    // Remove Khmer date words like ថ្ងៃទី, ខែ, ឆ្នាំ
    s = s.replace(/ថ្ងៃទី|ថ្ងៃ|ខែ|ឆ្នាំ/g, ' ').trim();

    // Pure 8-digit ddMMyyyy
    const digitsOnly = s.replace(/\D/g, '');
    if (digitsOnly.length === 8 && !/[-\/.]/.test(s)) {
      const dd = digitsOnly.slice(0, 2);
      const mm = digitsOnly.slice(2, 4);
      const yyyy = digitsOnly.slice(4, 8);
      return `${dd}-${mm}-${yyyy}`;
    }

    // Extract 3 numeric groups
    const parts = s.match(/\d+/g);
    if (parts && parts.length >= 3) {
      let a = parts[0];
      let b = parts[1];
      let c = parts[2];
      // YYYY-MM-DD
      if (a.length === 4) {
        return `${c.padStart(2, '0')}-${b.padStart(2, '0')}-${a}`;
      }
      // DD-MM-YYYY or DD-MM-YY
      if (c.length === 2) {
        const numYr = parseInt(c, 10);
        c = numYr > 40 ? `19${c}` : `20${c}`;
      }
      return `${a.padStart(2, '0')}-${b.padStart(2, '0')}-${c}`;
    }

    return digitsOnly;
  };

  const buildStudentDirectory = (db: import('./src/types').DatabaseSchema) => {
    const students = Array.isArray(db.studentsInfor) ? db.studentsInfor : [];
    const byClass: Record<
      string,
      Array<{ id: string; studentId: string; studentName: string; gender: string }>
    > = {};
    for (const s of students) {
      const cls = String(s.className || '').trim() || 'មិនទាន់កំណត់ថ្នាក់';
      const name = String(s.studentName || '').trim();
      if (!name) continue;
      if (!byClass[cls]) byClass[cls] = [];
      byClass[cls].push({
        id: s.id,
        studentId: s.studentId || s.id,
        studentName: name,
        gender: s.gender || '',
      });
    }
    const classes = Object.keys(byClass).sort((a, b) =>
      a.localeCompare(b, 'km', { numeric: true })
    );
    for (const cls of classes) {
      byClass[cls].sort((a, b) => a.studentName.localeCompare(b.studentName, 'km'));
    }
    return { classes, studentsByClass: byClass };
  };

  const createDefaultLibraryData = (): import('./src/types').LibraryData => {
    const today = getNowDateTime().slice(0, 10);
    return {
      books: [
        {
          id: 'BOOK-001',
          code: 'LIB-2026-001',
          title: 'ប្រវត្តិសាស្ត្រខ្មែរ',
          author: 'ត្រឹង ងា (ធ្នើរ H-01)',
          category: 'ប្រវត្តិសាស្ត្រ',
          status: 'available',
          borrower: '-',
          createdAt: today,
        },
        {
          id: 'BOOK-002',
          code: 'LIB-2026-002',
          title: 'មូលដ្ឋានគ្រឹះកូដ Python',
          author: 'ចាន់ តារា (ធ្នើរ IT-05)',
          category: 'ព័ត៌មានវិទ្យា',
          status: 'borrowed',
          borrower: 'សុខ ចាន់',
          borrowerId: 'STU-102',
          borrowerClass: '12A',
          borrowedAt: today,
          dueDate: today,
          createdAt: today,
        },
        {
          id: 'BOOK-003',
          code: 'LIB-2026-003',
          title: 'ចិត្តវិទ្យាគ្រប់គ្រង',
          author: 'លី សុភាព (ធ្នើរ M-03)',
          category: 'គ្រប់គ្រង',
          status: 'available',
          borrower: '-',
          createdAt: today,
        },
      ],
      members: [
        {
          id: 'MEM-102',
          memberCode: 'STU-102',
          name: 'សុខ ចាន់',
          role: 'សិស្ស',
          className: '12A',
          phone: '',
          createdAt: today,
        },
        {
          id: 'MEM-889',
          memberCode: 'STU-889',
          name: 'ជា សុផល',
          role: 'សិស្ស',
          className: '11A',
          phone: '',
          createdAt: today,
        },
      ],
      digitalItems: [
        {
          id: 'DIG-001',
          title: 'សៀវភៅសិក្សាគោល គណិតវិទ្យា ថ្នាក់ទី១២',
          author: 'ក្រសួងអប់រំ យុវជន និងកីឡា',
          category: 'គណិតវិទ្យា',
          format: 'PDF',
          url: 'https://moeys.gov.kh',
          description: 'ឯកសារសិក្សាសម្រាប់សិស្សវិទ្យាល័យត្រៀមប្រឡងបាក់ឌុប',
          addedAt: today,
        },
        {
          id: 'DIG-002',
          title: 'អក្សរសាស្ត្រខ្មែរ និងតែងសេចក្ដីវិទ្យាល័យ',
          author: 'នាយកដ្ឋានអភិវឌ្ឍកម្មវិធីសិក្សា',
          category: 'អក្សរសាស្ត្រខ្មែរ',
          format: 'E-Book',
          url: 'https://moeys.gov.kh',
          description: 'សៀវភៅជំនួយស្មារតីសម្រាប់ការសិក្សាស្រាវជ្រាវក្នុងបណ្ណាល័យ',
          addedAt: today,
        },
      ],
      transactions: [
        {
          id: 'TXN-001',
          bookCode: 'LIB-2026-002',
          bookTitle: 'មូលដ្ឋានគ្រឹះកូដ Python',
          memberName: 'សុខ ចាន់',
          memberCode: 'STU-102',
          className: '12A',
          action: 'BORROW',
          date: getNowDateTime(),
          dueDate: today,
          handledBy: 'បណ្ណារក្ស',
        },
      ],
      requests: [],
      classLoans: [],
      readerLogs: [],
      digitalVisits: [],
      librarians: [],
      geofenceRadiusMeters: 200,
      requireGeofence: true,
      qrToken: 'SRAENOY-LIB-QR-2026',
      updatedAt: getNowDateTime(),
    };
  };

  const ensureLibrary = (db: import('./src/types').DatabaseSchema): import('./src/types').LibraryData => {
    let dirty = false;
    if (!db.library) {
      db.library = createDefaultLibraryData();
      dirty = true;
    }
    if (!Array.isArray(db.library.requests)) db.library.requests = [];
    if (!Array.isArray(db.library.classLoans)) db.library.classLoans = [];
    if (!Array.isArray(db.library.readerLogs)) db.library.readerLogs = [];
    if (!Array.isArray(db.library.digitalVisits)) db.library.digitalVisits = [];
    if (!Array.isArray(db.library.librarians)) db.library.librarians = [];
    if (!Array.isArray(db.library.digitalItems)) db.library.digitalItems = [];
    if (typeof db.library.geofenceRadiusMeters !== 'number') {
      db.library.geofenceRadiusMeters = Math.max(db.settings?.maxDistIn || 150, 200);
    }
    if (typeof db.library.requireGeofence !== 'boolean') db.library.requireGeofence = true;
    if (!db.library.qrToken) db.library.qrToken = 'SRAENOY-LIB-QR-2026';

    const existingDigitalIds = new Set(db.library.digitalItems.map((d) => d.id));
    const existingDigitalUrls = new Set(
      db.library.digitalItems.map((d) => String(d.url || '').trim().toLowerCase())
    );
    const missingCurated = CURATED_DIGITAL_BOOKS.filter(
      (item) =>
        !existingDigitalIds.has(item.id) &&
        !existingDigitalUrls.has(String(item.url || '').trim().toLowerCase())
    );
    if (missingCurated.length > 0) {
      db.library.digitalItems = [...db.library.digitalItems, ...missingCurated];
      dirty = true;
    }

    if (dirty) {
      saveDb(db);
    }
    return db.library;
  };

  // --- PUBLIC STUDENT & GUEST LIBRARY PORTAL ENDPOINTS (Accessed via QR Code) ---
  const DEFAULT_LIBRARY_RULES = [
    '១. សូមរក្សាភាពស្ងៀមស្ងាត់ និងមិនត្រូវជជែកគ្នាឮៗ ឬបង្កសំឡេងរំខានក្នុងបណ្ណាល័យឡើយ។',
    '២. ហាមយកអាហារ ភេសជ្ជៈ ឬសម្ភារៈដែលធ្វើឱ្យប្រឡាក់សៀវភៅចូលក្នុងបន្ទប់អាន។',
    '៣. សូមថែរក្សាសៀវភៅឱ្យបានស្អាតបាត ហាមសរសេរ គូសវាស បត់សន្លឹក ឬហែកទំព័រសៀវភៅ។',
    '៤. សិស្សានុសិស្សអាចខ្ចីសៀវភៅបានតាមកាលកំណត់ និងត្រូវយកមកសងឱ្យទាន់ពេលវេលា។',
    '៥. ករណីធ្វើឱ្យសៀវភៅខូចខាត ឬបាត់បង់ អ្នកខ្ចីត្រូវជូនដំណឹងដល់បណ្ណារក្ស និងទទួលខុសត្រូវជំនួស ឬសងសំណងតាមគោលការណ៍សាលា។',
    '៦. ក្រោយអានរួច សូមទុកដាក់សៀវភៅ និងកៅអីឱ្យមានសណ្ដាប់ធ្នាប់ល្អតាមទូរកំណត់។',
  ];

  const DEFAULT_LIBRARY_CABINETS: import('./src/types').LibraryCabinet[] = [
    { id: 'CAB-A', code: 'ទូរ A', name: 'ទូរអក្សរសាស្ត្រខ្មែរ & ភាសាបរទេស', zone: 'តំបន់ខាងឆ្វេង', categories: ['អក្សរសាស្ត្រខ្មែរ', 'ភាសាបរទេស'], shelfCount: 5, row: 1, col: 1, color: '#1d4ed8' },
    { id: 'CAB-B', code: 'ទូរ B', name: 'ទូរគណិតវិទ្យា & វិទ្យាសាស្ត្រ', zone: 'តំបន់កណ្ដាល', categories: ['គណិតវិទ្យា', 'វិទ្យាសាស្ត្រ'], shelfCount: 5, row: 1, col: 2, color: '#047857' },
    { id: 'CAB-C', code: 'ទូរ C', name: 'ទូរប្រវត្តិសាស្ត្រ & ចំណេះដឹងទូទៅ', zone: 'តំបន់ខាងស្ដាំ', categories: ['ប្រវត្តិសាស្ត្រ', 'ចំណេះដឹងទូទៅ'], shelfCount: 5, row: 1, col: 3, color: '#b45309' },
    { id: 'CAB-D', code: 'ទូរ D', name: 'ទូរព័ត៌មានវិទ្យា & សៀវភៅសិក្សាគោល', zone: 'តំបន់ខាងក្រោយ', categories: ['ព័ត៌មានវិទ្យា', 'គ្រប់គ្រង', 'សៀវភៅសិក្សាគោល'], shelfCount: 6, row: 2, col: 1, color: '#6d28d9' },
  ];

  app.get('/api/library/public/init', (_req, res) => {
    const db = loadDb();
    const lib = ensureLibrary(db);
    const { classes, studentsByClass } = buildStudentDirectory(db);
    const cabinets = Array.isArray(lib.cabinets) && lib.cabinets.length > 0 ? lib.cabinets : DEFAULT_LIBRARY_CABINETS;
    const internalRules = Array.isArray(lib.internalRules) && lib.internalRules.length > 0 ? lib.internalRules : DEFAULT_LIBRARY_RULES;
    const booksLocationIndex = (lib.books || []).map((b) => ({
      id: b.id,
      code: b.code,
      title: b.title,
      author: b.author,
      category: b.category || '',
      source: b.source || '',
      publishYear: b.publishYear || '',
      cabinetId: b.cabinetId || '',
      shelfCode: b.shelfCode || '',
      status: b.status,
    }));
    res.json({
      success: true,
      orgInfo: db.settings.orgInfo,
      qrToken: lib.qrToken || 'SRAENOY-LIB-QR-2026',
      geofence: {
        lat: db.settings.latIn,
        lon: db.settings.lonIn,
        radiusMeters: lib.geofenceRadiusMeters || 200,
        requireGeofence: lib.requireGeofence !== false,
      },
      classes,
      studentsByClass,
      digitalItems: lib.digitalItems || [],
      cabinets,
      internalRules,
      booksLocationIndex,
      totalBooks: (lib.books || []).length,
      availableBooks: (lib.books || []).filter((b) => b.status === 'available').length,
    });
  });

  app.post('/api/library/public/verify-student', (req, res) => {
    const db = loadDb();
    const lib = ensureLibrary(db);
    const body = req.body || {};
    const className = String(body.className || '').trim();
    const studentId = String(body.studentId || '').trim();
    const dobInput = String(body.dobInput || '').trim();
    const lat = typeof body.lat === 'number' ? body.lat : null;
    const lon = typeof body.lon === 'number' ? body.lon : null;
    const previewBypass = Boolean(body.previewBypass);

    // 1. Campus Geofence Check
    let distanceMeters: number | null = null;
    if (lat !== null && lon !== null) {
      distanceMeters = calcLibraryHaversine(lat, lon, db.settings.latIn, db.settings.lonIn);
    }
    if (lib.requireGeofence !== false && !previewBypass) {
      const maxRadius = lib.geofenceRadiusMeters || 200;
      if (distanceMeters === null) {
        res.status(403).json({
          success: false,
          code: 'GPS_REQUIRED',
          message:
            'សូមបើកទីតាំង GPS លើទូរស័ព្ទ! តំណភ្ជាប់បណ្ណាល័យអាចប្រើប្រាស់បានតែនៅក្នុងបរិវេណសាលារៀនប៉ុណ្ណោះ។',
        });
        return;
      }
      if (distanceMeters > maxRadius) {
        res.status(403).json({
          success: false,
          code: 'OUT_OF_CAMPUS',
          distanceMeters,
          maxRadius,
          message: `អ្នកកំពុងស្ថិតនៅក្រៅបរិវេណសាលារៀន (${distanceMeters} ម៉ែត្រ — កំណត់អនុញ្ញាត ${maxRadius} ម៉ែត្រ)។ សូមចូលក្នុងបរិវេណសាលាដើម្បីស្កែនចូលបណ្ណាល័យ។`,
        });
        return;
      }
    }

    // 2. Student Lookup & DOB Verification
    const students = Array.isArray(db.studentsInfor) ? db.studentsInfor : [];
    const stu = students.find(
      (s) =>
        (s.id === studentId || s.studentId === studentId) &&
        (!className || String(s.className || '').trim() === className)
    );

    if (!stu) {
      res.status(400).json({
        success: false,
        message: 'ព័ត៌មានសិស្សមិនត្រឹមត្រូវ សូមសាកល្បងម្ដងទៀត',
      });
      return;
    }

    const inputNorm = normalizeDobForCompare(dobInput);
    const actualNorm = normalizeDobForCompare(stu.dob || '');
    if (!inputNorm || !actualNorm || inputNorm !== actualNorm) {
      res.status(400).json({
        success: false,
        message: 'ព័ត៌មានសិស្សមិនត្រឹមត្រូវ សូមសាកល្បងម្ដងទៀត',
      });
      return;
    }

    // 3. Log Reader Attendance (QR_SELF) — avoid duplicate entry within 5 mins on same day
    const nowDt = getNowDateTime();
    const today = nowDt.slice(0, 10);
    const timeStr = nowDt.slice(11, 19);
    const recentSame = (lib.readerLogs || []).find(
      (log) =>
        log.date === today &&
        log.studentId === stu.id &&
        log.method === 'QR_SELF' &&
        Math.abs(
          parseInt(timeStr.replace(/:/g, ''), 10) - parseInt((log.time || '00:00:00').replace(/:/g, ''), 10)
        ) < 500
    );

    if (!recentSame) {
      lib.readerLogs = [
        {
          id: `RLOG-${Date.now()}`,
          date: today,
          time: timeStr,
          studentId: stu.id,
          studentCode: stu.studentId || stu.id,
          studentName: stu.studentName,
          className: stu.className || className,
          method: 'QR_SELF',
          distanceMeters,
          recordedBy: 'ស្កែន QR ដោយផ្ទាល់',
        },
        ...(lib.readerLogs || []),
      ];
      lib.updatedAt = nowDt;
      saveDb(db);
    }

    const borrowedBooks = (lib.books || []).filter(
      (b) =>
        b.status === 'borrowed' &&
        (b.borrowerStudentId === stu.id ||
          b.borrowerId === stu.studentId ||
          b.borrower === stu.studentName)
    );
    const myRequests = (lib.requests || []).filter(
      (r) => r.studentId === stu.id || r.studentCode === stu.studentId
    );

    res.json({
      success: true,
      student: {
        id: stu.id,
        studentId: stu.studentId || stu.id,
        studentName: stu.studentName,
        className: stu.className || className,
        gender: stu.gender || '',
      },
      borrowedBooks,
      myRequests,
      digitalItems: lib.digitalItems || [],
      availableBooks: (lib.books || []).filter((b) => b.status === 'available'),
    });
  });

  // External Visitor / Guest Check-In via QR Code ("ខ្ញុំមិនមែនជាសិស្សទេ")
  app.post('/api/library/public/guest-checkin', (req, res) => {
    const db = loadDb();
    const lib = ensureLibrary(db);
    const body = req.body || {};
    const guestName = String(body.guestName || '').trim();
    const visitorRole = String(body.visitorRole || '').trim();
    const visitorOrganization = String(body.visitorOrganization || '').trim();
    const lat = typeof body.lat === 'number' ? body.lat : null;
    const lon = typeof body.lon === 'number' ? body.lon : null;
    const previewBypass = Boolean(body.previewBypass);

    if (!guestName || !visitorRole || !visitorOrganization) {
      res.status(400).json({
        success: false,
        message: 'សូមបញ្ចូលឈ្មោះ តួនាទី និងអង្គភាពរបស់អ្នកឱ្យបានគ្រប់គ្រាន់!',
      });
      return;
    }

    let distanceMeters: number | null = null;
    if (lat !== null && lon !== null) {
      distanceMeters = calcLibraryHaversine(lat, lon, db.settings.latIn, db.settings.lonIn);
    }
    if (lib.requireGeofence !== false && !previewBypass) {
      const maxRadius = lib.geofenceRadiusMeters || 200;
      if (distanceMeters === null) {
        res.status(403).json({
          success: false,
          code: 'GPS_REQUIRED',
          message:
            'សូមបើកទីតាំង GPS លើទូរស័ព្ទ! តំណភ្ជាប់បណ្ណាល័យអាចប្រើប្រាស់បានតែនៅក្នុងបរិវេណសាលារៀនប៉ុណ្ណោះ។',
        });
        return;
      }
      if (distanceMeters > maxRadius) {
        res.status(403).json({
          success: false,
          code: 'OUT_OF_CAMPUS',
          distanceMeters,
          maxRadius,
          message: `អ្នកកំពុងស្ថិតនៅក្រៅបរិវេណសាលារៀន (${distanceMeters} ម៉ែត្រ — កំណត់អនុញ្ញាត ${maxRadius} ម៉ែត្រ)។`,
        });
        return;
      }
    }

    const nowDt = getNowDateTime();
    const today = nowDt.slice(0, 10);
    const timeStr = nowDt.slice(11, 19);
    const guestId = `GUEST-${guestName.toLowerCase().replace(/\s+/g, '-')}`;

    lib.readerLogs = [
      {
        id: `RLOG-${Date.now()}`,
        date: today,
        time: timeStr,
        studentId: guestId,
        studentCode: 'ភ្ញៀវ/អ្នកក្រៅ',
        studentName: guestName,
        className: `${visitorRole} · ${visitorOrganization}`,
        visitorType: 'GUEST',
        visitorRole,
        visitorOrganization,
        method: 'GUEST_QR',
        distanceMeters,
        recordedBy: 'ស្កែន QR (អ្នកក្រៅ)',
      },
      ...(lib.readerLogs || []),
    ];
    lib.updatedAt = nowDt;
    saveDb(db);

    const borrowedBooks = (lib.books || []).filter(
      (b) =>
        b.status === 'borrowed' &&
        (b.borrowerStudentId === guestId || b.borrower === guestName)
    );
    const myRequests = (lib.requests || []).filter(
      (r) => r.studentId === guestId || r.studentName === guestName
    );

    res.json({
      success: true,
      guest: {
        id: guestId,
        studentId: guestId,
        studentName: guestName,
        className: `${visitorRole} · ${visitorOrganization}`,
        visitorRole,
        visitorOrganization,
        gender: '',
      },
      borrowedBooks,
      myRequests,
      digitalItems: lib.digitalItems || [],
      availableBooks: (lib.books || []).filter((b) => b.status === 'available'),
    });
  });

  app.get('/api/library/public/book/:code', (req, res) => {
    const db = loadDb();
    const lib = ensureLibrary(db);
    const clean = decodeURIComponent(req.params.code || '').trim().toUpperCase();
    const book = (lib.books || []).find((b) => b.code.toUpperCase() === clean);
    if (!book) {
      res.status(404).json({
        success: false,
        message: `រកមិនឃើញសៀវភៅលេខកូដ ${clean} ក្នុងប្រព័ន្ធបណ្ណាល័យទេ!`,
      });
      return;
    }
    res.json({ success: true, book });
  });

  app.get('/api/library/public/student-state', (req, res) => {
    const db = loadDb();
    const lib = ensureLibrary(db);
    const studentId = String(req.query.studentId || '').trim();
    const studentName = String(req.query.studentName || '').trim();
    if (!studentId) {
      res.status(400).json({ success: false, message: 'ខ្វះលេខសម្គាល់អ្នកប្រើប្រាស់' });
      return;
    }
    const borrowedBooks = (lib.books || []).filter(
      (b) =>
        b.status === 'borrowed' &&
        (b.borrowerStudentId === studentId ||
          b.borrowerId === studentId ||
          (studentName && b.borrower === studentName))
    );
    const myRequests = (lib.requests || []).filter(
      (r) =>
        r.studentId === studentId ||
        r.studentCode === studentId ||
        (studentName && r.studentName === studentName)
    );
    res.json({
      success: true,
      borrowedBooks,
      myRequests,
      availableBooks: (lib.books || []).filter((b) => b.status === 'available'),
      digitalItems: lib.digitalItems || [],
    });
  });

  app.post('/api/library/public/request', (req, res) => {
    const db = loadDb();
    const lib = ensureLibrary(db);
    const body = req.body || {};
    const type = body.type as
      | 'BORROW'
      | 'RETURN'
      | 'RENEW'
      | 'TEACHING_BORROW'
      | 'HOMEROOM_TEXTBOOK';
    const requesterRole = (body.requesterRole || 'STUDENT') as 'STUDENT' | 'STAFF' | 'GUEST';
    const studentId = String(body.studentId || '').trim();
    const studentCode = String(body.studentCode || studentId).trim();
    const studentName = String(body.studentName || '').trim();
    const className = String(body.className || '').trim();
    const visitorRole = body.visitorRole ? String(body.visitorRole).trim() : undefined;
    const visitorOrganization = body.visitorOrganization
      ? String(body.visitorOrganization).trim()
      : undefined;
    const requestedDueDate = String(body.requestedDueDate || '').trim();
    const returnMonth = String(body.returnMonth || '').trim();
    const today = getNowDateTime().slice(0, 10);

    if (!['BORROW', 'RETURN', 'RENEW', 'TEACHING_BORROW', 'HOMEROOM_TEXTBOOK'].includes(type)) {
      res.status(400).json({ success: false, message: 'ប្រភេទសំណើមិនត្រឹមត្រូវ!' });
      return;
    }

    // Handle Staff Class Loans (TEACHING_BORROW & HOMEROOM_TEXTBOOK)
    if (type === 'TEACHING_BORROW' || type === 'HOMEROOM_TEXTBOOK') {
      const rawItems = Array.isArray(body.customItems) ? body.customItems : [];
      const cleanedItems: import('./src/types').LibraryRequestBookItem[] = rawItems
        .map((it: Record<string, unknown>, idx: number) => {
          const title = String(it?.title || '').trim();
          const code = String(it?.code || `CUSTOM-${idx + 1}`).trim();
          const quantity = Math.max(1, Math.min(500, parseInt(String(it?.quantity || 1), 10) || 1));
          return {
            bookId: String(it?.bookId || `ITEM-${Date.now()}-${idx}`),
            code,
            title,
            quantity,
            subject: title,
          };
        })
        .filter((it: import('./src/types').LibraryRequestBookItem) => Boolean(it.title));

      if (!studentName || cleanedItems.length === 0) {
        res.status(400).json({
          success: false,
          message: 'សូមបញ្ចូលឈ្មោះសៀវភៅ/មុខវិជ្ជា និងចំនួនសៀវភៅយ៉ាងតិច ១ ប្រភេទ!',
        });
        return;
      }

      if (type === 'TEACHING_BORROW' && !requestedDueDate) {
        res.status(400).json({ success: false, message: 'សូមជ្រើសរើសថ្ងៃសងត្រឡប់!' });
        return;
      }
      if (type === 'HOMEROOM_TEXTBOOK' && !returnMonth) {
        res.status(400).json({ success: false, message: 'សូមជ្រើសរើសខែសងត្រឡប់មកវិញ!' });
        return;
      }

      const totalTypes = cleanedItems.length;
      const totalCopies = cleanedItems.reduce((sum, item) => sum + (item.quantity || 1), 0);

      const newReq: import('./src/types').LibraryRequest = {
        id: `LREQ-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
        type,
        requesterRole: 'STAFF',
        studentId: studentId || `STAFF-${studentName}`,
        studentCode: studentCode || 'បុគ្គលិក',
        studentName,
        className: className || '-',
        books: cleanedItems,
        totalTypes,
        totalCopies,
        requestedBorrowDate: today,
        requestedDueDate: type === 'TEACHING_BORROW' ? requestedDueDate : undefined,
        returnMonth: type === 'HOMEROOM_TEXTBOOK' ? returnMonth : undefined,
        status: 'PENDING',
        createdAt: getNowDateTime(),
      };

      lib.requests = [newReq, ...(lib.requests || [])];
      lib.updatedAt = getNowDateTime();
      const bulkTitle =
        type === 'TEACHING_BORROW'
          ? '📚 សំណើខ្ចីសៀវភៅសម្រាប់បង្រៀនថ្មី'
          : '📚 សំណើខ្ចីសៀវភៅសិក្សាគោលសម្រាប់ថ្នាក់';
      const bulkMsg = `${studentName}${className ? ` (ថ្នាក់ ${className})` : ''} បានស្នើខ្ចី ${totalTypes} ប្រភេទ (${totalCopies} ក្បាល)${
        type === 'TEACHING_BORROW' ? ` · ថ្ងៃសង៖ ${requestedDueDate}` : ` · ខែសង៖ ${returnMonth}`
      }`;
      db.notifications.unshift({
        id: `NOTIF-LIB-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        createdAt: getNowDateTime(),
        targetUser: 'LIBRARIANS',
        title: bulkTitle,
        message: bulkMsg,
        type: 'LIBRARY',
        refId: newReq.id,
        senderName: studentName,
        readBy: [],
      });
      saveDb(db);

      void sendWebPushToRecipients({
        targetUser: 'ADMIN',
        title: bulkTitle,
        body: bulkMsg,
        type: 'LIBRARY',
        tag: `lib-req-${newReq.id}`,
      }).catch(() => {});
      (lib.librarians || []).forEach((librarianName) => {
        void sendWebPushToUser({
          userName: librarianName,
          title: bulkTitle,
          body: bulkMsg,
          type: 'LIBRARY',
          tag: `lib-req-${newReq.id}`,
        }).catch(() => {});
      });

      res.json({
        success: true,
        request: newReq,
        message:
          type === 'TEACHING_BORROW'
            ? `បានផ្ញើសំណើខ្ចីសៀវភៅសម្រាប់បង្រៀន (${totalTypes} ប្រភេទ · ${totalCopies} ក្បាល) រង់ចាំបណ្ណារក្សយល់ព្រម!`
            : `បានផ្ញើសំណើខ្ចីសៀវភៅសិក្សាគោលសម្រាប់ថ្នាក់ ${className} (${totalTypes} មុខវិជ្ជា · ${totalCopies} ក្បាល) រង់ចាំបណ្ណារក្ស/អនុរក្សយល់ព្រម!`,
      });
      return;
    }

    // Standard Barcode BORROW / RETURN / RENEW (Student, Staff Personal, or Guest)
    const bookCodes: string[] = Array.isArray(body.bookCodes)
      ? body.bookCodes.map((c: unknown) => String(c || '').trim().toUpperCase()).filter(Boolean)
      : [];

    if (!studentId || !studentName || bookCodes.length === 0) {
      res.status(400).json({ success: false, message: 'សូមជ្រើសរើសសៀវភៅយ៉ាងតិច ១ ក្បាលជាមុនសិន!' });
      return;
    }

    const uniqueCodes = Array.from(new Set(bookCodes));
    const matchedBooks = uniqueCodes
      .map((code) => (lib.books || []).find((b) => b.code.toUpperCase() === code))
      .filter((b): b is import('./src/types').LibraryBook => Boolean(b));

    if (matchedBooks.length === 0) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញសៀវភៅក្នុងប្រព័ន្ធទេ!' });
      return;
    }

    // Validate 5-day max return date for BORROW & RENEW
    if (type === 'BORROW' || type === 'RENEW') {
      if (!requestedDueDate) {
        res.status(400).json({ success: false, message: 'សូមជ្រើសរើសថ្ងៃសងត្រឡប់!' });
        return;
      }
      const startMs = new Date(`${today}T00:00:00`).getTime();
      const endMs = new Date(`${requestedDueDate}T00:00:00`).getTime();
      const diffDays = Math.round((endMs - startMs) / (1000 * 60 * 60 * 24));
      if (Number.isNaN(diffDays) || diffDays < 0 || diffDays > 5) {
        res.status(400).json({
          success: false,
          message: 'ថ្ងៃសងត្រឡប់អាចជ្រើសរើសបានយ៉ាងយូរ ៥ ថ្ងៃគិតពីថ្ងៃនេះប៉ុណ្ណោះ!',
        });
        return;
      }
    }

    if (type === 'BORROW') {
      const currentBorrowedCount = (lib.books || []).filter(
        (b) =>
          b.status === 'borrowed' &&
          (b.borrowerStudentId === studentId || b.borrowerId === studentCode)
      ).length;
      const pendingBorrowCount = (lib.requests || [])
        .filter((r) => r.type === 'BORROW' && r.status === 'PENDING' && r.studentId === studentId)
        .reduce((sum, r) => sum + r.books.length, 0);

      if (uniqueCodes.length > 5 || currentBorrowedCount + pendingBorrowCount + matchedBooks.length > 5) {
        res.status(400).json({
          success: false,
          message: `អាចខ្ចីសៀវភៅបានយ៉ាងច្រើន ៥ ក្បាលប៉ុណ្ណោះ! (បច្ចុប្បន្នកំពុងខ្ចី/រង់ចាំ ${currentBorrowedCount + pendingBorrowCount} ក្បាល)`,
        });
        return;
      }

      const unavailable = matchedBooks.filter((b) => b.status !== 'available');
      if (unavailable.length > 0) {
        res.status(400).json({
          success: false,
          message: `សៀវភៅ «${unavailable[0].title}» កំពុងត្រូវបានខ្ចីរួចហើយ!`,
        });
        return;
      }
    }

    const newReq: import('./src/types').LibraryRequest = {
      id: `LREQ-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      type,
      requesterRole,
      studentId,
      studentCode,
      studentName,
      className,
      visitorRole,
      visitorOrganization,
      books: matchedBooks.map((b) => ({
        bookId: b.id,
        code: b.code,
        title: b.title,
        author: b.author,
        quantity: 1,
      })),
      totalTypes: matchedBooks.length,
      totalCopies: matchedBooks.length,
      requestedBorrowDate: today,
      requestedDueDate: type === 'RETURN' ? undefined : requestedDueDate,
      status: 'PENDING',
      createdAt: getNowDateTime(),
    };

    lib.requests = [newReq, ...(lib.requests || [])];
    lib.updatedAt = getNowDateTime();
    const reqActionKh =
      type === 'BORROW' ? 'ខ្ចីសៀវភៅ' : type === 'RETURN' ? 'សងសៀវភៅ' : 'ខ្ចីបន្តសៀវភៅ';
    const roleKh =
      requesterRole === 'STAFF'
        ? 'បុគ្គលិក'
        : requesterRole === 'GUEST'
          ? 'ភ្ញៀវខាងក្រៅ'
          : `សិស្ស ${className || ''}`.trim();
    const reqTitle = `📚 សំណើ${reqActionKh}បណ្ណាល័យថ្មី`;
    const reqMsg = `${studentName} (${roleKh}) បានស្នើ${reqActionKh} ${matchedBooks.length} ក្បាល៖ ${matchedBooks
      .map((b) => b.title)
      .slice(0, 3)
      .join(', ')}${matchedBooks.length > 3 ? '...' : ''}`;
    db.notifications.unshift({
      id: `NOTIF-LIB-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      createdAt: getNowDateTime(),
      targetUser: 'LIBRARIANS',
      title: reqTitle,
      message: reqMsg,
      type: 'LIBRARY',
      refId: newReq.id,
      senderName: studentName,
      readBy: [],
    });
    saveDb(db);

    void sendWebPushToRecipients({
      targetUser: 'ADMIN',
      title: reqTitle,
      body: reqMsg,
      type: 'LIBRARY',
      tag: `lib-req-${newReq.id}`,
    }).catch(() => {});
    (lib.librarians || []).forEach((librarianName) => {
      void sendWebPushToUser({
        userName: librarianName,
        title: reqTitle,
        body: reqMsg,
        type: 'LIBRARY',
        tag: `lib-req-${newReq.id}`,
      }).catch(() => {});
    });

    res.json({
      success: true,
      request: newReq,
      message:
        type === 'BORROW'
          ? 'បានផ្ញើសំណើខ្ចីសៀវភៅជោគជ័យ! សូមរង់ចាំបណ្ណារក្ស ឬ Admin ពិនិត្យ និងអនុម័ត។'
          : type === 'RETURN'
            ? 'បានផ្ញើសំណើសងសៀវភៅជោគជ័យ! សូមយកសៀវភៅជូនបណ្ណារក្សពិនិត្យ និងចុចទទួល។'
            : 'បានផ្ញើសំណើខ្ចីបន្តជោគជ័យ! សូមរង់ចាំបណ្ណារក្ស ឬ Admin អនុម័ត។',
    });
  });

  // --- STAFF LIBRARY ENDPOINTS (Read/Personal Borrow/Class Teaching/Homeroom Textbooks) ---
  app.get('/api/library/staff/state', (req, res) => {
    const db = loadDb();
    const lib = ensureLibrary(db);
    const staffName = String(req.query.staffName || '').trim();
    const { classes } = buildStudentDirectory(db);
    const staffId = `STAFF-${staffName}`;
    const librarians = Array.isArray(lib.librarians) ? lib.librarians : [];
    const staffSession = staffName ? buildUserSession(db, staffName, false) : null;
    const isLibrarian = Boolean(
      staffName && (librarians.includes(staffName) || staffSession?.allowedTabs?.includes('library'))
    );

    const borrowedBooks = (lib.books || []).filter(
      (b) =>
        b.status === 'borrowed' &&
        (b.borrowerStudentId === staffId || (staffName && b.borrower === staffName))
    );
    const myRequests = (lib.requests || []).filter(
      (r) => r.studentId === staffId || (staffName && r.studentName === staffName)
    );
    const myClassLoans = (lib.classLoans || []).filter(
      (l) => staffName && l.staffName === staffName
    );
    const myReaderLogs = (lib.readerLogs || [])
      .filter((l) => staffName && l.studentName === staffName)
      .slice(0, 30);

    res.json({
      success: true,
      isLibrarian,
      librarians,
      qrToken: lib.qrToken || 'SRAENOY-LIB-QR-2026',
      geofence: {
        lat: db.settings.latIn,
        lon: db.settings.lonIn,
        radiusMeters: lib.geofenceRadiusMeters || 200,
        requireGeofence: lib.requireGeofence !== false,
      },
      classes,
      borrowedBooks,
      myRequests,
      myClassLoans,
      myReaderLogs,
      availableBooks: (lib.books || []).filter((b) => b.status === 'available'),
      allBooks: lib.books || [],
      digitalItems: lib.digitalItems || [],
    });
  });

  app.post('/api/library/staff/checkin', (req, res) => {
    const db = loadDb();
    const lib = ensureLibrary(db);
    const body = req.body || {};
    const staffName = String(body.staffName || '').trim();
    const staffRole = String(body.staffRole || 'បុគ្គលិក/គ្រូបង្រៀន').trim();
    const method = (body.method === 'STAFF_QR' ? 'STAFF_QR' : 'STAFF_BUTTON') as
      | 'STAFF_QR'
      | 'STAFF_BUTTON';
    const qrRaw = String(body.qrRaw || '').trim();
    const lat = typeof body.lat === 'number' ? body.lat : null;
    const lon = typeof body.lon === 'number' ? body.lon : null;

    if (!staffName) {
      res.status(400).json({ success: false, message: 'ខ្វះឈ្មោះបុគ្គលិក!' });
      return;
    }

    if (method === 'STAFF_QR' && qrRaw) {
      const expectedToken = lib.qrToken || 'SRAENOY-LIB-QR-2026';
      if (!qrRaw.includes('library=checkin') && !qrRaw.includes(expectedToken)) {
        res.status(400).json({
          success: false,
          message: 'QR Code នេះមិនមែនជា QR Code ចូលបណ្ណាល័យទេ!',
        });
        return;
      }
    }

    let distanceMeters: number | null = null;
    if (lat !== null && lon !== null) {
      distanceMeters = calcLibraryHaversine(lat, lon, db.settings.latIn, db.settings.lonIn);
      const maxRadius = lib.geofenceRadiusMeters || 200;
      if (lib.requireGeofence !== false && distanceMeters > maxRadius) {
        res.status(403).json({
          success: false,
          distanceMeters,
          maxRadius,
          message: `អ្នកកំពុងស្ថិតនៅក្រៅបរិវេណសាលារៀន (${distanceMeters} ម៉ែត្រ — កំណត់អនុញ្ញាត ${maxRadius} ម៉ែត្រ)។`,
        });
        return;
      }
    }

    const nowDt = getNowDateTime();
    const entry: import('./src/types').LibraryReaderLog = {
      id: `RLOG-${Date.now()}`,
      date: nowDt.slice(0, 10),
      time: nowDt.slice(11, 19),
      studentId: `STAFF-${staffName}`,
      studentCode: 'បុគ្គលិក',
      studentName: staffName,
      className: staffRole,
      visitorType: 'STAFF',
      visitorRole: staffRole,
      method,
      distanceMeters,
      recordedBy: method === 'STAFF_QR' ? 'បុគ្គលិកស្កែន QR' : 'បុគ្គលិកចុចចូលអាន',
    };

    lib.readerLogs = [entry, ...(lib.readerLogs || [])];
    lib.updatedAt = nowDt;
    saveDb(db);

    res.json({
      success: true,
      entry,
      message: `បានកត់ត្រាការចូលអានបណ្ណាល័យរបស់លោក/លោកស្រី ${staffName} ជោគជ័យ!`,
    });
  });

  // --- LIBRARIAN & ADMIN LIBRARY ENDPOINTS ---
  app.get('/api/library', (_req, res) => {
    const db = loadDb();
    const lib = ensureLibrary(db);
    const { classes, studentsByClass } = buildStudentDirectory(db);
    res.json({
      success: true,
      data: lib,
      schoolCoords: {
        lat: db.settings.latIn,
        lon: db.settings.lonIn,
      },
      classes,
      studentsByClass,
    });
  });

  app.post('/api/library/save', (req, res) => {
    const db = loadDb();
    const current = ensureLibrary(db);
    const body = req.body || {};
    db.library = {
      books: Array.isArray(body.books) ? body.books : current.books,
      members: Array.isArray(body.members) ? body.members : current.members,
      digitalItems: Array.isArray(body.digitalItems) ? body.digitalItems : current.digitalItems,
      transactions: Array.isArray(body.transactions) ? body.transactions : current.transactions,
      requests: Array.isArray(body.requests) ? body.requests : current.requests || [],
      classLoans: Array.isArray(body.classLoans) ? body.classLoans : current.classLoans || [],
      readerLogs: Array.isArray(body.readerLogs) ? body.readerLogs : current.readerLogs || [],
      digitalVisits: Array.isArray(body.digitalVisits) ? body.digitalVisits : current.digitalVisits || [],
      librarians: Array.isArray(body.librarians)
        ? body.librarians.map((n: unknown) => String(n || '').trim()).filter(Boolean)
        : current.librarians || [],
      cabinets: Array.isArray(body.cabinets) ? body.cabinets : current.cabinets || DEFAULT_LIBRARY_CABINETS,
      internalRules: Array.isArray(body.internalRules)
        ? body.internalRules.map((r: unknown) => String(r || '').trim()).filter(Boolean)
        : current.internalRules || DEFAULT_LIBRARY_RULES,
      lastOverdueReminderDate:
        typeof body.lastOverdueReminderDate === 'string'
          ? body.lastOverdueReminderDate
          : current.lastOverdueReminderDate,
      geofenceRadiusMeters:
        typeof body.geofenceRadiusMeters === 'number'
          ? body.geofenceRadiusMeters
          : current.geofenceRadiusMeters || 200,
      requireGeofence:
        typeof body.requireGeofence === 'boolean'
          ? body.requireGeofence
          : current.requireGeofence !== false,
      qrToken: typeof body.qrToken === 'string' && body.qrToken.trim() ? body.qrToken.trim() : current.qrToken || 'SRAENOY-LIB-QR-2026',
      updatedAt: getNowDateTime(),
    };
    saveDb(db);
    res.json({
      success: true,
      data: db.library,
      message: 'បានរក្សាទុកទិន្នន័យបណ្ណាល័យជោគជ័យ!',
    });
  });

  // Bulk import books from Excel/structured generator with automatic sequential QR IDs
  app.post('/api/library/bulk-import', (req, res) => {
    const db = loadDb();
    const lib = ensureLibrary(db);
    const body = req.body || {};
    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0 || items.length > 2000) {
      res.status(400).json({
        success: false,
        message: 'សូមបញ្ចូលបញ្ជីសៀវភៅពី ១ ដល់ ២០០០ ក្បាលក្នុងមួយលើក!',
      });
      return;
    }

    if (body.mode !== 'merge') {
      lib.books = [];
    }

    const existingCodes = new Set((lib.books || []).map((b) => String(b.code || '').toUpperCase()));
    const nowDt = getNowDateTime();
    const nowDate = nowDt.slice(0, 10);
    const createdBooks: import('./src/types').LibraryBook[] = [];

    const makeTypeTag = (cat: string, bookKind?: string) => {
      if (bookKind === 'textbook') return 'TBK';
      const c = String(cat || '');
      if (c.includes('ខ្មែរ')) return 'KHM';
      if (c.includes('គណិត')) return 'MTH';
      if (c.includes('វិទ្យាសាស្ត្រ') || c.includes('រូប') || c.includes('គីមី') || c.includes('ជីវ')) return 'SCI';
      if (c.includes('ប្រវត្តិ')) return 'HIS';
      if (c.includes('ព័ត៌មាន')) return 'ICT';
      if (c.includes('ភាសា')) return 'LNG';
      if (c.includes('គ្រប់គ្រង')) return 'MGT';
      return 'GEN';
    };

    let seqCursor = (lib.books || []).length + 1;
    for (const raw of items) {
      const title = String(raw?.title || '').trim().slice(0, 200);
      if (!title) continue;
      const author = String(raw?.author || '').trim().slice(0, 140) || 'ក្រសួងអប់រំ';
      const category = String(raw?.category || 'ចំណេះដឹងទូទៅ').trim().slice(0, 80);
      const publishYear = String(raw?.publishYear || new Date().getFullYear()).trim().slice(0, 12);
      const source = String(raw?.source || 'សាលារៀន').trim().slice(0, 120);
      const bookKind: 'textbook' | 'general' = raw?.bookKind === 'textbook' ? 'textbook' : 'general';
      const cabinetId = String(raw?.cabinetId || '').trim().slice(0, 40) || undefined;
      const shelfCode = String(raw?.shelfCode || '').trim().slice(0, 40) || undefined;
      const qty = Math.min(200, Math.max(1, Number(raw?.quantity) || 1));
      const explicitCode = String(raw?.code || '').trim().toUpperCase();
      const typeTag = makeTypeTag(category, bookKind);
      const yrDigits = publishYear.replace(/\D/g, '').slice(0, 4) || String(new Date().getFullYear());

      for (let i = 0; i < qty; i++) {
        let code = '';
        if (qty === 1 && explicitCode && !existingCodes.has(explicitCode)) {
          code = explicitCode;
        } else {
          do {
            code = `LIB-${yrDigits}-${typeTag}-${String(seqCursor).padStart(4, '0')}`;
            seqCursor++;
          } while (existingCodes.has(code));
        }
        existingCodes.add(code);
        createdBooks.push({
          id: `BK-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          code,
          title,
          author,
          category,
          publishYear,
          source,
          bookKind,
          cabinetId,
          shelfCode,
          status: 'available',
          borrower: '',
          createdAt: nowDate,
          qrLabeled: true,
          qrGeneratedAt: nowDt,
        });
      }
    }

    if (createdBooks.length === 0) {
      res.status(400).json({ success: false, message: 'មិនមានទិន្នន័យសៀវភៅត្រឹមត្រូវដើម្បីនាំចូលទេ!' });
      return;
    }

    lib.books = [...createdBooks, ...(lib.books || [])];
    lib.updatedAt = nowDt;
    saveDb(db);
    res.json({
      success: true,
      addedCount: createdBooks.length,
      createdBooks,
      data: lib,
      message: `បាននាំចូល និងបង្កើត QR Code សៀវភៅចំនួន ${createdBooks.length} ក្បាលជោគជ័យ!`,
    });
  });

  // Librarian manual student reading check-in (for students without smartphones)
  app.post('/api/library/student-manual-checkin', (req, res) => {
    const db = loadDb();
    const lib = ensureLibrary(db);
    const body = req.body || {};
    const studentName = String(body.studentName || '').trim().slice(0, 120);
    const className = String(body.className || '').trim().slice(0, 40);
    const studentId = String(body.studentId || '').trim().slice(0, 60);
    const studentCode = String(body.studentCode || studentId || '').trim().slice(0, 60);
    const recordedBy = String(body.recordedBy || 'បណ្ណារក្ស').trim().slice(0, 120);

    if (!studentName || !className) {
      res.status(400).json({ success: false, message: 'សូមជ្រើសរើសថ្នាក់ និងឈ្មោះសិស្សជាមុនសិន!' });
      return;
    }

    const nowDt = getNowDateTime();
    const entry: import('./src/types').LibraryReaderLog = {
      id: `RLOG-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      date: nowDt.slice(0, 10),
      time: nowDt.slice(11, 19),
      studentId: studentId || `STU-${Date.now()}`,
      studentCode: studentCode || '-',
      studentName,
      className,
      visitorType: 'STUDENT',
      method: 'LIBRARIAN_MANUAL',
      distanceMeters: 0,
      recordedBy: `${recordedBy} (សិស្សគ្មានទូរស័ព្ទ)`,
    };

    lib.readerLogs = [entry, ...(lib.readerLogs || [])];
    lib.updatedAt = nowDt;
    saveDb(db);
    res.json({
      success: true,
      entry,
      data: lib,
      message: `បានកត់ត្រាការចូលអានបណ្ណាល័យរបស់សិស្ស ${studentName} (ថ្នាក់ ${className}) ជោគជ័យ!`,
    });
  });

  // Send Telegram overdue library reminder to Admin/Homeroom group
  app.post('/api/library/overdue-remind', async (req, res) => {
    const db = loadDb();
    const lib = ensureLibrary(db);
    const body = req.body || {};
    const overrideChatId = typeof body.chatId === 'string' ? body.chatId.trim() : '';
    const today = getTodayYMD();

    const overdueBooks = (lib.books || []).filter((b) => {
      if (b.status !== 'borrowed' || !b.dueDate) return false;
      return String(b.dueDate).slice(0, 10) < today;
    });

    if (overdueBooks.length === 0) {
      res.json({
        success: true,
        overdueCount: 0,
        sent: false,
        message: 'មិនមានសៀវភៅខ្ចីហួសកំណត់ថ្ងៃសងទេ!',
      });
      return;
    }

    const lines = overdueBooks.slice(0, 25).map((b, idx) => {
      const daysLate = Math.max(
        1,
        Math.round(
          (new Date(`${today}T00:00:00`).getTime() - new Date(`${String(b.dueDate).slice(0, 10)}T00:00:00`).getTime()) /
            86400000
        )
      );
      return `${idx + 1}. <b>${escapeTelegramHtml(b.borrower || 'មិនស្គាល់')}</b> (${escapeTelegramHtml(
        b.borrowerClass || '-'
      )}) — ${escapeTelegramHtml(b.title)} [${escapeTelegramHtml(b.code)}] • យឺត ${daysLate} ថ្ងៃ (ថ្ងៃសង៖ ${escapeTelegramHtml(
        b.dueDate
      )})`;
    });

    const moreNote =
      overdueBooks.length > 25 ? `\n... និងសៀវភៅហួសកំណត់ ${overdueBooks.length - 25} ក្បាលទៀត` : '';

    const textHtml = [
      `📚 <b>ជូនដំណឹងសៀវភៅបណ្ណាល័យហួសកំណត់ថ្ងៃសង</b>`,
      `🏫 ${escapeTelegramHtml(db.settings.orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ')}`,
      `📅 កាលបរិច្ឆេទ៖ ${escapeTelegramHtml(today)} | សរុប៖ <b>${overdueBooks.length} ក្បាល</b>`,
      '',
      ...lines,
      moreNote,
      '',
      'សូមគ្រូបន្ទុកថ្នាក់ និងអ្នកគ្រប់គ្រងជួយរំលឹកសិស្សឱ្យយកសៀវភៅមកសងបណ្ណាល័យផង។',
    ]
      .filter((l) => l !== '')
      .join('\n');

    const tgResult = await dispatchTelegramAdminAlert({
      event: 'LIBRARY_OVERDUE',
      textHtml,
      data: { overdueCount: overdueBooks.length, date: today },
      forceTest: Boolean(body.forceSend),
      overrideChatId: overrideChatId || undefined,
    });

    if (tgResult.ok) {
      lib.lastOverdueReminderDate = today;
      lib.updatedAt = getNowDateTime();
      saveDb(db);
    }

    res.json({
      success: tgResult.ok,
      overdueCount: overdueBooks.length,
      sent: tgResult.ok,
      message: tgResult.ok
        ? `បានផ្ញើសាររំលឹក Telegram សម្រាប់សៀវភៅហួសកំណត់ ${overdueBooks.length} ក្បាលជោគជ័យ!`
        : tgResult.message,
    });
  });

  // Public Digital Library Visit & External Portal Link Click Tracking (+1 per entry/click)
  app.post('/api/library/digital-visit', (req, res) => {
    const db = loadDb();
    const lib = ensureLibrary(db);
    const body = req.body || {};
    const rawKind = String(body.kind || 'portal_open').trim();
    const kind: 'portal_open' | 'portal_link' | 'digital_item' =
      rawKind === 'portal_link' || rawKind === 'digital_item' ? rawKind : 'portal_open';
    const rawVisitorType = String(body.visitorType || 'PUBLIC_QR').trim().toUpperCase();
    const visitorType: 'STUDENT' | 'STAFF' | 'GUEST' | 'PUBLIC_QR' =
      rawVisitorType === 'STUDENT' || rawVisitorType === 'STAFF' || rawVisitorType === 'GUEST'
        ? rawVisitorType
        : 'PUBLIC_QR';
    const rawSource = String(body.source || body.sourceView || 'QR_STEP1').trim().toUpperCase();
    const source: 'QR_STEP1' | 'STUDENT_WORKSPACE' | 'STAFF_VIEW' | 'LIBRARIAN_VIEW' =
      rawSource === 'STUDENT_WORKSPACE' ||
      rawSource === 'STAFF_VIEW' ||
      rawSource === 'LIBRARIAN_VIEW'
        ? rawSource
        : 'QR_STEP1';

    const visit: import('./src/types').LibraryDigitalVisit = {
      id: `DIGV-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: getTodayYMD(),
      time: getNowHHMMSS(),
      kind,
      targetId: String(body.targetId || (kind === 'portal_open' ? 'digital_library_home' : '')).trim().slice(0, 120),
      targetName: String(body.targetName || (kind === 'portal_open' ? 'បណ្ណាល័យឌីជីថល' : '')).trim().slice(0, 200),
      targetUrl: String(body.targetUrl || '').trim().slice(0, 400) || undefined,
      visitorType,
      visitorName: String(body.visitorName || '').trim().slice(0, 120) || undefined,
      className: String(body.className || '').trim().slice(0, 40) || undefined,
      source,
    };

    lib.digitalVisits = [visit, ...(lib.digitalVisits || [])].slice(0, 5000);
    lib.updatedAt = getNowDateTime();
    saveDb(db);
    res.json({
      success: true,
      visit,
      totalCount: lib.digitalVisits.length,
    });
  });

  // Librarian Direct Borrow for Students without Smartphones
  app.post('/api/library/direct-borrow', (req, res) => {
    const db = loadDb();
    const lib = ensureLibrary(db);
    const body = req.body || {};
    const studentId = String(body.studentId || '').trim();
    const className = String(body.className || '').trim();
    const dueDate = String(body.dueDate || '').trim();
    const handledBy = String(body.handledBy || 'បណ្ណារក្ស').trim();
    const bookCodes: string[] = Array.isArray(body.bookCodes)
      ? body.bookCodes.map((c: unknown) => String(c || '').trim().toUpperCase()).filter(Boolean)
      : [];

    if (!studentId || bookCodes.length === 0) {
      res.status(400).json({
        success: false,
        message: 'សូមជ្រើសរើសថ្នាក់ ឈ្មោះសិស្ស និងស្កែន/បញ្ចូលលេខកូដសៀវភៅយ៉ាងតិច ១ ក្បាល!',
      });
      return;
    }

    const students = Array.isArray(db.studentsInfor) ? db.studentsInfor : [];
    const stu = students.find((s) => s.id === studentId || s.studentId === studentId);
    if (!stu) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញឈ្មោះសិស្សក្នុងប្រព័ន្ធទេ!' });
      return;
    }

    const uniqueCodes = Array.from(new Set(bookCodes));
    const matchedBooks = uniqueCodes
      .map((code) => (lib.books || []).find((b) => b.code.toUpperCase() === code))
      .filter((b): b is import('./src/types').LibraryBook => Boolean(b));

    if (matchedBooks.length === 0) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញលេខកូដសៀវភៅក្នុងប្រព័ន្ធទេ!' });
      return;
    }

    const unavailable = matchedBooks.filter((b) => b.status !== 'available');
    if (unavailable.length > 0) {
      res.status(400).json({
        success: false,
        message: `សៀវភៅ «${unavailable[0].title}» (${unavailable[0].code}) កំពុងត្រូវបានខ្ចីរួចហើយ!`,
      });
      return;
    }

    const nowDt = getNowDateTime();
    const today = nowDt.slice(0, 10);
    const effectiveDue = dueDate || today;

    for (const book of matchedBooks) {
      book.status = 'borrowed';
      book.borrower = stu.studentName;
      book.borrowerId = stu.studentId || stu.id;
      book.borrowerStudentId = stu.id;
      book.borrowerClass = stu.className || className;
      book.borrowedAt = today;
      book.dueDate = effectiveDue;
      lib.transactions.unshift({
        id: `TXN-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        bookCode: book.code,
        bookTitle: book.title,
        memberName: stu.studentName,
        memberCode: stu.studentId || stu.id,
        className: stu.className || className,
        action: 'BORROW',
        date: nowDt,
        dueDate: effectiveDue,
        handledBy,
      });
    }

    // Auto-record reader visit as well
    lib.readerLogs = [
      {
        id: `RLOG-${Date.now()}`,
        date: today,
        time: nowDt.slice(11, 19),
        studentId: stu.id,
        studentCode: stu.studentId || stu.id,
        studentName: stu.studentName,
        className: stu.className || className,
        visitorType: 'STUDENT',
        method: 'LIBRARIAN_MANUAL',
        recordedBy: `${handledBy} (ខ្ចីផ្ទាល់)`,
      },
      ...(lib.readerLogs || []),
    ];

    lib.updatedAt = nowDt;
    saveDb(db);
    res.json({
      success: true,
      data: lib,
      message: `បានកត់ត្រាការខ្ចីសៀវភៅ ${matchedBooks.length} ក្បាលជូនសិស្ស ${stu.studentName} (ថ្នាក់ ${stu.className || className}) រួចរាល់!`,
    });
  });

  app.post('/api/library/requests/:id/review', (req, res) => {
    const db = loadDb();
    const lib = ensureLibrary(db);
    const reqId = req.params.id;
    const body = req.body || {};
    const decision = body.decision as 'APPROVED' | 'REJECTED';
    const reason = String(body.reason || '').trim();
    const reviewedBy = String(body.reviewedBy || 'បណ្ណារក្ស').trim();

    if (!['APPROVED', 'REJECTED'].includes(decision)) {
      res.status(400).json({ success: false, message: 'ការសម្រេចមិនត្រឹមត្រូវ!' });
      return;
    }

    const target = (lib.requests || []).find((r) => r.id === reqId);
    if (!target) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញសំណើនេះទេ!' });
      return;
    }
    if (target.status !== 'PENDING') {
      res.status(400).json({ success: false, message: 'សំណើនេះត្រូវបានពិនិត្យរួចហើយ!' });
      return;
    }

    const nowDt = getNowDateTime();
    const today = nowDt.slice(0, 10);

    target.status = decision;
    target.reviewedAt = nowDt;
    target.reviewedBy = reviewedBy;
    if (decision === 'REJECTED') {
      target.rejectionReason = reason || 'មិនបានបញ្ជាក់មូលហេតុ';
    } else if (target.type === 'TEACHING_BORROW' || target.type === 'HOMEROOM_TEXTBOOK') {
      const items = target.books.map((b) => ({
        title: b.title,
        code: b.code,
        quantity: b.quantity || 1,
      }));
      const totalTypes = target.totalTypes || items.length;
      const totalCopies =
        target.totalCopies || items.reduce((sum, it) => sum + (it.quantity || 1), 0);

      const loan: import('./src/types').LibraryClassLoan = {
        id: `CLOAN-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
        requestId: target.id,
        loanKind: target.type === 'TEACHING_BORROW' ? 'TEACHING' : 'HOMEROOM_TEXTBOOK',
        staffName: target.studentName,
        className: target.className || '-',
        items,
        totalTypes,
        totalCopies,
        borrowedAt: today,
        dueDate: target.requestedDueDate,
        returnMonth: target.returnMonth,
        status: 'active',
        approvedBy: reviewedBy,
      };
      lib.classLoans = [loan, ...(lib.classLoans || [])];
      lib.transactions.unshift({
        id: `TXN-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        bookCode: target.type === 'TEACHING_BORROW' ? 'TEACH-BULK' : 'TEXTBOOK-BULK',
        bookTitle: `${target.type === 'TEACHING_BORROW' ? 'ខ្ចីសម្រាប់បង្រៀន' : 'សៀវភៅសិក្សាគោល'} (${totalTypes} ប្រភេទ · ${totalCopies} ក្បាល)`,
        memberName: target.studentName,
        memberCode: 'បុគ្គលិក',
        className: target.className,
        action: 'BORROW',
        date: nowDt,
        dueDate: target.requestedDueDate || target.returnMonth || today,
        handledBy: reviewedBy,
      });
    } else {
      for (const item of target.books) {
        const book = (lib.books || []).find((b) => b.code.toUpperCase() === item.code.toUpperCase());
        if (!book) continue;
        if (target.type === 'BORROW') {
          book.status = 'borrowed';
          book.borrower = target.studentName;
          book.borrowerId = target.studentCode;
          book.borrowerStudentId = target.studentId;
          book.borrowerClass = target.className;
          book.borrowedAt = today;
          book.dueDate = target.requestedDueDate || today;
          lib.transactions.unshift({
            id: `TXN-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            bookCode: book.code,
            bookTitle: book.title,
            memberName: target.studentName,
            memberCode: target.studentCode,
            className: target.className,
            action: 'BORROW',
            date: nowDt,
            dueDate: book.dueDate,
            handledBy: reviewedBy,
          });
        } else if (target.type === 'RETURN') {
          book.status = 'available';
          book.borrower = '-';
          book.borrowerId = undefined;
          book.borrowerStudentId = undefined;
          book.borrowerClass = undefined;
          book.borrowedAt = undefined;
          book.dueDate = undefined;
          lib.transactions.unshift({
            id: `TXN-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            bookCode: book.code,
            bookTitle: book.title,
            memberName: target.studentName,
            memberCode: target.studentCode,
            className: target.className,
            action: 'RETURN',
            date: nowDt,
            handledBy: reviewedBy,
          });
        } else if (target.type === 'RENEW') {
          book.status = 'borrowed';
          book.dueDate = target.requestedDueDate || book.dueDate || today;
          lib.transactions.unshift({
            id: `TXN-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            bookCode: book.code,
            bookTitle: book.title,
            memberName: target.studentName,
            memberCode: target.studentCode,
            className: target.className,
            action: 'RENEW',
            date: nowDt,
            dueDate: book.dueDate,
            handledBy: reviewedBy,
          });
        }
      }
    }

    lib.updatedAt = nowDt;

    const reqTypeKh =
      target.type === 'BORROW'
        ? 'ខ្ចីសៀវភៅ'
        : target.type === 'RETURN'
          ? 'សងសៀវភៅ'
          : target.type === 'RENEW'
            ? 'ខ្ចីបន្តសៀវភៅ'
            : target.type === 'TEACHING_BORROW'
              ? 'ខ្ចីសៀវភៅសម្រាប់បង្រៀន'
              : 'ខ្ចីសៀវភៅសិក្សាគោលសម្រាប់ថ្នាក់';
    const bookSummary = (target.books || [])
      .map((b) => `${b.title}${b.quantity && b.quantity > 1 ? ` x${b.quantity}` : ''}`)
      .slice(0, 3)
      .join(', ');
    const moreLabel = (target.books || []).length > 3 ? ` និង ${(target.books || []).length - 3} ទៀត` : '';
    const dueInfo =
      target.type === 'HOMEROOM_TEXTBOOK'
        ? target.returnMonth
          ? ` · ខែសង៖ ${target.returnMonth}`
          : ''
        : target.requestedDueDate
          ? ` · ថ្ងៃសង៖ ${target.requestedDueDate}`
          : '';
    const reviewTitle =
      decision === 'APPROVED'
        ? `✅ សំណើ${reqTypeKh}ត្រូវបានយល់ព្រម`
        : `❌ សំណើ${reqTypeKh}ត្រូវបានបដិសេធ`;
    const reviewMessage =
      decision === 'APPROVED'
        ? `សំណើ${reqTypeKh} (${bookSummary}${moreLabel}) ត្រូវបានយល់ព្រមដោយ ${reviewedBy}${dueInfo}។`
        : `សំណើ${reqTypeKh} (${bookSummary}${moreLabel}) ត្រូវបានបដិសេធដោយ ${reviewedBy}${
            target.rejectionReason ? ` · មូលហេតុ៖ ${target.rejectionReason}` : ''
          }។`;

    db.notifications.unshift({
      id: `NOTIF-LIBREV-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      createdAt: nowDt,
      targetUser: target.studentName,
      title: reviewTitle,
      message: reviewMessage,
      type: 'LIBRARY',
      refId: target.id,
      senderName: reviewedBy,
      readBy: [],
    });

    if (target.requesterRole !== 'STAFF') {
      db.notifications.unshift({
        id: `NOTIF-LIBAUD-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        createdAt: nowDt,
        targetUser: 'LIBRARIANS',
        title: `${decision === 'APPROVED' ? '✅ បានយល់ព្រម' : '❌ បានបដិសេធ'}សំណើ${reqTypeKh} (${target.studentName})`,
        message: `${reviewedBy} បាន${decision === 'APPROVED' ? 'យល់ព្រម' : 'បដិសេធ'}សំណើរបស់ ${target.studentName}${
          target.className ? ` (${target.className})` : ''
        }៖ ${bookSummary}${moreLabel}${target.rejectionReason ? ` · មូលហេតុ៖ ${target.rejectionReason}` : ''}`,
        type: 'LIBRARY',
        refId: target.id,
        senderName: reviewedBy,
        readBy: [],
      });
    }

    saveDb(db);

    if (target.requesterRole === 'STAFF' && target.studentName) {
      void sendWebPushToUser({
        userName: target.studentName,
        title: reviewTitle,
        body: reviewMessage,
        type: 'LIBRARY',
        tag: `lib-rev-${target.id}`,
      }).catch(() => {});
    }

    res.json({
      success: true,
      data: lib,
      message:
        decision === 'APPROVED'
          ? 'បានយល់ព្រម និងធ្វើបច្ចុប្បន្នភាពស្ថានភាពសៀវភៅជោគជ័យ!'
          : 'បានបដិសេធសំណើរួចរាល់!',
    });
  });

  app.post('/api/library/class-loans/:id/return', (req, res) => {
    const db = loadDb();
    const lib = ensureLibrary(db);
    const loanId = req.params.id;
    const returnedBy = String(req.body?.returnedBy || 'បណ្ណារក្ស').trim();
    const loan = (lib.classLoans || []).find((l) => l.id === loanId);
    if (!loan) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញបញ្ជីខ្ចីសម្រាប់ថ្នាក់នេះទេ!' });
      return;
    }
    const nowDt = getNowDateTime();
    loan.status = 'returned';
    loan.returnedAt = nowDt.slice(0, 10);
    loan.returnedBy = returnedBy;
    lib.transactions.unshift({
      id: `TXN-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      bookCode: loan.loanKind === 'TEACHING' ? 'TEACH-BULK' : 'TEXTBOOK-BULK',
      bookTitle: `សងវិញ៖ ${loan.loanKind === 'TEACHING' ? 'ខ្ចីសម្រាប់បង្រៀន' : 'សៀវភៅសិក្សាគោល'} (${loan.totalTypes} ប្រភេទ · ${loan.totalCopies} ក្បាល)`,
      memberName: loan.staffName,
      memberCode: 'បុគ្គលិក',
      className: loan.className,
      action: 'RETURN',
      date: nowDt,
      handledBy: returnedBy,
    });
    lib.updatedAt = nowDt;
    saveDb(db);
    res.json({
      success: true,
      data: lib,
      message: `បានទទួលសងសៀវភៅសម្រាប់ថ្នាក់ ${loan.className} ពី ${loan.staffName} រួចរាល់!`,
    });
  });

  app.post('/api/library/reader-checkin', (req, res) => {
    const db = loadDb();
    const lib = ensureLibrary(db);
    const body = req.body || {};
    const method = (body.method || 'LIBRARIAN_MANUAL') as
      | 'LIBRARIAN_BADGE_QR'
      | 'LIBRARIAN_MANUAL';
    const recordedBy = String(body.recordedBy || 'បណ្ណារក្ស').trim();
    const students = Array.isArray(db.studentsInfor) ? db.studentsInfor : [];

    let targetStudent: import('./src/types').StudentRecord | undefined;

    if (body.badgeQrRaw) {
      const raw = String(body.badgeQrRaw).trim();
      let extracted = raw;
      try {
        if (raw.includes('student=')) {
          const u = new URL(raw.startsWith('http') ? raw : `https://local.app${raw.startsWith('/') ? '' : '/'}${raw}`);
          extracted = u.searchParams.get('student') || raw;
        } else {
          const m = raw.match(/\/student\/([^/?#]+)/);
          if (m) extracted = decodeURIComponent(m[1]);
        }
      } catch {
        // use raw
      }
      const needle = extracted.trim().toLowerCase();
      targetStudent = students.find(
        (s) =>
          s.id.toLowerCase() === needle ||
          (s.studentId || '').toLowerCase() === needle ||
          s.studentName.toLowerCase() === needle
      );
    } else if (body.studentId) {
      const sid = String(body.studentId).trim();
      targetStudent = students.find((s) => s.id === sid || s.studentId === sid);
    }

    if (!targetStudent) {
      res.status(404).json({
        success: false,
        message: 'រកមិនឃើញឈ្មោះសិស្សក្នុងប្រព័ន្ធទេ! សូមពិនិត្យ QR Code ផ្លាកឈ្មោះ ឬជ្រើសថ្នាក់ និងឈ្មោះសិស្ស។',
      });
      return;
    }

    const nowDt = getNowDateTime();
    const entry: import('./src/types').LibraryReaderLog = {
      id: `RLOG-${Date.now()}`,
      date: nowDt.slice(0, 10),
      time: nowDt.slice(11, 19),
      studentId: targetStudent.id,
      studentCode: targetStudent.studentId || targetStudent.id,
      studentName: targetStudent.studentName,
      className: targetStudent.className || String(body.className || ''),
      method,
      recordedBy,
    };

    lib.readerLogs = [entry, ...(lib.readerLogs || [])];
    lib.updatedAt = nowDt;
    saveDb(db);

    res.json({
      success: true,
      entry,
      data: lib,
      message: `បានកត់ត្រាអ្នកចូលអាន៖ ${targetStudent.studentName} (ថ្នាក់ ${targetStudent.className || '-'}) ជោគជ័យ!`,
    });
  });

  app.post('/api/library/import-students', (req, res) => {
    const db = loadDb();
    const lib = ensureLibrary(db);
    if (req.body?.mode !== 'merge') {
      lib.members = (lib.members || []).filter((m) => m.role !== 'សិស្ស');
    }
    const students = Array.isArray(db.studentsInfor) ? db.studentsInfor : [];
    const existingKeys = new Set(
      lib.members.map((m) => `${m.memberCode.toUpperCase()}|${m.name.trim()}`)
    );
    const existingCodes = new Set(lib.members.map((m) => m.memberCode.toUpperCase()));
    const today = getNowDateTime().slice(0, 10);
    let added = 0;

    students.forEach((stu, idx) => {
      const name = String(stu.studentName || '').trim();
      if (!name) return;
      const code = String(stu.studentId || `STU-${String(idx + 1).padStart(4, '0')}`).trim().toUpperCase();
      if (existingCodes.has(code) || existingKeys.has(`${code}|${name}`)) return;
      existingCodes.add(code);
      existingKeys.add(`${code}|${name}`);
      lib.members.push({
        id: `MEM-${Date.now()}-${idx}`,
        memberCode: code,
        name,
        role: 'សិស្ស',
        className: String(stu.className || '').trim(),
        phone: String(stu.parentPhone || '').trim(),
        createdAt: today,
      });
      added += 1;
    });

    lib.updatedAt = getNowDateTime();
    saveDb(db);
    res.json({
      success: true,
      added,
      data: lib,
      message:
        added > 0
          ? `បានទាញយកសិស្សថ្មីចំនួន ${added} នាក់ចូលបញ្ជីសមាជិកបណ្ណាល័យ!`
          : 'សិស្សទាំងអស់មានឈ្មោះក្នុងបញ្ជីសមាជិកបណ្ណាល័យរួចហើយ!',
    });
  });

  // --- DIGITAL LIBRARY: PULL REAL PDF & E-BOOK LINKS FROM PARTNER PORTALS ---
  app.post('/api/library/digital/import-source', async (req, res) => {
    const db = loadDb();
    const lib = ensureLibrary(db);
    const portalId = String(req.body?.portalId || '').trim();
    const portal = DIGITAL_LIBRARY_PORTALS.find((p) => p.id === portalId);
    if (!portal) {
      res.status(400).json({ success: false, message: 'រកមិនឃើញប្រភពបណ្ណាល័យឌីជីថលដែលបានជ្រើសរើសទេ!' });
      return;
    }

    const existingUrls = new Set(
      (lib.digitalItems || []).map((d) => String(d.url || '').trim().toLowerCase())
    );
    const today = getNowDateTime().slice(0, 10);
    const newlyAdded: import('./src/types').LibraryDigitalItem[] = [];

    const decodeEntities = (raw: string) =>
      raw
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/\s+/g, ' ')
        .trim();

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 9000);
      const response = await fetch(portal.url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; SraenoySchoolDigitalLibrary/1.0)',
          Accept: 'text/html,application/xhtml+xml,*/*',
        },
      });
      clearTimeout(timeoutId);

      if (response.ok) {
        const html = (await response.text()).slice(0, 400000);
        const anchorRegex = /<a\s+[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
        const baseHost = new URL(portal.url).hostname.replace(/^www\./, '');
        let match: RegExpExecArray | null;

        while ((match = anchorRegex.exec(html)) !== null && newlyAdded.length < 15) {
          const rawHref = (match[1] || '').trim();
          if (!rawHref || /^(javascript|mailto|tel):/i.test(rawHref)) continue;

          let resolvedUrl = '';
          try {
            const parsed = new URL(rawHref, portal.url);
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
            resolvedUrl = parsed.toString();
          } catch {
            continue;
          }

          const normUrl = resolvedUrl.toLowerCase();
          if (existingUrls.has(normUrl)) continue;

          const isPdf = /\.pdf(\?|$)/i.test(resolvedUrl) || /drive\.google\.com\/file/i.test(resolvedUrl);
          const isBookLike =
            isPdf ||
            /book|library|ebook|e-book|pdf|download|document|study|read|article|law|khmer|lesson|grade|textbook|publication|detail|view/i.test(
              resolvedUrl
            );
          if (!isBookLike) continue;

          const cleanTitle = decodeEntities(match[2] || '');
          const urlSlugTitle = decodeURIComponent(resolvedUrl.split('/').filter(Boolean).pop() || '')
            .replace(/\.[a-z0-9]+$/i, '')
            .replace(/[-_]+/g, ' ')
            .trim();
          const finalTitle = cleanTitle.length >= 4 && cleanTitle.length <= 160 ? cleanTitle : urlSlugTitle;
          if (!finalTitle || finalTitle.length < 4) continue;
          if (/^(home|login|register|sign in|contact|about|menu|privacy|terms|next|prev|read more|download)$/i.test(finalTitle)) {
            continue;
          }

          // Prefer same-site or direct PDF links
          const parsedHost = new URL(resolvedUrl).hostname.replace(/^www\./, '');
          if (!isPdf && parsedHost !== baseHost && !parsedHost.endsWith(`.${baseHost}`)) continue;

          existingUrls.add(normUrl);
          newlyAdded.push({
            id: `DIG-IMP-${portal.id.toUpperCase()}-${Date.now()}-${newlyAdded.length}`,
            title: finalTitle.slice(0, 140),
            author: portal.shortName,
            category: portal.category,
            format: isPdf ? 'PDF' : 'Link',
            url: resolvedUrl,
            sourceId: portal.id,
            sourceName: portal.shortName,
            description: `ទាញចូលដោយផ្ទាល់ពី ${portal.name}`,
            addedAt: today,
          });
        }
      }
    } catch {
      // Remote portal unreachable or blocked; fall back gracefully to ensuring curated items exist
    }

    // Also ensure curated entries for this portal exist
    const curatedForPortal = CURATED_DIGITAL_BOOKS.filter((b) => b.sourceId === portal.id);
    for (const c of curatedForPortal) {
      const normUrl = String(c.url || '').trim().toLowerCase();
      if (!existingUrls.has(normUrl)) {
        existingUrls.add(normUrl);
        newlyAdded.push({ ...c, addedAt: today });
      }
    }

    if (newlyAdded.length > 0) {
      lib.digitalItems = [...newlyAdded, ...(lib.digitalItems || [])];
      lib.updatedAt = getNowDateTime();
      saveDb(db);
    }

    res.json({
      success: true,
      added: newlyAdded.length,
      data: lib,
      message:
        newlyAdded.length > 0
          ? `បានទាញយកសៀវភៅ/ឯកសារថ្មីចំនួន ${newlyAdded.length} ពី ${portal.shortName} ចូលបណ្ណាល័យឌីជីថលជោគជ័យ!`
          : `ឯកសារពី ${portal.shortName} ត្រូវបានធ្វើបច្ចុប្បន្នភាពរួចរាល់ហើយ (លោកអ្នកអាចបើកគេហទំព័រផ្ទាល់ ឬបន្ថែម Link PDF ដោយដៃបន្ថែម)!`,
    });
  });

  // --- MASTER GOOGLE SHEET WAREHOUSE: CONFIG, FULL 27-TAB ARCHIVE EXPORT & ZERO-LOGIN AUTO-SYNC ---
  let isInternalAutoSyncWrite = false;
  let masterSheetAutoSyncTimer: ReturnType<typeof setTimeout> | null = null;
  let masterSheetAutoSyncInFlight = false;
  let masterSheetAutoSyncPendingAgain = false;

  app.post('/api/sheets-archive/config', (req, res) => {
    const db = loadDb();
    const {
      masterSheetId,
      masterSheetName,
      masterSheetUrl,
      masterSheetLastSync,
      masterSheetAttendanceTab,
      masterSheetWebhookUrl,
      masterSheetAutoSync,
    } = req.body || {};
    if (typeof masterSheetId === 'string') db.settings.masterSheetId = masterSheetId.trim();
    if (typeof masterSheetName === 'string') db.settings.masterSheetName = masterSheetName.trim();
    if (typeof masterSheetUrl === 'string') db.settings.masterSheetUrl = masterSheetUrl.trim();
    if (typeof masterSheetLastSync === 'string') db.settings.masterSheetLastSync = masterSheetLastSync.trim();
    if (typeof masterSheetAttendanceTab === 'string') {
      db.settings.masterSheetAttendanceTab = masterSheetAttendanceTab.trim();
    }
    if (typeof masterSheetWebhookUrl === 'string') {
      db.settings.masterSheetWebhookUrl = masterSheetWebhookUrl.trim();
      db.settings.masterSheetLastAutoError = '';
    }
    if (typeof masterSheetAutoSync === 'boolean') {
      db.settings.masterSheetAutoSync = masterSheetAutoSync;
    }
    isInternalAutoSyncWrite = true;
    try {
      saveDb(db);
    } finally {
      isInternalAutoSyncWrite = false;
    }
    const resolvedWebhook = (
      db.settings.masterSheetWebhookUrl ||
      process.env.GOOGLE_SHEET_WEBHOOK_URL ||
      ''
    ).trim();
    if (resolvedWebhook && db.settings.masterSheetAutoSync !== false && typeof masterSheetWebhookUrl === 'string' && masterSheetWebhookUrl.trim()) {
      scheduleMasterSheetAutoSync(db, 600);
    }
    const { masterPass: _mp, telegramToken: _tt, ...safeSettings } = db.settings;
    res.json({
      success: true,
      settings: safeSettings,
      hasEnvWebhook: Boolean((process.env.GOOGLE_SHEET_WEBHOOK_URL || '').trim()),
      message: 'បានរក្សាទុកការតភ្ជាប់ Master Google Sheet ជោគជ័យ!',
    });
  });

  app.post('/api/sheets-archive/import-library-books', (req, res) => {
    const db = loadDb();
    const { isAdmin, rows, mode = 'replace' } = req.body || {};
    if (!isAdmin) {
      res.status(403).json({ success: false, message: 'មានតែ Admin ប៉ុណ្ណោះដែលអាចនាំចូលបញ្ជីសៀវភៅបាន!' });
      return;
    }
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ success: false, message: 'គ្មានទិន្នន័យសៀវភៅសម្រាប់នាំចូលទេ!' });
      return;
    }
    const lib = ensureLibrary(db);
    if (mode !== 'merge') {
      lib.books = [];
    }
    const pick = (r: Record<string, any>, keys: string[]) => {
      for (const k of keys) {
        if (r[k] != null && String(r[k]).trim()) return String(r[k]).trim();
        const found = Object.keys(r).find((rk) => rk.trim().toLowerCase() === k.trim().toLowerCase());
        if (found && r[found] != null && String(r[found]).trim()) return String(r[found]).trim();
      }
      return '';
    };

    let created = 0;
    let updated = 0;
    for (const raw of rows) {
      const code = pick(raw, ['Barcode/កូដ', 'កូដសៀវភៅ', 'Barcode', 'code']);
      const title = pick(raw, ['ចំណងជើងសៀវភៅ', 'ចំណងជើង', 'title']);
      if (!code && !title) continue;
      const author = pick(raw, ['អ្នកនិពន្ធ', 'author']);
      const category = pick(raw, ['ប្រភេទ', 'category']) || 'ទូទៅ';
      const isbn = pick(raw, ['ISBN', 'isbn']);
      const statusRaw = pick(raw, ['ស្ថានភាព', 'status']);
      const status: 'available' | 'borrowed' =
        statusRaw === 'កំពុងខ្ចី' || statusRaw.toLowerCase() === 'borrowed' ? 'borrowed' : 'available';
      const borrower = pick(raw, ['អ្នកកំពុងខ្ចី', 'borrower']);
      const borrowerClass = pick(raw, ['ថ្នាក់', 'borrowerClass']);
      const borrowedAt = pick(raw, ['ថ្ងៃខ្ចី', 'borrowedAt']);
      const dueDate = pick(raw, ['ថ្ងៃត្រូវសង', 'dueDate']);

      const existing = code
        ? lib.books.find((b) => b.code.trim().toLowerCase() === code.toLowerCase())
        : lib.books.find((b) => b.title.trim().toLowerCase() === title.toLowerCase());

      if (existing) {
        if (title) existing.title = title;
        if (author) existing.author = author;
        if (category) existing.category = category;
        if (isbn) existing.isbn = isbn;
        existing.status = status;
        existing.borrower = status === 'borrowed' ? borrower : '';
        existing.borrowerClass = status === 'borrowed' ? borrowerClass : '';
        existing.borrowedAt = status === 'borrowed' ? borrowedAt : '';
        existing.dueDate = status === 'borrowed' ? dueDate : '';
        updated++;
      } else {
        lib.books.push({
          id: `BK-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          code: code || `BK${String(lib.books.length + 1).padStart(4, '0')}`,
          title: title || code,
          author,
          category,
          isbn,
          status,
          borrower: status === 'borrowed' ? borrower : '',
          borrowerClass: status === 'borrowed' ? borrowerClass : '',
          borrowedAt: status === 'borrowed' ? borrowedAt : '',
          dueDate: status === 'borrowed' ? dueDate : '',
          createdAt: getTodayYMD(),
        });
        created++;
      }
    }

    lib.updatedAt = getNowDateTime();
    saveDb(db);
    res.json({
      success: true,
      created,
      updated,
      message: `បាននាំចូលបញ្ជីសៀវភៅពី Google Sheets ជោគជ័យ (បន្ថែមថ្មី ${created}, ធ្វើបច្ចុប្បន្នភាព ${updated})!`,
    });
  });

  function buildMasterArchiveExport(db: import('./src/types').DatabaseSchema) {
    const lib = ensureLibrary(db);
    const generatedAt = getNowDateTime();
    const academicYear = getCurrentAcademicYear();
    const attendanceTabName = (db.settings.masterSheetAttendanceTab || '').trim() || 'Attendance';

    // 1. Attendance (exact v5.2 column layout)
    const attendanceMatrix: (string | number)[][] = [
      [
        'កាលបរិច្ឆេទ',
        'ម៉ោង',
        'អត្តលេខ (ID)',
        'វេន',
        'ប្រភេទ',
        'ចម្ងាយពីទីតាំង (ម៉ែត្រ)',
        'ស្ថានភាពម៉ោង',
        'វិធីសាស្ត្រ',
        'មូលហេតុពិសេស',
      ],
      ...(db.attendance || []).map((a) => [
        a.date || '',
        a.time || '',
        a.employee || '',
        a.session || '',
        a.type || '',
        a.distance || '',
        a.status || '',
        a.method || '',
        a.reason || '',
      ]),
    ];

    // 2. INFOR (full editable columns A..Z excluding password col 13 & base64 signature col 26)
    const inforHeaders = (db.inforHeaders || []).slice(0, 26);
    const inforMatrix: (string | number)[][] =
      inforHeaders.length > 0 && (db.inforRecords || []).length > 0
        ? [
            inforHeaders,
            ...(db.inforRecords || []).map((r) =>
              inforHeaders.map((_, idx) => (idx === 13 ? '' : String(r.values?.[idx] ?? '')))
            ),
          ]
        : [
            ['អត្តលេខ', 'គោត្តនាម-នាម', 'ឈ្មោះឡាតាំង', 'ភេទ', 'ថ្ងៃខែឆ្នាំកំណើត', 'តួនាទី', 'មុខវិជ្ជា', 'កម្រិត', 'ទូរស័ព្ទ', 'បន្ទុកថ្នាក់'],
            ...(db.employees || []).map((e) => [
              e.id || '',
              e.nameKh || '',
              e.nameLatin || '',
              e.gender || '',
              e.dob || '',
              e.duty || '',
              e.subject || '',
              e.level || '',
              e.phone || '',
              e.homeroomClass || '',
            ]),
          ];

    // 3. Timetable
    const timetableMatrix: (string | number)[][] = [
      ['លេខសម្គាល់', 'ថ្ងៃ', 'ម៉ោងសិក្សា', 'គ្រូបង្រៀន', 'មុខវិជ្ជា', 'ថ្នាក់', 'បន្ទប់', 'កំណត់សម្គាល់'],
      ...(db.timetable || []).map((t) => [
        t.id || '',
        t.day || '',
        t.hourSlot || '',
        t.employee || '',
        t.subject || '',
        t.gradeClass || '',
        t.room || '',
        t.note || '',
      ]),
    ];

    // 4. Leaves
    const leavesMatrix: (string | number)[][] = [
      ['លេខសម្គាល់', 'ថ្ងៃដាក់ស្នើ', 'បុគ្គលិក', 'ប្រភេទច្បាប់', 'ពីថ្ងៃ', 'ដល់ថ្ងៃ', 'វេន', 'ចំនួនថ្ងៃ', 'មូលហេតុ', 'ស្ថានភាព', 'អ្នកអនុម័ត', 'មូលហេតុបដិសេធ'],
      ...(db.leaveHistory || []).map((l) => [
        l.id || '',
        l.createdAt || '',
        l.employee || '',
        l.leaveType || '',
        l.startDate || '',
        l.returnDate || '',
        l.sessionPeriod || '',
        l.days || 0,
        l.reason || '',
        l.status || '',
        l.approver || '',
        l.rejectReason || '',
      ]),
    ];

    // 5. Missions
    const missionsMatrix: (string | number)[][] = [
      ['លេខសម្គាល់', 'បុគ្គលិក', 'ឈ្មោះបេសកកម្ម', 'ទីកន្លែង', 'លិខិតយោង', 'ពីថ្ងៃ', 'ដល់ថ្ងៃ', 'វេន', 'ចំនួនថ្ងៃ', 'ចាត់តាំងដោយ', 'កំណត់សម្គាល់'],
      ...(db.missions || []).map((m) => [
        m.id || '',
        m.employee || '',
        m.missionName || '',
        m.location || '',
        m.refLetter || '',
        m.fromDate || '',
        m.toDate || '',
        m.sessionPeriod || '',
        m.days || 0,
        m.assignedBy || '',
        m.note || '',
      ]),
    ];

    // 6. Resource Requests
    const resourcesMatrix: (string | number)[][] = [
      ['លេខសម្គាល់', 'ថ្ងៃដាក់ស្នើ', 'ប្រភេទ', 'អ្នកស្នើ', 'បរិយាយ/សម្ភារៈ', 'ចំនួន/ទឹកប្រាក់', 'គោលបំណង', 'អ្នកទទួល', 'ស្ថានភាព', 'អ្នកអនុម័ត', 'មូលហេតុបដិសេធ'],
      ...(db.resourceRequests || []).map((r) => [
        r.id || '',
        r.createdAt || '',
        r.reqType || '',
        r.requesterName || '',
        r.itemName || '',
        r.amountQty || '',
        r.purpose || '',
        r.recipientName || '',
        r.status || '',
        r.approver || '',
        r.rejectReason || '',
      ]),
    ];

    // 7. Staff Reports
    const staffReportsMatrix: (string | number)[][] = [
      ['លេខសម្គាល់', 'ថ្ងៃផ្ញើ', 'ប្រភេទ', 'អ្នករាយការណ៍', 'ខែ/ឆ្នាំ', 'តួនាទី', 'ការងារសម្រេចបាន', 'បញ្ហាប្រឈម', 'ដំណោះស្រាយ', 'ទិសដៅបន្ទាប់'],
      ...(db.staffReports || []).map((r) => [
        r.id || '',
        r.createdAt || '',
        r.mode === 'REALTIME' ? 'របាយការណ៍ជាក់ស្ដែង' : 'របាយការណ៍ប្រចាំខែ',
        r.reporterName || '',
        r.monthYear || r.reportDate || '',
        r.duty || '',
        r.completedWork || '',
        r.challenges || '',
        r.solutions || '',
        r.nextPlan || '',
      ]),
    ];

    // 8. Suggestions
    const suggestionsMatrix: (string | number)[][] = [
      ['លេខសម្គាល់', 'ថ្ងៃផ្ញើ', 'អ្នកផ្ញើ', 'ប្រភេទ', 'ចំណងជើង', 'ខ្លឹមសារ', 'ចំនួនការឆ្លើយតប', 'ឆ្លើយតបចុងក្រោយ'],
      ...(db.suggestions || []).map((s) => {
        const lastReply = s.replies && s.replies.length > 0 ? s.replies[s.replies.length - 1] : null;
        return [
          s.id || '',
          s.createdAt || '',
          s.isAnonymous ? 'អនាមិក' : s.senderName || '',
          s.category || '',
          s.title || '',
          s.content || '',
          (s.replies || []).length,
          lastReply ? `${lastReply.author}: ${lastReply.message}` : '',
        ];
      }),
    ];

    // 9. Meetings & Minutes
    const meetingsMatrix: (string | number)[][] = [
      ['លេខកូដ', 'កាលបរិច្ឆេទ', 'ប្រធានបទប្រជុំ', 'វេន', 'ម៉ោងចូល', 'ម៉ោងចេញ', 'ទីតាំង', 'អធិបតី', 'អ្នកកត់ត្រា', 'សេចក្ដីសន្និដ្ឋានកំណត់ហេតុ', 'បង្កើតដោយ'],
      ...(db.meetings || []).map((m) => {
        const mins = db.meetingMinutes?.[m.meetingId];
        return [
          m.meetingId || '',
          m.date || '',
          m.title || '',
          m.shift || '',
          m.timeIn || '',
          m.timeOut || '',
          m.locName || '',
          m.chairPerson || '',
          m.recorder || '',
          mins?.conclusion || '',
          m.createdBy || '',
        ];
      }),
    ];

    // 10. Students Infor (full studentHeaders for 2-way import back via /api/homeroom/import)
    const stuHeaders = Array.isArray(db.studentHeaders) && db.studentHeaders.length > 0 ? db.studentHeaders : [];
    const studentsMatrix: (string | number)[][] =
      stuHeaders.length > 0
        ? [
            stuHeaders,
            ...(db.studentsInfor || []).map((s) =>
              stuHeaders.map((_, idx) => String(s.values?.[idx] ?? ''))
            ),
          ]
        : [
            ['អត្តលេខសិស្ស', 'គោត្តនាម-នាម', 'ភេទ', 'ថ្ងៃខែឆ្នាំកំណើត', 'ថ្នាក់', 'ទូរស័ព្ទអាណាព្យាបាល', 'អាសយដ្ឋាន', 'ស្ថានភាពសិស្ស', 'អាហារូបករណ៍'],
            ...(db.studentsInfor || []).map((s) => [
              s.studentId || '',
              s.studentName || '',
              s.gender || '',
              s.dob || '',
              s.className || '',
              s.parentPhone || '',
              s.address || '',
              s.profile?.studentStatus || '',
              s.profile?.scholarshipType || '',
            ]),
          ];

    // 11. Student Daily Attendance
    const studentAttMatrix: (string | number)[][] = [
      ['កាលបរិច្ឆេទ', 'ឆ្នាំសិក្សា', 'ថ្នាក់', 'អត្តលេខសិស្ស', 'ឈ្មោះសិស្ស', 'ស្ថានភាព', 'វេន', 'កំណត់សម្គាល់', 'កត់ត្រាដោយ'],
      ...(db.studentDailyAttendance || []).map((a) => [
        a.date || '',
        a.academicYear || '',
        a.className || '',
        a.studentId || '',
        a.studentName || '',
        a.status || '',
        a.session || '',
        a.note || '',
        a.updatedBy || '',
      ]),
    ];

    // 12. Homeroom Exams
    const examRows: (string | number)[][] = [];
    (db.homeroomExams || []).forEach((sheet) => {
      const divisor = Number(sheet.divisor) > 0 ? Number(sheet.divisor) : Math.max(1, (sheet.subjects || []).length);
      Object.values(sheet.rows || {}).forEach((row) => {
        const scoreEntries = (sheet.subjects || []).map((sub) => {
          const v = row.scores?.[sub.name];
          return `${sub.name}:${v === '' || v == null ? '-' : v}`;
        });
        const total = Object.values(row.scores || {}).reduce<number>(
          (acc, v) => acc + (typeof v === 'number' && Number.isFinite(v) ? v : 0),
          0
        );
        const avg = Number((total / divisor).toFixed(2));
        examRows.push([
          sheet.academicYear || '',
          sheet.className || '',
          sheet.periodKey || '',
          row.studentId || '',
          row.studentName || '',
          scoreEntries.join(' | '),
          total,
          avg,
          row.studentStatus || 'រៀនជាក់ស្ដែង',
          row.passOverride || '',
          sheet.updatedAt || '',
        ]);
      });
    });
    const homeroomExamsMatrix: (string | number)[][] = [
      ['ឆ្នាំសិក្សា', 'ថ្នាក់', 'ដំណាក់កាល/ខែ', 'អត្តលេខសិស្ស', 'ឈ្មោះសិស្ស', 'ពិន្ទុតាមមុខវិជ្ជា', 'ពិន្ទុសរុប', 'មធ្យមភាគ', 'ស្ថានភាពសិស្ស', 'ជាប់/ធ្លាក់', 'បច្ចុប្បន្នភាព'],
      ...examRows,
    ];

    // 13. Scholarship & MJJ
    const scholarshipRows: (string | number)[][] = [
      ...(db.scholarshipStudents || []).map((s) => [
        'សិស្សអាហារូបករណ៍',
        s.studentId || '',
        s.studentName || '',
        s.gender || '',
        [s.dobDay, s.dobMonth, s.dobYear].filter(Boolean).join('-'),
        s.className || `${s.grade || ''}${s.gradeSection || ''}`,
        s.poorCardCode || '',
        s.scholarshipType || (s.scholarshipPrograms || []).join(', '),
        s.mjjFundReceived ? 'ទទួលបានថវិកា' : 'មិនទាន់ទទួល',
        s.mjjFundAmount || '',
        s.mjjNote || '',
      ]),
      ...((db.mjjPortal?.sheet1 || []).map((r) => [
        'មជជ-ចុះឈ្មោះ',
        String(r[1] || ''),
        String(r[2] || ''),
        String(r[3] || ''),
        String(r[4] || ''),
        String(r[8] || r[6] || ''),
        String(r[1] || ''),
        'មជជ',
        String(r[9] || ''),
        String(r[10] || ''),
        [r[14], r[13], r[12], r[11]].filter(Boolean).join(', '),
      ])),
      ...((db.mjjPortal?.sheet2 || []).map((r) => [
        'មជជ-លក្ខខណ្ឌ',
        String(r[1] || ''),
        String(r[2] || ''),
        String(r[3] || ''),
        String(r[4] || ''),
        String(r[5] || ''),
        String(r[1] || ''),
        'មជជ',
        String(r[6] || ''),
        String(r[7] || ''),
        String(r[8] || ''),
      ])),
    ];
    const scholarshipMatrix: (string | number)[][] = [
      ['ប្រភេទបញ្ជី', 'អត្តលេខ/លេខបណ្ណ', 'គោត្តនាម-នាម', 'ភេទ', 'ថ្ងៃកំណើត', 'ថ្នាក់', 'លេខបណ្ណសមធម៌', 'កម្មវិធី', 'ស្ថានភាព', 'ទឹកប្រាក់/ថ្ងៃកែ', 'កំណត់សម្គាល់'],
      ...scholarshipRows,
    ];

    // 14. SEC_School
    const secEntries = Object.entries(db.secSchoolForm || {}).filter(
      ([, v]) => v !== '' && v !== false && v != null
    );
    const secSchoolMatrix: (string | number)[][] = [
      ['កូដប្រអប់ (Field Key)', 'តម្លៃទិន្នន័យ (Value)', 'បច្ចុប្បន្នភាពចុងក្រោយ'],
      ...secEntries.map(([k, v]) => [k, typeof v === 'boolean' ? '✓' : String(v), db.secSchoolUpdatedAt || '']),
    ];

    // 15. Inspections & Plans
    const inspectionRows: (string | number)[][] = [
      ...(db.inspections || []).map((ev) => [
        'វាយតម្លៃបង្រៀន',
        ev.id || '',
        ev.date || '',
        ev.teacherName || '',
        ev.gradeClass || '',
        ev.subject || '',
        ev.lessonTitle || '',
        ev.inspectorName || '',
        ev.inspectGroup || '',
        ev.totalScore ?? 0,
        ev.recommendations || '',
      ]),
      ...(db.inspectionPlans || []).map((pl) => [
        'ផែនការចុះពិនិត្យ',
        pl.id || '',
        pl.date || '',
        pl.teacherName || '',
        pl.gradeClass || '',
        pl.subject || '',
        pl.timeSlot || '',
        (pl.inspectors || []).join(', '),
        pl.inspectGroup || '',
        '',
        pl.note || '',
      ]),
    ];
    const inspectionsMatrix: (string | number)[][] = [
      ['ប្រភេទ', 'លេខសម្គាល់', 'កាលបរិច្ឆេទ', 'គ្រូបង្រៀន', 'ថ្នាក់', 'មុខវិជ្ជា', 'មេរៀន/ម៉ោង', 'អ្នកចុះពិនិត្យ', 'ក្រុមបច្ចេកទេស', 'ពិន្ទុសរុប', 'អនុសាសន៍/កំណត់សម្គាល់'],
      ...inspectionRows,
    ];

    // 16. Directives
    const directivesMatrix: (string | number)[][] = [
      ['លេខសម្គាល់', 'ប្រភេទ', 'លេខដីកា', 'ឆ្នាំសិក្សា', 'ចំណងជើង', 'ចំនួនផ្នែក', 'អ្នកចុះហត្ថលេខា', 'កាលបរិច្ឆេទសុរិយគតិ', 'ថ្ងៃបង្កើត'],
      ...(db.directives || []).map((d) => [
        d.id || '',
        d.type || 'TECH',
        d.docNumber || '',
        d.academicYear || '',
        d.title || '',
        (d.sections || []).length,
        d.signName || '',
        d.signSolar || '',
        d.createdAt || '',
      ]),
    ];

    // 17. Notifications
    const notificationsMatrix: (string | number)[][] = [
      ['លេខសម្គាល់', 'ថ្ងៃម៉ោង', 'ប្រភេទ', 'អ្នកទទួល', 'ចំណងជើង', 'ខ្លឹមសារ', 'អ្នកផ្ញើ', 'ចំនួនអ្នកអាន'],
      ...(db.notifications || []).map((n) => [
        n.id || '',
        n.createdAt || '',
        n.type || '',
        n.targetUser || '',
        n.title || '',
        n.message || '',
        n.senderName || '',
        (n.readBy || []).length,
      ]),
    ];

    // 18-24. Library (7 Tabs)
    const libBooksMatrix: (string | number)[][] = [
      ['Barcode/កូដ', 'ចំណងជើងសៀវភៅ', 'អ្នកនិពន្ធ', 'ប្រភេទ', 'ISBN', 'ស្ថានភាព', 'អ្នកកំពុងខ្ចី', 'ថ្នាក់', 'ថ្ងៃខ្ចី', 'ថ្ងៃត្រូវសង'],
      ...(lib.books || []).map((b) => [
        b.code || '',
        b.title || '',
        b.author || '',
        b.category || '',
        b.isbn || '',
        b.status === 'borrowed' ? 'កំពុងខ្ចី' : 'ទំនេរ',
        b.borrower || '',
        b.borrowerClass || '',
        b.borrowedAt || '',
        b.dueDate || '',
      ]),
    ];

    const libMembersMatrix: (string | number)[][] = [
      ['លេខសម្គាល់', 'លេខកូដសមាជិក', 'គោត្តនាម-នាម', 'តួនាទី', 'ថ្នាក់', 'ទូរស័ព្ទ', 'ថ្ងៃចុះឈ្មោះ'],
      ...(lib.members || []).map((m) => [
        m.id || '',
        m.memberCode || '',
        m.name || '',
        m.role || '',
        m.className || '',
        m.phone || '',
        m.createdAt || '',
      ]),
    ];

    const libTxMatrix: (string | number)[][] = [
      ['លេខប្រតិបត្តិការ', 'កាលបរិច្ឆេទ', 'សកម្មភាព', 'កូដសៀវភៅ', 'ចំណងជើងសៀវភៅ', 'អ្នកខ្ចី/សង', 'អត្តលេខ', 'ថ្នាក់', 'ថ្ងៃកំណត់សង', 'អនុវត្តដោយ'],
      ...(lib.transactions || []).map((t) => [
        t.id || '',
        t.date || '',
        t.action || '',
        t.bookCode || '',
        t.bookTitle || '',
        t.memberName || '',
        t.memberCode || '',
        t.className || '',
        t.dueDate || '',
        t.handledBy || '',
      ]),
    ];

    const libReqMatrix: (string | number)[][] = [
      ['លេខសំណើ', 'ថ្ងៃដាក់ស្នើ', 'ប្រភេទសំណើ', 'តួនាទីអ្នកស្នើ', 'ឈ្មោះអ្នកស្នើ', 'ថ្នាក់/អង្គភាព', 'បញ្ជីសៀវភៅ', 'ចំនួនប្រភេទ', 'ចំនួនក្បាល', 'ថ្ងៃ/ខែសង', 'ស្ថានភាព', 'អ្នកពិនិត្យ', 'មូលហេតុបដិសេធ'],
      ...(lib.requests || []).map((r) => [
        r.id || '',
        r.createdAt || '',
        r.type || '',
        r.requesterRole || '',
        r.studentName || '',
        r.className || r.visitorOrganization || '',
        (r.books || []).map((b) => `${b.title} (${b.code}) x${b.quantity || 1}`).join('; '),
        r.totalTypes || (r.books || []).length,
        r.totalCopies || (r.books || []).length,
        r.returnMonth || r.requestedDueDate || '',
        r.status || '',
        r.reviewedBy || '',
        r.rejectionReason || '',
      ]),
    ];

    const libClassLoansMatrix: (string | number)[][] = [
      ['លេខសម្គាល់', 'ប្រភេទ', 'បុគ្គលិក/គ្រូ', 'ថ្នាក់', 'បញ្ជីសៀវភៅ', 'ចំនួនប្រភេទ', 'ចំនួនក្បាល', 'ថ្ងៃខ្ចី', 'ថ្ងៃ/ខែត្រូវសង', 'ស្ថានភាព', 'ថ្ងៃសងពិតប្រាកដ', 'អនុម័តដោយ'],
      ...(lib.classLoans || []).map((l) => [
        l.id || '',
        l.loanKind === 'TEACHING' ? 'ខ្ចីសម្រាប់បង្រៀន' : 'សៀវភៅសិក្សាគោល',
        l.staffName || '',
        l.className || '',
        (l.items || []).map((it) => `${it.title} x${it.quantity || 1}`).join('; '),
        l.totalTypes || 0,
        l.totalCopies || 0,
        l.borrowedAt || '',
        l.returnMonth || l.dueDate || '',
        l.status === 'returned' ? 'បានសង' : 'កំពុងខ្ចី',
        l.returnedAt || '',
        l.approvedBy || '',
      ]),
    ];

    const libReadersMatrix: (string | number)[][] = [
      ['លេខសម្គាល់', 'កាលបរិច្ឆេទ', 'ម៉ោង', 'ប្រភេទអ្នកអាន', 'ឈ្មោះ', 'អត្តលេខ', 'ថ្នាក់/អង្គភាព', 'វិធីចូល', 'កត់ត្រាដោយ'],
      ...(lib.readerLogs || []).map((r) => [
        r.id || '',
        r.date || '',
        r.time || '',
        r.visitorType || 'STUDENT',
        r.studentName || '',
        r.studentCode || '',
        r.className || r.visitorOrganization || '',
        r.method || '',
        r.recordedBy || '',
      ]),
    ];

    const libDigitalMatrix: (string | number)[][] = [
      ['លេខសម្គាល់', 'ចំណងជើង', 'អ្នកនិពន្ធ/ប្រភព', 'ប្រភេទ', 'ទម្រង់', 'ប្រភពដើម', 'តំណភ្ជាប់ (URL)', 'បរិយាយ', 'ថ្ងៃបន្ថែម'],
      ...(lib.digitalItems || []).map((d) => [
        d.id || '',
        d.title || '',
        d.author || '',
        d.category || '',
        d.format || '',
        d.sourceName || 'វិទ្យាល័យ ស្រែណូយ',
        d.url || '',
        d.description || '',
        d.addedAt || '',
      ]),
    ];

    // 25. Unified System Operations Log (live universal operationLogs + historical events)
    const opsRows: { ts: string; module: string; actor: string; action: string; detail: string; status: string }[] = [];
    (db.operationLogs || []).slice(0, 600).forEach((op) =>
      opsRows.push({
        ts: op.timestamp || '',
        module: op.module || 'ប្រព័ន្ធ',
        actor: op.actor || '',
        action: op.summary || '',
        detail: `${op.method} ${op.path}`,
        status: 'RECORDED',
      })
    );
    (db.usageLogs || []).slice(0, 200).forEach((u) =>
      opsRows.push({
        ts: u.timestamp || '',
        module: u.feature || 'ប្រព័ន្ធ',
        actor: u.userName || '',
        action: u.action || '',
        detail: u.locationText || '',
        status: 'LOG',
      })
    );
    (db.attendance || []).slice(0, 250).forEach((a) =>
      opsRows.push({
        ts: `${a.date || ''} ${a.time || ''}`.trim(),
        module: 'វត្តមាន',
        actor: a.employee || '',
        action: `${a.type || ''} (${a.session || ''})`,
        detail: `${a.method || ''} · ${a.distance || ''}`,
        status: a.status || '',
      })
    );
    (db.leaveHistory || []).slice(0, 150).forEach((l) =>
      opsRows.push({
        ts: l.createdAt || l.startDate || '',
        module: 'ច្បាប់ឈប់សម្រាក',
        actor: l.employee || '',
        action: `${l.leaveType || ''} (${l.days || 0} ថ្ងៃ)`,
        detail: `${l.startDate || ''} → ${l.returnDate || ''} · ${l.reason || ''}`,
        status: l.status || '',
      })
    );
    (db.resourceRequests || []).slice(0, 150).forEach((r) =>
      opsRows.push({
        ts: r.createdAt || '',
        module: 'សំណើថវិកា/សម្ភារៈ',
        actor: r.requesterName || '',
        action: `${r.reqType || ''}: ${r.itemName || ''}`,
        detail: `${r.amountQty || ''} · ${r.purpose || ''}`,
        status: r.status || '',
      })
    );
    (lib.requests || []).slice(0, 200).forEach((r) =>
      opsRows.push({
        ts: r.createdAt || '',
        module: 'បណ្ណាល័យ (សំណើ)',
        actor: r.studentName || '',
        action: r.type || '',
        detail: `${(r.books || []).map((b) => b.title).slice(0, 3).join(', ')} (${r.totalCopies || (r.books || []).length} ក្បាល)`,
        status: `${r.status}${r.reviewedBy ? ` (${r.reviewedBy})` : ''}`,
      })
    );
    (lib.transactions || []).slice(0, 200).forEach((t) =>
      opsRows.push({
        ts: t.date || '',
        module: 'បណ្ណាល័យ (ខ្ចី-សង)',
        actor: t.memberName || '',
        action: t.action || '',
        detail: `${t.bookTitle || ''} (${t.bookCode || ''})`,
        status: t.handledBy || 'DONE',
      })
    );
    opsRows.sort((a, b) => b.ts.localeCompare(a.ts));

    const opsMatrix: (string | number)[][] = [
      ['កាលបរិច្ឆេទ-ម៉ោង', 'ផ្នែកប្រតិបត្តិការ', 'អ្នកអនុវត្ត/អ្នកស្នើ', 'សកម្មភាព', 'ព័ត៌មានលម្អិត', 'ស្ថានភាព/អ្នកអនុម័ត'],
      ...opsRows.slice(0, 1500).map((o) => [o.ts, o.module, o.actor, o.action, o.detail, o.status]),
    ];

    // 26. Digital Library Visits & Link Clicks
    const libDigitalVisitsMatrix: (string | number)[][] = [
      ['លេខសម្គាល់', 'កាលបរិច្ឆេទ', 'ម៉ោង', 'ប្រភេទសកម្មភាព', 'គោលដៅ / បណ្ណាល័យ', 'តំណភ្ជាប់ (URL)', 'ប្រភេទអ្នកចូល', 'ឈ្មោះអ្នកចូល', 'ថ្នាក់', 'ទំព័រប្រភព'],
      ...(lib.digitalVisits || []).map((v) => [
        v.id || '',
        v.date || '',
        v.time || '',
        v.kind === 'portal_open'
          ? 'ចូលមុខងារបណ្ណាល័យឌីជីថល'
          : v.kind === 'portal_link'
            ? 'ចុចចូលលីងបណ្ណាល័យដៃគូ'
            : 'បើកឯកសារ PDF/Link',
        v.targetName || '',
        v.targetUrl || '',
        v.visitorType === 'STUDENT'
          ? 'សិស្ស'
          : v.visitorType === 'STAFF'
            ? 'បុគ្គលិក/គ្រូ'
            : v.visitorType === 'GUEST'
              ? 'ភ្ញៀវ/សាធារណៈ'
              : 'មិនទាន់ចុះឈ្មោះ (QR)',
        v.visitorName || '',
        v.className || '',
        v.source || '',
      ]),
    ];

    // 27. Library Student Readers Aggregated by Class
    const studentGenderLookup = new Map<string, string>();
    const classTotalSizeMap = new Map<string, number>();
    for (const s of db.studentsInfor || []) {
      const cls = String(s.className || '').trim();
      const g = String(s.gender || '').trim();
      if (cls) classTotalSizeMap.set(cls, (classTotalSizeMap.get(cls) || 0) + 1);
      if (s.id) studentGenderLookup.set(`ID:${String(s.id).trim().toLowerCase()}`, g);
      if (s.studentId) studentGenderLookup.set(`ID:${String(s.studentId).trim().toLowerCase()}`, g);
      if (s.studentName) studentGenderLookup.set(`NM:${cls.toLowerCase()}::${normalizeName(s.studentName)}`, g);
    }
    const studentReaderLogs = (lib.readerLogs || []).filter(
      (r) => (r.visitorType || 'STUDENT') === 'STUDENT'
    );
    const totalStudentVisits = studentReaderLogs.length;
    const classAggMap = new Map<
      string,
      { className: string; visits: number; femaleVisits: number; maleVisits: number; uniqueStudents: Set<string> }
    >();
    for (const r of studentReaderLogs) {
      const cls = String(r.className || 'មិនមានថ្នាក់').trim() || 'មិនមានថ្នាក់';
      const entry = classAggMap.get(cls) || {
        className: cls,
        visits: 0,
        femaleVisits: 0,
        maleVisits: 0,
        uniqueStudents: new Set<string>(),
      };
      entry.visits += 1;
      const key = r.studentCode
        ? `ID:${String(r.studentCode).trim().toLowerCase()}`
        : `NM:${cls.toLowerCase()}::${normalizeName(r.studentName || '')}`;
      entry.uniqueStudents.add(key);
      const gender =
        (r.studentCode && studentGenderLookup.get(`ID:${String(r.studentCode).trim().toLowerCase()}`)) ||
        studentGenderLookup.get(`NM:${cls.toLowerCase()}::${normalizeName(r.studentName || '')}`) ||
        '';
      if (gender.includes('ស្រី') || gender.toLowerCase() === 'f' || gender.toLowerCase() === 'female') {
        entry.femaleVisits += 1;
      } else if (gender) {
        entry.maleVisits += 1;
      }
      classAggMap.set(cls, entry);
    }
    const classAggList = Array.from(classAggMap.values()).sort((a, b) =>
      b.visits !== a.visits ? b.visits - a.visits : a.className.localeCompare(b.className, 'km')
    );
    const libReadersByClassMatrix: (string | number)[][] = [
      ['ថ្នាក់', 'សិស្សសរុបក្នុងថ្នាក់', 'ចំនួនដងចូលអានសរុប', 'សិស្សចូលអានផ្ទាល់ខ្លួន', 'ស្រី (ដង)', 'ប្រុស (ដង)', 'ភាគរយ (%)'],
      ...classAggList.map((c) => [
        c.className,
        classTotalSizeMap.get(c.className) || 0,
        c.visits,
        c.uniqueStudents.size,
        c.femaleVisits,
        c.maleVisits,
        totalStudentVisits > 0 ? Number(((c.visits / totalStudentVisits) * 100).toFixed(1)) : 0,
      ]),
    ];

    const tabs = [
      { key: 'attendance', tabName: attendanceTabName, label: 'វត្តមាន (ទម្រង់ v5.2)', rows: Math.max(0, attendanceMatrix.length - 1), matrix: attendanceMatrix },
      { key: 'ops_log', tabName: 'System_Operations_Log', label: 'កំណត់ត្រាប្រតិបត្តិការសរុប', rows: Math.max(0, opsMatrix.length - 1), matrix: opsMatrix },
      { key: 'infor', tabName: 'INFOR', label: 'ព័ត៌មានបុគ្គលិក', rows: Math.max(0, inforMatrix.length - 1), matrix: inforMatrix },
      { key: 'timetable', tabName: 'Timetable', label: 'កាលវិភាគបង្រៀន', rows: Math.max(0, timetableMatrix.length - 1), matrix: timetableMatrix },
      { key: 'leaves', tabName: 'Leaves', label: 'ប្រវត្តិច្បាប់ឈប់សម្រាក', rows: Math.max(0, leavesMatrix.length - 1), matrix: leavesMatrix },
      { key: 'missions', tabName: 'Missions', label: 'បេសកកម្ម', rows: Math.max(0, missionsMatrix.length - 1), matrix: missionsMatrix },
      { key: 'resources', tabName: 'Resource_Requests', label: 'សំណើថវិកា-សម្ភារៈ', rows: Math.max(0, resourcesMatrix.length - 1), matrix: resourcesMatrix },
      { key: 'staff_reports', tabName: 'Staff_Reports', label: 'របាយការណ៍បុគ្គលិក', rows: Math.max(0, staffReportsMatrix.length - 1), matrix: staffReportsMatrix },
      { key: 'suggestions', tabName: 'Suggestions', label: 'ប្រអប់មតិកែលម្អ', rows: Math.max(0, suggestionsMatrix.length - 1), matrix: suggestionsMatrix },
      { key: 'meetings', tabName: 'Meetings', label: 'កិច្ចប្រជុំ & កំណត់ហេតុ', rows: Math.max(0, meetingsMatrix.length - 1), matrix: meetingsMatrix },
      { key: 'students', tabName: 'Students_Infor', label: 'ទិន្នន័យសិស្ស', rows: Math.max(0, studentsMatrix.length - 1), matrix: studentsMatrix },
      { key: 'student_attendance', tabName: 'Student_Attendance', label: 'វត្តមានសិស្សប្រចាំថ្ងៃ', rows: Math.max(0, studentAttMatrix.length - 1), matrix: studentAttMatrix },
      { key: 'homeroom_exams', tabName: 'Homeroom_Exams', label: 'ពិន្ទុប្រឡងសិស្ស', rows: Math.max(0, homeroomExamsMatrix.length - 1), matrix: homeroomExamsMatrix },
      { key: 'scholarship', tabName: 'Scholarship_MJJ', label: 'អាហារូបករណ៍ មជជ', rows: Math.max(0, scholarshipMatrix.length - 1), matrix: scholarshipMatrix },
      { key: 'sec_school', tabName: 'SEC_School', label: 'តារាង SEC_School', rows: Math.max(0, secSchoolMatrix.length - 1), matrix: secSchoolMatrix },
      { key: 'inspections', tabName: 'Inspections', label: 'អធិការកិច្ច & ផែនការ', rows: Math.max(0, inspectionsMatrix.length - 1), matrix: inspectionsMatrix },
      { key: 'directives', tabName: 'Directives', label: 'ដីកាបង្កើតក្រុម', rows: Math.max(0, directivesMatrix.length - 1), matrix: directivesMatrix },
      { key: 'notifications', tabName: 'Notifications', label: 'សេចក្ដីជូនដំណឹង', rows: Math.max(0, notificationsMatrix.length - 1), matrix: notificationsMatrix },
      { key: 'lib_books', tabName: 'Library_Books', label: 'បណ្ណាល័យ៖ បញ្ជីសៀវភៅ', rows: Math.max(0, libBooksMatrix.length - 1), matrix: libBooksMatrix },
      { key: 'lib_members', tabName: 'Library_Members', label: 'បណ្ណាល័យ៖ សមាជិក', rows: Math.max(0, libMembersMatrix.length - 1), matrix: libMembersMatrix },
      { key: 'lib_tx', tabName: 'Library_Transactions', label: 'បណ្ណាល័យ៖ ខ្ចី-សង', rows: Math.max(0, libTxMatrix.length - 1), matrix: libTxMatrix },
      { key: 'lib_req', tabName: 'Library_Requests', label: 'បណ្ណាល័យ៖ សំណើខ្ចី-សង', rows: Math.max(0, libReqMatrix.length - 1), matrix: libReqMatrix },
      { key: 'lib_class', tabName: 'Library_ClassLoans', label: 'បណ្ណាល័យ៖ ខ្ចីសម្រាប់ថ្នាក់', rows: Math.max(0, libClassLoansMatrix.length - 1), matrix: libClassLoansMatrix },
      { key: 'lib_readers', tabName: 'Library_Readers', label: 'បណ្ណាល័យ៖ អ្នកចូលអាន', rows: Math.max(0, libReadersMatrix.length - 1), matrix: libReadersMatrix },
      { key: 'lib_readers_by_class', tabName: 'Library_Readers_ByClass', label: 'បណ្ណាល័យ៖ ចូលអានតាមថ្នាក់', rows: Math.max(0, libReadersByClassMatrix.length - 1), matrix: libReadersByClassMatrix },
      { key: 'lib_digital', tabName: 'Library_Digital', label: 'បណ្ណាល័យ៖ ឌីជីថល PDF/Link', rows: Math.max(0, libDigitalMatrix.length - 1), matrix: libDigitalMatrix },
      { key: 'lib_digital_visits', tabName: 'Library_Digital_Visits', label: 'បណ្ណាល័យ៖ ស្ថិតិឌីជីថល & លីង', rows: Math.max(0, libDigitalVisitsMatrix.length - 1), matrix: libDigitalVisitsMatrix },
    ];

    const lastSync = db.settings.masterSheetLastSync || '';
    const allOpLogs = Array.isArray(db.operationLogs) ? db.operationLogs : [];
    const pendingOps = lastSync ? allOpLogs.filter((op) => (op.timestamp || '') > lastSync) : allOpLogs;

    return {
      generatedAt,
      academicYear,
      attendanceTabName,
      pendingArchiveOpsCount: pendingOps.length,
      recentPendingOps: pendingOps.slice(0, 15),
      hasEnvWebhook: Boolean((process.env.GOOGLE_SHEET_WEBHOOK_URL || '').trim()),
      tabs,
    };
  }

  async function pushArchiveToMasterWebhook(
    db: import('./src/types').DatabaseSchema
  ): Promise<{ success: boolean; syncedAt?: string; tabCount?: number; message: string }> {
    const webhookUrl = (
      db.settings.masterSheetWebhookUrl ||
      process.env.GOOGLE_SHEET_WEBHOOK_URL ||
      ''
    ).trim();
    if (!webhookUrl) {
      return {
        success: false,
        message: 'មិនទាន់បានកំណត់ Google Apps Script Webhook URL ទេ!',
      };
    }
    if (!/^https:\/\//i.test(webhookUrl)) {
      return {
        success: false,
        message: 'Webhook URL ត្រូវតែចាប់ផ្ដើមដោយ https://',
      };
    }

    const exported = buildMasterArchiveExport(db);
    const payload = {
      action: 'SYNC_ALL_TABS',
      schoolName: db.settings.orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ',
      academicYear: exported.academicYear,
      generatedAt: exported.generatedAt,
      masterSheetId: db.settings.masterSheetId || '',
      tabs: exported.tabs.map((t) => ({
        tabName: t.tabName,
        label: t.label,
        rows: t.rows,
        matrix: t.matrix,
      })),
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);
    try {
      const resp = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        redirect: 'follow',
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const text = await resp.text();
      if (!resp.ok) {
        const errMsg = `HTTP ${resp.status}: ${text.slice(0, 140)}`;
        db.settings.masterSheetLastAutoError = errMsg;
        isInternalAutoSyncWrite = true;
        try {
          saveDb(db);
        } finally {
          isInternalAutoSyncWrite = false;
        }
        return { success: false, message: errMsg };
      }

      const syncedAt = getNowDateTime();
      db.settings.masterSheetLastSync = syncedAt;
      db.settings.masterSheetLastAutoError = '';
      isInternalAutoSyncWrite = true;
      try {
        saveDb(db);
      } finally {
        isInternalAutoSyncWrite = false;
      }
      return {
        success: true,
        syncedAt,
        tabCount: exported.tabs.length,
        message: `បានរក្សាទុកទិន្នន័យទាំង ${exported.tabs.length} សន្លឹកទៅ Google Sheet ដោយស្វ័យប្រវត្តិជោគជ័យ!`,
      };
    } catch (err: any) {
      const errMsg = String(err?.message || 'មិនអាចតភ្ជាប់ទៅ Google Sheet Webhook បានទេ');
      db.settings.masterSheetLastAutoError = errMsg.slice(0, 180);
      isInternalAutoSyncWrite = true;
      try {
        saveDb(db);
      } finally {
        isInternalAutoSyncWrite = false;
      }
      return { success: false, message: errMsg };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  function scheduleMasterSheetAutoSync(db: import('./src/types').DatabaseSchema, delayMs = 3500) {
    if (isInternalAutoSyncWrite) return;
    const webhookUrl = (
      db.settings.masterSheetWebhookUrl ||
      process.env.GOOGLE_SHEET_WEBHOOK_URL ||
      ''
    ).trim();
    if (!webhookUrl || db.settings.masterSheetAutoSync === false) return;

    if (masterSheetAutoSyncTimer) {
      clearTimeout(masterSheetAutoSyncTimer);
    }
    masterSheetAutoSyncTimer = setTimeout(async () => {
      masterSheetAutoSyncTimer = null;
      if (masterSheetAutoSyncInFlight) {
        masterSheetAutoSyncPendingAgain = true;
        return;
      }
      masterSheetAutoSyncInFlight = true;
      try {
        const latestDb = loadDb();
        await pushArchiveToMasterWebhook(latestDb);
      } catch (err) {
        console.warn('[AutoSheetSync] Background sync failed:', err);
      } finally {
        masterSheetAutoSyncInFlight = false;
        if (masterSheetAutoSyncPendingAgain) {
          masterSheetAutoSyncPendingAgain = false;
          scheduleMasterSheetAutoSync(loadDb(), 2500);
        }
      }
    }, delayMs);
  }

  registerOnDbSavedListener((savedDb, targetYear) => {
    if (targetYear === DEFAULT_ACADEMIC_YEAR) {
      scheduleMasterSheetAutoSync(savedDb, 3500);
    }
  });

  app.get('/api/sheets-archive/export', (_req, res) => {
    const db = loadDb();
    clearOldBackups(0);
    const exported = buildMasterArchiveExport(db);
    res.json({
      success: true,
      ...exported,
    });
  });

  app.post('/api/sheets-archive/auto-sync-now', async (_req, res) => {
    const db = loadDb();
    const result = await pushArchiveToMasterWebhook(db);
    const { masterPass: _mp, telegramToken: _tt, ...safeSettings } = db.settings;
    if (!result.success) {
      res.status(400).json({
        success: false,
        message: result.message,
        settings: safeSettings,
      });
      return;
    }
    res.json({
      success: true,
      syncedAt: result.syncedAt,
      tabCount: result.tabCount,
      message: result.message,
      settings: safeSettings,
    });
  });

  // ==================== STUDENT DISCIPLINE & MERIT + PARENT TELEGRAM ALERTS ====================
  app.get('/api/discipline', (req, res) => {
    const db = loadDb();
    const className = String(req.query.className || '').trim().toUpperCase();
    const list = (db.studentDiscipline || []).filter((d) =>
      className && className !== 'ALL' ? String(d.className || '').trim().toUpperCase() === className : true
    );
    res.json({
      success: true,
      records: list.sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))),
      classTelegramChats: db.classTelegramChats || {},
    });
  });

  app.post('/api/discipline', async (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const studentName = String(body.studentName || '').trim().slice(0, 120);
    const className = String(body.className || '').trim().slice(0, 40);
    const type: 'MERIT' | 'DISCIPLINE' = body.type === 'DISCIPLINE' ? 'DISCIPLINE' : 'MERIT';
    const category = String(body.category || '').trim().slice(0, 120);
    const description = String(body.description || '').trim().slice(0, 500);
    const date = String(body.date || getTodayYMD()).trim().slice(0, 20);
    const rawPts = Number(body.points);
    const points = Number.isFinite(rawPts)
      ? Math.max(-50, Math.min(50, Math.round(rawPts)))
      : type === 'MERIT'
      ? 5
      : -5;

    if (!studentName || !className || !category) {
      res.status(400).json({ success: false, message: 'សូមបំពេញឈ្មោះសិស្ស ថ្នាក់ និងប្រភេទកំណត់ត្រា!' });
      return;
    }

    const record: import('./src/types').StudentDisciplineRecord = {
      id: `DISC-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      studentId: String(body.studentId || '').trim().slice(0, 60),
      studentCode: String(body.studentCode || body.studentId || '').trim().slice(0, 60),
      studentName,
      className,
      academicYear: String(body.academicYear || '').trim().slice(0, 20) || undefined,
      date,
      type,
      category,
      points: type === 'DISCIPLINE' && points > 0 ? -points : points,
      description,
      recordedBy: String(body.recordedBy || 'គ្រូបន្ទុកថ្នាក់').trim().slice(0, 120),
      notifiedParent: false,
      createdAt: getNowDateTime(),
    };

    let telegramMsg = '';
    if (body.sendTelegram) {
      const classChat = (db.classTelegramChats || {})[className.toUpperCase()] || String(body.chatId || '').trim();
      const icon = type === 'MERIT' ? '🌟' : '⚠️';
      const heading =
        type === 'MERIT'
          ? 'ការលើកទឹកចិត្ត / កំណត់ត្រាល្អរបស់សិស្ស'
          : 'ជូនដំណឹងបញ្ហាវិន័យសិស្សដល់អាណាព្យាបាល';
      const textHtml = [
        `${icon} <b>${heading}</b>`,
        `🏫 ${escapeTelegramHtml(db.settings.orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ')}`,
        `👤 សិស្ស៖ <b>${escapeTelegramHtml(studentName)}</b> | ថ្នាក់ទី <b>${escapeTelegramHtml(className)}</b>`,
        `📅 កាលបរិច្ឆេទ៖ ${escapeTelegramHtml(date)}`,
        `📌 ប្រភេទ៖ ${escapeTelegramHtml(category)} (${record.points >= 0 ? `+${record.points}` : record.points} ពិន្ទុសីលធម៌)`,
        description ? `📝 បរិយាយ៖ ${escapeTelegramHtml(description)}` : '',
        `👨‍🏫 កត់ត្រាដោយ៖ ${escapeTelegramHtml(record.recordedBy)}`,
      ]
        .filter(Boolean)
        .join('\n');

      const tg = await dispatchTelegramAdminAlert({
        event: 'PARENT_ALERT',
        textHtml,
        data: { type, studentName, className, date, category },
        forceTest: true,
        overrideChatId: classChat || undefined,
      });
      record.notifiedParent = tg.ok;
      telegramMsg = tg.ok ? ' និងបានផ្ញើសារជូនដំណឹង Telegram រួចរាល់!' : ` (Telegram៖ ${tg.message})`;
    }

    db.studentDiscipline = [record, ...(db.studentDiscipline || [])];
    saveDb(db);
    res.json({
      success: true,
      record,
      message: `បានរក្សាទុកកំណត់ត្រាសីលធម៌/វិន័យជោគជ័យ!${telegramMsg}`,
    });
  });

  app.delete('/api/discipline/:id', (req, res) => {
    const db = loadDb();
    const id = String(req.params.id || '').trim();
    const prev = db.studentDiscipline || [];
    const next = prev.filter((r) => r.id !== id);
    if (next.length === prev.length) {
      res.status(404).json({ success: false, message: 'រកមិនឃើញកំណត់ត្រាទេ!' });
      return;
    }
    db.studentDiscipline = next;
    saveDb(db);
    res.json({ success: true, message: 'បានលុបកំណត់ត្រាជោគជ័យ!' });
  });

  app.post('/api/homeroom/class-telegram', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const className = String(body.className || '').trim().toUpperCase();
    const chatId = String(body.chatId || '').trim().slice(0, 80);
    if (!className) {
      res.status(400).json({ success: false, message: 'សូមបញ្ជាក់ឈ្មោះថ្នាក់!' });
      return;
    }
    db.classTelegramChats = { ...(db.classTelegramChats || {}), [className]: chatId };
    saveDb(db);
    res.json({
      success: true,
      classTelegramChats: db.classTelegramChats,
      message: `បានរក្សាទុក Telegram Chat ID សម្រាប់ថ្នាក់ ${className} ជោគជ័យ!`,
    });
  });

  app.post('/api/homeroom/notify-parent', async (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const className = String(body.className || '').trim().slice(0, 40);
    const date = String(body.date || getTodayYMD()).trim().slice(0, 20);
    const teacherName = String(body.teacherName || 'គ្រូបង្រៀន').trim().slice(0, 120);
    const actorName = decodeHeaderActor(req.headers['x-actor-name']) || teacherName;
    const customChatId = String(body.chatId || '').trim().slice(0, 80);
    const items = Array.isArray(body.students) ? body.students : [];
    if (!actorName) {
      res.status(401).json({ success: false, message: 'សូមចូលប្រើគណនីជាមុនសិន!' });
      return;
    }
    if (!className || items.length === 0) {
      res.status(400).json({ success: false, message: 'មិនមានឈ្មោះសិស្សដើម្បីផ្ញើសារជូនដំណឹងទេ!' });
      return;
    }
    const access = canAccessStudentAttendanceClass(db, actorName, className);
    if (!access.allowed) {
      res.status(403).json({
        success: false,
        message: `អ្នកមិនមានសិទ្ធិផ្ញើសារជូនដំណឹងសម្រាប់ថ្នាក់ទី ${className} ទេ!`,
      });
      return;
    }

    const classChat =
      customChatId || (db.classTelegramChats || {})[className.toUpperCase()] || '';
    const lines = items.slice(0, 30).map((s: any, idx: number) => {
      const stName = escapeTelegramHtml(s?.studentName || '');
      const reason = escapeTelegramHtml(s?.reason || 'អវត្តមានគ្មានច្បាប់');
      const phone = s?.parentPhone ? ` | ☎ ${escapeTelegramHtml(s.parentPhone)}` : '';
      return `${idx + 1}. <b>${stName}</b> — ${reason}${phone}`;
    });

    const textHtml = [
      `🔔 <b>ជូនដំណឹងអាណាព្យាបាល / ក្រុមថ្នាក់ទី ${escapeTelegramHtml(className)}</b>`,
      `🏫 ${escapeTelegramHtml(db.settings.orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ')}`,
      `📅 កាលបរិច្ឆេទ៖ ${escapeTelegramHtml(date)} | ចំនួនសិស្ស៖ <b>${items.length} នាក់</b>`,
      '',
      ...lines,
      '',
      `👨‍🏫 រាយការណ៍ដោយ៖ ${escapeTelegramHtml(teacherName)}`,
    ].join('\n');

    const tg = await dispatchTelegramAdminAlert({
      event: 'PARENT_ALERT',
      textHtml,
      data: { className, date, count: items.length },
      forceTest: true,
      overrideChatId: classChat || undefined,
    });

    res.json({
      success: tg.ok,
      message: tg.ok
        ? `បានផ្ញើសារជូនដំណឹងតាម Telegram សម្រាប់សិស្ស ${items.length} នាក់ជោគជ័យ!`
        : tg.message,
    });
  });

  // ==================== SCHOOL ANNOUNCEMENTS & ACADEMIC CALENDAR ====================
  app.get('/api/school-events', (_req, res) => {
    const db = loadDb();
    const events = (db.schoolEvents || []).sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return String(b.startDate || '').localeCompare(String(a.startDate || ''));
    });
    res.json({ success: true, events });
  });

  app.post('/api/school-events', async (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']) || String(body.createdBy || '').trim();
    const actorSession = headerActor ? buildUserSession(db, headerActor, normalizeName(headerActor) === 'admin') : null;
    const canManageAnnouncements = Boolean(
      body.isAdmin || actorSession?.isAdmin || actorSession?.allowedTabs?.includes('announcements')
    );
    if (!canManageAnnouncements) {
      res.status(403).json({ success: false, message: 'មានតែគណៈគ្រប់គ្រង / Admin ឬអ្នកមានតួនាទីពាក់ព័ន្ធប៉ុណ្ណោះដែលអាចបង្កើត ឬកែប្រែប្រកាសសាលាបាន!' });
      return;
    }
    const title = String(body.title || '').trim().slice(0, 200);
    const description = String(body.description || '').trim().slice(0, 2000);
    const startDate = String(body.startDate || getTodayYMD()).trim().slice(0, 20);
    const endDate = String(body.endDate || '').trim().slice(0, 20) || undefined;
    const allowedTypes = ['EXAM', 'HOLIDAY', 'MEETING', 'ANNOUNCEMENT', 'EVENT'] as const;
    const type = (allowedTypes as readonly string[]).includes(String(body.type || ''))
      ? (body.type as import('./src/types').SchoolCalendarEvent['type'])
      : 'ANNOUNCEMENT';
    const audience =
      body.audience === 'STAFF' || body.audience === 'STUDENTS' ? body.audience : 'ALL';

    if (!title) {
      res.status(400).json({ success: false, message: 'សូមបញ្ចូលចំណងជើងសេចក្ដីប្រកាស ឬព្រឹត្តិការណ៍!' });
      return;
    }

    const existingList = db.schoolEvents || [];
    const editId = String(body.id || '').trim();
    const nowDt = getNowDateTime();
    let savedEvent: import('./src/types').SchoolCalendarEvent;

    if (editId && existingList.some((e) => e.id === editId)) {
      savedEvent = {
        ...existingList.find((e) => e.id === editId)!,
        title,
        type,
        startDate,
        endDate,
        description,
        pinned: Boolean(body.pinned),
        audience,
      };
      db.schoolEvents = existingList.map((e) => (e.id === editId ? savedEvent : e));
    } else {
      savedEvent = {
        id: `EVT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title,
        type,
        startDate,
        endDate,
        description,
        pinned: Boolean(body.pinned),
        audience,
        createdBy: String(body.createdBy || 'Admin').trim().slice(0, 120),
        createdAt: nowDt,
        telegramSent: false,
      };
      db.schoolEvents = [savedEvent, ...existingList];
    }

    let tgNote = '';
    if (body.sendTelegram) {
      const typeLabelMap: Record<string, string> = {
        EXAM: '📝 កាលបរិច្ឆេទប្រឡង',
        HOLIDAY: '🎉 ថ្ងៃឈប់សម្រាក',
        MEETING: '👥 ការប្រជុំបុគ្គលិក',
        ANNOUNCEMENT: '📢 សេចក្ដីជូនដំណឹងសាលា',
        EVENT: '📅 ព្រឹត្តិការណ៍សាលា',
      };
      const dateStr = endDate && endDate !== startDate ? `${startDate} ដល់ ${endDate}` : startDate;
      const textHtml = [
        `<b>${typeLabelMap[type] || '📢 ប្រកាសព័ត៌មានសាលា'}</b>`,
        `🏫 ${escapeTelegramHtml(db.settings.orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ')}`,
        `📌 <b>${escapeTelegramHtml(title)}</b>`,
        `📅 កាលបរិច្ឆេទ៖ ${escapeTelegramHtml(dateStr)}`,
        description ? `\n${escapeTelegramHtml(description)}` : '',
        `\n✍️ ប្រកាសដោយ៖ ${escapeTelegramHtml(savedEvent.createdBy)}`,
      ]
        .filter(Boolean)
        .join('\n');

      const tg = await dispatchTelegramAdminAlert({
        event: 'SCHOOL_ANNOUNCEMENT',
        textHtml,
        data: { id: savedEvent.id, title, type, startDate, endDate },
        forceTest: true,
      });
      savedEvent.telegramSent = tg.ok;
      tgNote = tg.ok ? ' និងបានផ្សព្វផ្សាយតាម Telegram រួចរាល់!' : ` (Telegram៖ ${tg.message})`;
    }

    saveDb(db);
    res.json({
      success: true,
      event: savedEvent,
      events: db.schoolEvents,
      message: `បានរក្សាទុកសេចក្ដីប្រកាស/ប្រតិទិនជោគជ័យ!${tgNote}`,
    });
  });

  app.delete('/api/school-events/:id', (req, res) => {
    const db = loadDb();
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);
    const actorSession = headerActor ? buildUserSession(db, headerActor, normalizeName(headerActor) === 'admin') : null;
    const canDeleteAnnouncement = Boolean(
      req.query.isAdmin === 'true' ||
        req.body?.isAdmin ||
        actorSession?.isAdmin ||
        actorSession?.allowedTabs?.includes('announcements')
    );
    if (!canDeleteAnnouncement) {
      res.status(403).json({ success: false, message: 'មានតែ Admin ឬអ្នកមានតួនាទីពាក់ព័ន្ធប៉ុណ្ណោះដែលអាចលុបប្រកាសសាលាបាន!' });
      return;
    }
    const id = String(req.params.id || '').trim();
    db.schoolEvents = (db.schoolEvents || []).filter((e) => e.id !== id);
    saveDb(db);
    res.json({ success: true, events: db.schoolEvents, message: 'បានលុបសេចក្ដីប្រកាសជោគជ័យ!' });
  });

  // ==================== STATE PROPERTY INVENTORY (ការគ្រប់គ្រងទ្រព្យសម្បត្តិរដ្ឋ) ====================
  app.get('/api/state-properties', (_req, res) => {
    const db = loadDb();
    res.json({
      success: true,
      items: db.stateProperties || [],
    });
  });

  app.post('/api/state-properties/save', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);
    const actorSession = headerActor ? buildUserSession(db, headerActor, normalizeName(headerActor) === 'admin') : null;
    if (!body.isAdmin && !body.isLeader && !actorSession?.isAdmin && !actorSession?.allowedTabs?.includes('stateproperty')) {
      res.status(403).json({ success: false, message: 'មានតែគណៈគ្រប់គ្រង ឬ Admin ប៉ុណ្ណោះដែលអាចកែប្រែបញ្ជីទ្រព្យសម្បត្តិរដ្ឋបាន!' });
      return;
    }

    const allowedConds = ['ល្អ', 'មធ្យម', 'ខូច', 'ជម្រះបញ្ជី'] as const;
    const nowDt = getNowDateTime();
    const current = db.stateProperties || [];

    const sanitizeItem = (raw: any, idxHint: number): import('./src/types').StatePropertyItem => {
      const cond = (allowedConds as readonly string[]).includes(String(raw?.condition || ''))
        ? (raw.condition as import('./src/types').StatePropertyItem['condition'])
        : 'ល្អ';
      const id = String(raw?.id || '').trim() || `PROP-${Date.now()}-${idxHint}`;
      const rawTag = String(raw?.assetTag || '').trim().replace(/-\d{2,3}\s*~\s*\d{2,3}$/, '').trim().slice(0, 80);
      const assetTag =
        rawTag ||
        `SRN-PROP-${new Date().getFullYear()}-${String(current.length + idxHint + 1).padStart(4, '0')}`;
      const allowedSheets = ['5', '6', '7', '8', '9'] as const;
      const sheetType = (allowedSheets as readonly string[]).includes(String(raw?.sheetType || ''))
        ? (String(raw.sheetType) as '5' | '6' | '7' | '8' | '9')
        : undefined;
      let sheetExtra: Record<string, string | boolean> | undefined;
      if (raw?.sheetExtra && typeof raw.sheetExtra === 'object') {
        const cleanedExtra: Record<string, string | boolean> = {};
        Object.entries(raw.sheetExtra as Record<string, unknown>)
          .slice(0, 80)
          .forEach(([k, v]) => {
            const key = String(k || '').trim().slice(0, 60);
            if (!key) return;
            cleanedExtra[key] = typeof v === 'boolean' ? v : String(v ?? '').trim().slice(0, 600);
          });
        if (Object.keys(cleanedExtra).length > 0) sheetExtra = cleanedExtra;
      }
      return {
        id,
        assetTag,
        sheetType,
        sheetExtra,
        category: String(raw?.category || 'សម្ភារៈការិយាល័យ').trim().slice(0, 120),
        description: String(raw?.description || '').trim().slice(0, 240),
        useDate: String(raw?.useDate || getTodayYMD()).trim().slice(0, 30),
        manufacturer: String(raw?.manufacturer || '').trim().slice(0, 120),
        modelName: String(raw?.modelName || '').trim().slice(0, 120),
        serialNumber: String(raw?.serialNumber || '').trim().slice(0, 120),
        quantity: Math.max(1, Math.min(500, Math.floor(Number(raw?.quantity) || 1))),
        valueRiels: Math.max(0, Number(raw?.valueRiels) || 0),
        condition: cond,
        source: String(raw?.source || 'ថវិការដ្ឋ').trim().slice(0, 140),
        assignedUser: String(raw?.assignedUser || '').trim().slice(0, 140),
        roomLocation: String(raw?.roomLocation || '').trim().slice(0, 120) || undefined,
        note: String(raw?.note || '').trim().slice(0, 400) || undefined,
        createdAt: String(raw?.createdAt || nowDt),
        updatedAt: nowDt,
      };
    };

    if (Array.isArray(body.items)) {
      const incoming = body.items
        .filter((it: any) => String(it?.description || '').trim())
        .slice(0, 5000)
        .map((it: any, idx: number) => sanitizeItem(it, idx));
      if (body.mergeScope === '9') {
        const preservedNonSheet9 = current.filter(
          (x) => x.sheetType && x.sheetType !== '9'
        );
        db.stateProperties = [...incoming, ...preservedNonSheet9].slice(0, 5000);
      } else {
        db.stateProperties = incoming;
      }
    } else if (body.item) {
      const cleaned = sanitizeItem(body.item, 0);
      if (!cleaned.description) {
        res.status(400).json({ success: false, message: 'សូមបញ្ចូលបរិយាយសម្ភារៈ!' });
        return;
      }
      const idx = current.findIndex((x) => x.id === cleaned.id);
      if (idx >= 0) {
        const next = [...current];
        next[idx] = { ...cleaned, createdAt: current[idx].createdAt || nowDt };
        db.stateProperties = next;
      } else {
        db.stateProperties = [cleaned, ...current];
      }
    } else {
      res.status(400).json({ success: false, message: 'ទិន្នន័យមិនត្រឹមត្រូវ!' });
      return;
    }

    saveDb(db);
    res.json({
      success: true,
      items: db.stateProperties,
      message: 'បានរក្សាទុកទិន្នន័យទ្រព្យសម្បត្តិរដ្ឋជោគជ័យ!',
    });
  });

  app.delete('/api/state-properties/:id', (req, res) => {
    const db = loadDb();
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);
    const actorSession = headerActor ? buildUserSession(db, headerActor, normalizeName(headerActor) === 'admin') : null;
    if (
      req.query.isAdmin !== 'true' &&
      req.query.isLeader !== 'true' &&
      !actorSession?.isAdmin &&
      !actorSession?.allowedTabs?.includes('stateproperty')
    ) {
      res.status(403).json({ success: false, message: 'គ្មានសិទ្ធិលុបទិន្នន័យទ្រព្យសម្បត្តិរដ្ឋទេ!' });
      return;
    }
    const id = String(req.params.id || '').trim();
    db.stateProperties = (db.stateProperties || []).filter((x) => x.id !== id);
    saveDb(db);
    res.json({
      success: true,
      items: db.stateProperties,
      message: 'បានលុបសម្ភារៈចេញពីបញ្ជីទ្រព្យសម្បត្តិរដ្ឋជោគជ័យ!',
    });
  });

  const ensurePropertyBook = (db: ReturnType<typeof loadDb>): import('./src/types').StatePropertyBookData => {
    const khDigits = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
    const toKh = (n: number | string) => String(n).replace(/\d/g, (d) => khDigits[Number(d)] || d);
    const org = db.settings?.orgInfo || {
      province: '',
      parentOrg: '',
      district: '',
      orgName: '',
      placeShort: '',
    };
    const prov = (org.province || '').replace(/^ខេត្ត\s*/, '').trim();
    const dist = (org.district || '').replace(/^ស្រុក\s*/, '').trim();
    const school = (org.orgName || '').trim();
    const yearKh = toKh(new Date().getFullYear());

    if (!db.statePropertyBook) {
      db.statePropertyBook = {
        fields: {
          s1_province: prov,
          s1_district: dist,
          s1_school: school,
          s1_year: yearKh,
          s1_footer_school: school,
          s1_footer_year: yearKh,
          s2_province: prov,
          s2_district: dist,
          s2_school: school,
          s3_province: prov,
          s3_district: dist,
          s3_school: school,
          s3_type: 'រប',
          s4_province: prov,
          s4_district: dist,
          s4_school: school,
          s4_type: 'រប',
          s6_province: prov,
          s6_district: dist,
          s6_school: school,
          s6_type: 'រប',
          s7_province: prov,
          s7_district: dist,
          s7_school: school,
          s7_type: 'រប',
          s8_province: prov,
          s8_district: dist,
          s8_school: school,
          s8_type: 'រប',
          s9_year: yearKh,
          s9_province: prov,
          s9_district: dist,
          s9_school: school,
          s9_type: 'រប',
        },
        buildingSheets: [
          {
            s5_province: prov,
            s5_type: 'រប',
            s5_district: dist,
            s5_school: school,
            s5_bldg_no1: '១',
            s5_bldg_no2: '១',
          },
        ],
        tables: { s2: [], s3: [], s6: [], s7: [], s8: [] },
        formQrToken: `PROPQR-${randomBytes(6).toString('hex').toUpperCase()}`,
      };
    }

    if (!db.statePropertyBook.formQrToken) {
      db.statePropertyBook.formQrToken = `PROPQR-${randomBytes(6).toString('hex').toUpperCase()}`;
    }
    if (!Array.isArray(db.statePropertyBook.buildingSheets) || db.statePropertyBook.buildingSheets.length === 0) {
      const legacyS5: Record<string, string | boolean> = {
        s5_province: prov,
        s5_type: 'រប',
        s5_district: dist,
        s5_school: school,
        s5_bldg_no1: '១',
        s5_bldg_no2: '១',
      };
      Object.entries(db.statePropertyBook.fields || {}).forEach(([k, v]) => {
        if (k.startsWith('s5_')) legacyS5[k] = v;
      });
      db.statePropertyBook.buildingSheets = [legacyS5];
    }
    if (!db.statePropertyBook.tables) {
      db.statePropertyBook.tables = { s2: [], s3: [], s6: [], s7: [], s8: [] };
    }
    return db.statePropertyBook;
  };

  app.get('/api/state-properties/book', (_req, res) => {
    const db = loadDb();
    const hadBook = Boolean(db.statePropertyBook?.formQrToken && db.statePropertyBook?.buildingSheets?.length);
    const book = ensurePropertyBook(db);
    if (!hadBook) saveDb(db);
    res.json({
      success: true,
      book,
    });
  });

  app.post('/api/state-properties/book/save', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    const headerActor = decodeHeaderActor(req.headers['x-actor-name']);
    const actorSession = headerActor ? buildUserSession(db, headerActor, normalizeName(headerActor) === 'admin') : null;
    if (!body.isAdmin && !body.isLeader && !actorSession?.isAdmin && !actorSession?.allowedTabs?.includes('stateproperty')) {
      res.status(403).json({
        success: false,
        message: 'មានតែគណៈគ្រប់គ្រង ឬ Admin ប៉ុណ្ណោះដែលអាចរក្សាទុកសៀវភៅទ្រព្យសម្បត្តិរដ្ឋបាន!',
      });
      return;
    }

    const existingBook = ensurePropertyBook(db);
    const rawBook = body.book || {};

    const sanitizeFieldMap = (obj: unknown): Record<string, string | boolean> => {
      const out: Record<string, string | boolean> = {};
      if (!obj || typeof obj !== 'object') return out;
      Object.entries(obj as Record<string, unknown>)
        .slice(0, 800)
        .forEach(([k, v]) => {
          const key = String(k).trim().slice(0, 80);
          if (!key) return;
          if (typeof v === 'boolean') out[key] = v;
          else out[key] = String(v ?? '').slice(0, 4000);
        });
      return out;
    };

    const sanitizeRows = (arr: unknown): Array<Record<string, string>> => {
      if (!Array.isArray(arr)) return [];
      return arr.slice(0, 2000).map((row) => {
        const out: Record<string, string> = {};
        if (row && typeof row === 'object') {
          Object.entries(row as Record<string, unknown>)
            .slice(0, 35)
            .forEach(([rk, rv]) => {
              const rKey = String(rk).trim().slice(0, 40);
              if (rKey) out[rKey] = String(rv ?? '').slice(0, 1500);
            });
        }
        return out;
      });
    };

    const rawBuildings = Array.isArray(rawBook.buildingSheets)
      ? rawBook.buildingSheets.slice(0, 100).map((b: unknown) => sanitizeFieldMap(b))
      : existingBook.buildingSheets || [];

    const rawTables = rawBook.tables && typeof rawBook.tables === 'object' ? (rawBook.tables as Record<string, unknown>) : {};
    const existingTables = (existingBook.tables || { s2: [], s3: [], s6: [], s7: [], s8: [] }) as Record<string, Array<Record<string, string>> | undefined>;
    const pickTable = (key: string) =>
      Array.isArray(rawTables[key]) ? sanitizeRows(rawTables[key]) : (existingTables[key] || undefined);

    db.statePropertyBook = {
      fields: {
        ...(existingBook.fields || {}),
        ...sanitizeFieldMap(rawBook.fields),
      },
      buildingSheets: rawBuildings.length > 0 ? rawBuildings : existingBook.buildingSheets,
      tables: {
        s2: Array.isArray(rawTables.s2) ? sanitizeRows(rawTables.s2) : (existingTables.s2 || []),
        s3: Array.isArray(rawTables.s3) ? sanitizeRows(rawTables.s3) : (existingTables.s3 || []),
        s6: Array.isArray(rawTables.s6) ? sanitizeRows(rawTables.s6) : (existingTables.s6 || []),
        s7: Array.isArray(rawTables.s7) ? sanitizeRows(rawTables.s7) : (existingTables.s7 || []),
        s8: Array.isArray(rawTables.s8) ? sanitizeRows(rawTables.s8) : (existingTables.s8 || []),
        ...(pickTable('s_inc_land') ? { s_inc_land: pickTable('s_inc_land') } : {}),
        ...(pickTable('s_inc_bldg') ? { s_inc_bldg: pickTable('s_inc_bldg') } : {}),
        ...(pickTable('s_inc_tech') ? { s_inc_tech: pickTable('s_inc_tech') } : {}),
        ...(pickTable('s_inc_veh') ? { s_inc_veh: pickTable('s_inc_veh') } : {}),
        ...(pickTable('s_inc_furn') ? { s_inc_furn: pickTable('s_inc_furn') } : {}),
        ...(pickTable('s_short') ? { s_short: pickTable('s_short') } : {}),
        ...(pickTable('s_val_summary') ? { s_val_summary: pickTable('s_val_summary') } : {}),
        ...(pickTable('s_dec_land') ? { s_dec_land: pickTable('s_dec_land') } : {}),
        ...(pickTable('s_dec_bldg') ? { s_dec_bldg: pickTable('s_dec_bldg') } : {}),
        ...(pickTable('s_dec_tech') ? { s_dec_tech: pickTable('s_dec_tech') } : {}),
        ...(pickTable('s_dec_veh') ? { s_dec_veh: pickTable('s_dec_veh') } : {}),
        ...(pickTable('s_dec_furn') ? { s_dec_furn: pickTable('s_dec_furn') } : {}),
        ...(pickTable('dmsp_land') ? { dmsp_land: pickTable('dmsp_land') } : {}),
        ...(pickTable('dmsp_bldg') ? { dmsp_bldg: pickTable('dmsp_bldg') } : {}),
        ...(pickTable('dmsp_tech') ? { dmsp_tech: pickTable('dmsp_tech') } : {}),
        ...(pickTable('dmsp_veh') ? { dmsp_veh: pickTable('dmsp_veh') } : {}),
        ...(pickTable('dmsp_furn') ? { dmsp_furn: pickTable('dmsp_furn') } : {}),
      },
      formQrToken: existingBook.formQrToken,
      updatedAt: getNowDateTime(),
      updatedBy: String(body.updatedBy || '').trim().slice(0, 120) || undefined,
    };

    saveDb(db);
    res.json({
      success: true,
      book: db.statePropertyBook,
      message: 'បានរក្សាទុកសៀវភៅបញ្ជីសារពើភណ្ឌទ្រព្យសម្បត្តិរដ្ឋជោគជ័យ!',
    });
  });

  app.post('/api/state-properties/book/rotate-token', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    if (!body.isAdmin && !body.isLeader) {
      res.status(403).json({ success: false, message: 'គ្មានសិទ្ធិប្តូរកូដ QR សុវត្ថិភាពទេ!' });
      return;
    }
    const book = ensurePropertyBook(db);
    book.formQrToken = `PROPQR-${randomBytes(6).toString('hex').toUpperCase()}`;
    book.updatedAt = getNowDateTime();
    saveDb(db);
    res.json({
      success: true,
      formQrToken: book.formQrToken,
      message: 'បានបង្កើតកូដ QR សុវត្ថិភាពថ្មីជោគជ័យ!',
    });
  });

  app.post('/api/state-properties/create-for-sheet', (req, res) => {
    const db = loadDb();
    const body = req.body || {};
    if (!body.isAdmin && !body.isLeader) {
      res.status(403).json({ success: false, message: 'មានតែគណៈគ្រប់គ្រង ឬ Admin ប៉ុណ្ណោះដែលអាចបន្ថែមទ្រព្យសម្បត្តិរដ្ឋបាន!' });
      return;
    }

    const sheetId = String(body.sheetId || '').trim() as '5' | '6' | '7' | '8' | '9';
    if (!['5', '6', '7', '8', '9'].includes(sheetId)) {
      res.status(400).json({ success: false, message: 'សូមជ្រើសរើសសន្លឹកកិច្ចការ 5, 6, 7, 8 ឬ 9!' });
      return;
    }

    const book = ensurePropertyBook(db);
    const data = body.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : {};
    const syncToBook = body.syncToBook !== false;
    const actorName = String(body.actorName || '').trim().slice(0, 120) || 'Admin';
    const khDigits = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
    const toKh = (n: number | string) => String(n).replace(/\d/g, (d) => khDigits[Number(d)] || d);
    const cleanStr = (v: unknown, max = 500) => String(v ?? '').trim().slice(0, max);
    const parseNum = (v: unknown) => {
      let s = String(v ?? '').trim();
      khDigits.forEach((kd, i) => {
        s = s.split(kd).join(String(i));
      });
      const n = Number(s.replace(/,/g, '').replace(/[^\d.-]/g, ''));
      return Number.isFinite(n) ? n : 0;
    };
    const normCond = (raw: string): import('./src/types').StatePropertyItem['condition'] => {
      if (raw.includes('ខូច')) return 'ខូច';
      if (raw.includes('មធ្យម') || raw.includes('អន់')) return 'មធ្យម';
      if (raw.includes('ជម្រះ')) return 'ជម្រះបញ្ជី';
      return 'ល្អ';
    };
    const trimEmptyRows = (rows: Array<Record<string, string>>, keys: string[]) =>
      rows.filter((r) => keys.some((k) => String(r[k] || '').trim().length > 0));

    const nowDt = getNowDateTime();
    const year = new Date().getFullYear();
    const currentItems = db.stateProperties || [];
    const qty = Math.max(1, Math.min(500, Math.floor(parseNum(body.quantity ?? data.quantity ?? data.c8) || 1)));
    const defaultTag = `SRN-S${sheetId}-${year}-${String(currentItems.length + 1).padStart(4, '0')}`;
    const rawIncomingTag = cleanStr(body.assetTag || data.c13, 80).replace(/-\d{2,3}\s*~\s*\d{2,3}$/, '').trim();
    const assetTag = rawIncomingTag || defaultTag;
    const org = db.settings?.orgInfo || { province: '', district: '', orgName: '' };
    const prov = (org.province || '').replace(/^ខេត្ត\s*/, '').trim();
    const dist = (org.district || '').replace(/^ស្រុក\s*/, '').trim();
    const school = (org.orgName || '').trim();

    const normalizeLandExtra = (raw: Record<string, unknown>) => {
      const out: Record<string, string | boolean> = {};
      Object.entries(raw)
        .slice(0, 80)
        .forEach(([k, v]) => {
          if (k.startsWith('s4_')) {
            out[k] = typeof v === 'boolean' ? v : cleanStr(v, 1000);
          }
        });
      const str = (key: string) => cleanStr(out[key], 500);
      const cadastral = str('s4_cadastral_no') || str('s4_title_no');
      if (cadastral) {
        out.s4_cadastral_no = cadastral;
        out.s4_title_no = cadastral;
      }
      const startDate = str('s4_start_date') || str('s4_acq_date');
      if (startDate) {
        out.s4_start_date = startDate;
        out.s4_acq_date = startDate;
      }
      const addr =
        str('s4_loc_addr') ||
        [str('s4_loc_village'), str('s4_loc_commune')].filter(Boolean).join(', ');
      if (addr) out.s4_loc_addr = addr;
      const bE = str('s4_border_east') || str('s4_border_e');
      const bW = str('s4_border_west') || str('s4_border_w');
      const bN = str('s4_border_north') || str('s4_border_n');
      const bS = str('s4_border_south') || str('s4_border_s');
      if (bE) { out.s4_border_east = bE; out.s4_border_e = bE; }
      if (bW) { out.s4_border_west = bW; out.s4_border_w = bW; }
      if (bN) { out.s4_border_north = bN; out.s4_border_n = bN; }
      if (bS) { out.s4_border_south = bS; out.s4_border_s = bS; }
      return out;
    };

    const normalizeBuildingSheet = (raw: Record<string, unknown>) => {
      const out: Record<string, string | boolean> = {};
      Object.entries(raw)
        .slice(0, 80)
        .forEach(([k, v]) => {
          if (k.startsWith('s5_')) {
            out[k] = typeof v === 'boolean' ? v : cleanStr(v, 1000);
          }
        });
      const str = (key: string) => cleanStr(out[key], 500);
      const locAddr = str('s5_loc_addr') || str('s5_address');
      if (locAddr) {
        out.s5_loc_addr = locAddr;
        out.s5_address = locAddr;
      }
      const totalVal = str('s5_total_value') || str('s5_cost');
      if (totalVal) {
        out.s5_total_value = totalVal;
        out.s5_cost = totalVal;
      }
      const useDate = str('s5_use_date') || str('s5_year_built');
      if (useDate) {
        out.s5_use_date = useDate;
        out.s5_year_built = useDate;
      }
      if (out.s5_mat_stone === undefined && out.s5_struct_concrete !== undefined) out.s5_mat_stone = Boolean(out.s5_struct_concrete);
      if (out.s5_mat_wood === undefined && out.s5_struct_wood !== undefined) out.s5_mat_wood = Boolean(out.s5_struct_wood);
      if (out.s5_mat_mix === undefined && out.s5_struct_steel !== undefined) out.s5_mat_mix = Boolean(out.s5_struct_steel);
      return out;
    };

    const editId = cleanStr(body.editId, 80);
    const propId = editId || `PROP-S${sheetId}-${Date.now()}`;
    const upsertS3Row = (
      matchKey: string,
      patch: Record<string, string>
    ) => {
      const existingRows = trimEmptyRows(book.tables?.s3 || [], ['c2', 'c3', 'c4', 'c5', 'c8', 'c10', 'c11', 'c12']);
      const idx = existingRows.findIndex((r) => r._syncKey === matchKey);
      if (idx >= 0) {
        existingRows[idx] = { ...existingRows[idx], ...patch, _syncKey: matchKey };
      } else {
        existingRows.push({
          c1: toKh(existingRows.length + 1),
          c2: '',
          c3: '',
          c4: '',
          c5: '',
          c6: '',
          c7: '',
          c8: '',
          c9: '',
          c10: '',
          c11: '',
          c12: '',
          c13: '',
          ...patch,
          _syncKey: matchKey,
        });
      }
      book.tables.s3 = existingRows.map((r, i) => ({ ...r, c1: toKh(i + 1) })).slice(0, 500);
    };

    let newItem: import('./src/types').StatePropertyItem;

    if (sheetId === '5') {
      const extra = normalizeLandExtra(data);
      const landNo = cleanStr(extra.s4_land_no1, 60) || '១';
      const area = cleanStr(extra.s4_area, 80);
      const cadastral = cleanStr(extra.s4_cadastral_no || extra.s4_title_no, 120);
      const location = [
        cleanStr(extra.s4_loc_addr, 140),
        cleanStr(extra.s4_loc_village, 80),
        cleanStr(extra.s4_loc_commune, 80),
        cleanStr(extra.s4_loc_dist, 80),
        cleanStr(extra.s4_loc_prov, 80),
      ]
        .filter(Boolean)
        .join(', ');
      const desc =
        cleanStr(body.description, 240) ||
        `ដីលេខ ${landNo}${area ? ` (${area} ម²)` : ''}${cadastral ? ` · ប្លង់:${cadastral}` : ''}${location ? ` — ${location}` : ''}`;

      if (syncToBook) {
        book.fields = {
          ...(book.fields || {}),
          s4_province: cleanStr(extra.s4_province || prov, 150),
          s4_type: cleanStr(extra.s4_type || 'រប', 40),
          s4_district: cleanStr(extra.s4_district || dist, 150),
          s4_school: cleanStr(extra.s4_school || school, 200),
          ...extra,
        };
        const locMultiline = [
          cleanStr(extra.s4_loc_addr || extra.s4_loc_village, 120),
          cleanStr(extra.s4_loc_commune, 80),
          cleanStr(extra.s4_loc_dist, 80),
          cleanStr(extra.s4_loc_prov, 80),
        ]
          .filter(Boolean)
          .join('\n');
        upsertS3Row(`land:${landNo}`, {
          c2: cleanStr(extra.s4_school || school || 'ដីសាលារៀន', 180),
          c3: area,
          c4: cadastral,
          c5: cleanStr(extra.s4_value || '0', 60),
          c6: cleanStr(extra.s4_origin, 120),
          c7: cleanStr(extra.s4_vacant, 80),
          c8: locMultiline || location,
          c9: cleanStr(extra.s4_bldg_count, 40),
        });
      }

      newItem = {
        id: propId,
        assetTag,
        sheetType: '5',
        sheetExtra: extra,
        category: 'សន្លឹកទី ៥៖ ដីធ្លី',
        description: desc,
        useDate: cleanStr(extra.s4_start_date || extra.s4_acq_date || getTodayYMD(), 40),
        manufacturer: cadastral || 'ប្លង់ដីរដ្ឋ',
        modelName: area ? `${area} ម²` : '',
        serialNumber: cadastral || `ដី-${landNo}`,
        quantity: qty,
        valueRiels: Math.max(0, parseNum(extra.s4_value)),
        condition: 'ល្អ',
        source: cleanStr(extra.s4_origin || 'ទ្រព្យសម្បត្តិរដ្ឋ', 140),
        assignedUser: cleanStr(body.assignedUser || school, 140),
        roomLocation: location || undefined,
        createdAt: nowDt,
        updatedAt: nowDt,
      };
    } else if (sheetId === '6') {
      const bldgList = [...(book.buildingSheets || [])];
      const isBlankBuildingSheet = (b: Record<string, string | boolean> | undefined) => {
        if (!b) return true;
        const filledKeys = [
          's5_loc_addr',
          's5_address',
          's5_total_value',
          's5_cost',
          's5_area',
          's5_rooms',
          's5_use_date',
          's5_year_built',
          's5_length',
          's5_width',
          's5_floors',
        ];
        return filledKeys.every((k) => !String(b[k] || '').trim());
      };

      const existingBldgIdx = editId
        ? bldgList.findIndex((b) => String(b._propId || '') === editId)
        : -1;
      const shouldReplaceFirstBlank =
        existingBldgIdx === -1 && bldgList.length === 1 && isBlankBuildingSheet(bldgList[0]);
      const nextNum = shouldReplaceFirstBlank ? 1 : bldgList.length + 1;
      const normBldg = normalizeBuildingSheet(data);
      const bldgNo = cleanStr(normBldg.s5_bldg_no1, 40) || toKh(nextNum);
      const area = cleanStr(normBldg.s5_area, 60);
      const bldgName = cleanStr(normBldg.s5_loc_addr || normBldg.s5_address, 180);
      const valStr = cleanStr(normBldg.s5_total_value || normBldg.s5_cost || '0', 60);
      const useDateStr = cleanStr(normBldg.s5_use_date || normBldg.s5_year_built || String(year), 40);
      const desc =
        cleanStr(body.description, 240) ||
        `អគារលេខ ${bldgNo}${bldgName ? ` — ${bldgName}` : ''}${area ? ` (${area} ម²)` : ''}`;

      const sheetObj: Record<string, string | boolean> = {
        ...normBldg,
        _propId: propId,
        s5_province: cleanStr(normBldg.s5_province || prov, 150),
        s5_type: cleanStr(normBldg.s5_type || 'រប', 40),
        s5_district: cleanStr(normBldg.s5_district || dist, 150),
        s5_school: cleanStr(normBldg.s5_school || school, 200),
        s5_bldg_no1: bldgNo,
      };

      if (syncToBook) {
        if (existingBldgIdx >= 0) {
          bldgList[existingBldgIdx] = { ...bldgList[existingBldgIdx], ...sheetObj };
        } else if (shouldReplaceFirstBlank) {
          bldgList[0] = { ...bldgList[0], ...sheetObj };
        } else {
          bldgList.push(sheetObj);
        }
        const totalKh = toKh(bldgList.length);
        bldgList.forEach((b, i) => {
          if (!String(b.s5_bldg_no1 || '').trim()) b.s5_bldg_no1 = toKh(i + 1);
          b.s5_bldg_no2 = totalKh;
        });
        book.buildingSheets = bldgList.slice(0, 100);

        upsertS3Row(`bldg:${propId}`, {
          c8: bldgName || school,
          c9: toKh(qty),
          c10: bldgNo,
          c11: cleanStr(normBldg.s5_floor_desc || normBldg.s5_rooms ? `${bldgName || 'អគារសិក្សា'} (${normBldg.s5_floor_desc || `${normBldg.s5_rooms} បន្ទប់`})` : bldgName || 'អគារសិក្សា', 160),
          c12: valStr,
        });
      }

      const condRaw = sheetObj.s5_cond_wall_poor || sheetObj.s5_cond_roof_poor
        ? 'ខូច'
        : sheetObj.s5_cond_wall_med || sheetObj.s5_cond_roof_med
        ? 'មធ្យម'
        : 'ល្អ';

      newItem = {
        id: propId,
        assetTag,
        sheetType: '6',
        sheetExtra: sheetObj,
        category: 'សន្លឹកទី ៦៖ អគារ',
        description: desc,
        useDate: useDateStr,
        manufacturer: cleanStr(normBldg.s5_floors ? `${normBldg.s5_floors} ជាន់` : '', 80),
        modelName: cleanStr(normBldg.s5_floor_desc || (normBldg.s5_rooms ? `${normBldg.s5_rooms} បន្ទប់` : '') || (area ? `${area} ម²` : ''), 100),
        serialNumber: `ដី:${cleanStr(normBldg.s5_land_no || '១', 20)} / អគារ:${bldgNo}`,
        quantity: qty,
        valueRiels: Math.max(0, parseNum(valStr)),
        condition: condRaw,
        source: cleanStr(normBldg.s5_budget_source || 'ថវិការដ្ឋ', 140),
        assignedUser: cleanStr(body.assignedUser || school, 140),
        roomLocation: bldgName || undefined,
        createdAt: nowDt,
        updatedAt: nowDt,
      };
    } else if (sheetId === '7') {
      const desc = cleanStr(data.c2, 240);
      if (!desc) {
        res.status(400).json({ success: false, message: 'សូមបញ្ចូលបរិយាយ (៤)!' });
        return;
      }
      const maker = cleanStr(data.c3, 140);
      const useDate = cleanStr(data.c4 || getTodayYMD(), 40);
      const priceStr = cleanStr(data.c5 || '0', 50);
      const condStr = cleanStr(data.c6 || 'ល្អ', 40);
      const loc = cleanStr(data.c7, 180);
      const landNo = cleanStr(data.c8, 40);
      const bldgNo = cleanStr(data.c9, 40);

      if (syncToBook) {
        const rows = trimEmptyRows(book.tables?.s6 || [], ['c2', 'c3', 'c5']);
        const rowPayload = {
          _propId: propId,
          c1: '',
          c2: qty > 1 ? `${desc} (ចំនួន ${toKh(qty)})` : desc,
          c3: maker,
          c4: useDate,
          c5: priceStr,
          c6: condStr,
          c7: loc,
          c8: landNo,
          c9: bldgNo,
        };
        const matchIdx = editId ? rows.findIndex((r) => r._propId === editId) : -1;
        if (matchIdx >= 0) {
          rows[matchIdx] = { ...rows[matchIdx], ...rowPayload };
        } else {
          rows.push(rowPayload);
        }
        book.tables.s6 = rows.map((r, i) => ({ ...r, c1: toKh(i + 1) })).slice(0, 2000);
      }

      newItem = {
        id: propId,
        assetTag,
        sheetType: '7',
        sheetExtra: { c2: desc, c3: maker, c4: useDate, c5: priceStr, c6: condStr, c7: loc, c8: landNo, c9: bldgNo },
        category: 'សន្លឹកទី ៧៖ បរិក្ខារបច្ចេកទេស/ឧស្សាហកម្ម',
        description: desc,
        useDate,
        manufacturer: maker,
        modelName: bldgNo ? `អគារ ${bldgNo}` : '',
        serialNumber: landNo ? `ដី ${landNo}` : '',
        quantity: qty,
        valueRiels: Math.max(0, parseNum(priceStr)),
        condition: normCond(condStr),
        source: cleanStr(body.source || 'ថវិការដ្ឋ', 140),
        assignedUser: cleanStr(body.assignedUser || '', 140),
        roomLocation: [loc, landNo ? `ដី:${landNo}` : '', bldgNo ? `អគារ:${bldgNo}` : ''].filter(Boolean).join(' · ') || undefined,
        createdAt: nowDt,
        updatedAt: nowDt,
      };
    } else if (sheetId === '8') {
      const desc = cleanStr(data.c3, 240);
      if (!desc) {
        res.status(400).json({ success: false, message: 'សូមបញ្ចូលបរិយាយ (៥)!' });
        return;
      }
      const typeCode = cleanStr(data.c2 || 'រដជ', 40);
      const useDate = cleanStr(data.c4 || getTodayYMD(), 40);
      const idMaker = cleanStr(data.id_maker, 140);
      const idModel = cleanStr(data.id_model, 140);
      const chYear = cleanStr(data.ch_year, 50);
      const chHp = cleanStr(data.ch_hp, 50);
      const chChassis = cleanStr(data.ch_chassis, 120);
      const chEngine = cleanStr(data.ch_engine, 120);
      const chPlate = cleanStr(data.ch_plate, 80);
      const chOther = cleanStr(data.ch_other, 200);
      const priceStr = cleanStr(data.c7 || '0', 50);
      const condStr = cleanStr(data.c8 || 'ល្អ', 40);
      const srcStr = cleanStr(data.c9 || 'ថវិការដ្ឋ', 120);
      const userStr = cleanStr(data.c10, 140);

      if (syncToBook) {
        const rows = trimEmptyRows(book.tables?.s7 || [], ['c2', 'c3', 'id_maker', 'ch_plate']);
        const rowPayload = {
          _propId: propId,
          c1: '',
          c2: typeCode,
          c3: desc,
          c4: useDate,
          id_maker: idMaker,
          id_model: idModel,
          ch_year: chYear,
          ch_hp: chHp,
          ch_chassis: chChassis,
          ch_engine: chEngine,
          ch_plate: chPlate,
          ch_other: chOther,
          c7: priceStr,
          c8: condStr,
          c9: srcStr,
          c10: userStr,
        };
        const matchIdx = editId ? rows.findIndex((r) => r._propId === editId) : -1;
        if (matchIdx >= 0) {
          rows[matchIdx] = { ...rows[matchIdx], ...rowPayload };
        } else {
          rows.push(rowPayload);
        }
        book.tables.s7 = rows.map((r, i) => ({ ...r, c1: toKh(i + 1) })).slice(0, 2000);
      }

      newItem = {
        id: propId,
        assetTag,
        sheetType: '8',
        sheetExtra: {
          c2: typeCode,
          c3: desc,
          c4: useDate,
          id_maker: idMaker,
          id_model: idModel,
          ch_year: chYear,
          ch_hp: chHp,
          ch_chassis: chChassis,
          ch_engine: chEngine,
          ch_plate: chPlate,
          ch_other: chOther,
          c7: priceStr,
          c8: condStr,
          c9: srcStr,
          c10: userStr,
        },
        category: `សន្លឹកទី ៨៖ យានយន្ត/គ្រឿងចក្រ (${typeCode})`,
        description: desc,
        useDate,
        manufacturer: idMaker,
        modelName: idModel,
        serialNumber: [chPlate ? `ផ្លាក:${chPlate}` : '', chChassis ? `តួ:${chChassis}` : '', chEngine ? `ម៉ាស៊ីន:${chEngine}` : '']
          .filter(Boolean)
          .join(' / '),
        quantity: qty,
        valueRiels: Math.max(0, parseNum(priceStr)),
        condition: normCond(condStr),
        source: srcStr,
        assignedUser: userStr,
        roomLocation: chHp ? `កម្លាំង ${chHp} សេះ` : undefined,
        createdAt: nowDt,
        updatedAt: nowDt,
      };
    } else {
      // Sheet 9: 9-តារាងសម្ភារៈ និងសង្ហារិម (tables.s8)
      const desc = cleanStr(data.c3, 240);
      if (!desc) {
        res.status(400).json({ success: false, message: 'សូមបញ្ចូលបរិយាយ (៥)!' });
        return;
      }
      const cat = cleanStr(data.c2 || 'សភការិ', 120);
      const useDate = cleanStr(data.c4 || getTodayYMD(), 40);
      const maker = cleanStr(data.c5, 140);
      const model = cleanStr(data.c6, 140);
      const serial = cleanStr(data.c7, 120);
      const priceStr = cleanStr(data.c9 || '0', 50);
      const condStr = cleanStr(data.c10 || 'ល្អ', 40);
      const srcStr = cleanStr(data.c11 || 'ថវិការដ្ឋ', 140);
      const userStr = cleanStr(data.c12, 140);
      const roomLoc = cleanStr(body.roomLocation, 120);
      const padLen = qty >= 100 ? 3 : 2;
      const tagRange = qty > 1 ? `${assetTag}-01 ~ ${String(qty).padStart(padLen, '0')}` : assetTag;

      if (syncToBook) {
        const rows = trimEmptyRows(book.tables?.s8 || [], ['c2', 'c3', 'c5', 'c13']);
        const rowPayload = {
          _propId: propId,
          c1: '',
          c2: cat,
          c3: desc,
          c4: useDate,
          c5: maker,
          c6: model,
          c7: serial,
          c8: String(qty),
          c9: priceStr,
          c10: condStr,
          c11: srcStr,
          c12: userStr,
          c13: tagRange,
        };
        const matchIdx = editId
          ? rows.findIndex(
              (r) =>
                r._propId === editId ||
                (assetTag && String(r.c13 || '').replace(/-\d{2,3}\s*~\s*\d{2,3}$/, '').trim() === assetTag)
            )
          : -1;
        if (matchIdx >= 0) {
          rows[matchIdx] = { ...rows[matchIdx], ...rowPayload };
        } else {
          rows.push(rowPayload);
        }
        book.tables.s8 = rows.map((r, i) => ({ ...r, c1: toKh(i + 1) })).slice(0, 2000);
      }

      newItem = {
        id: propId,
        assetTag,
        sheetType: '9',
        sheetExtra: {
          c2: cat,
          c3: desc,
          c4: useDate,
          c5: maker,
          c6: model,
          c7: serial,
          c8: String(qty),
          c9: priceStr,
          c10: condStr,
          c11: srcStr,
          c12: userStr,
          c13: assetTag,
        },
        category: cat,
        description: desc,
        useDate,
        manufacturer: maker,
        modelName: model,
        serialNumber: serial,
        quantity: qty,
        valueRiels: Math.max(0, parseNum(priceStr)),
        condition: normCond(condStr),
        source: srcStr,
        assignedUser: userStr,
        roomLocation: roomLoc || undefined,
        createdAt: nowDt,
        updatedAt: nowDt,
      };
    }

    const editIdx = currentItems.findIndex((x) => x.id === newItem.id);
    if (editIdx >= 0) {
      const next = [...currentItems];
      next[editIdx] = { ...newItem, createdAt: currentItems[editIdx].createdAt || nowDt };
      db.stateProperties = next;
    } else {
      db.stateProperties = [newItem, ...currentItems].slice(0, 5000);
    }

    if (syncToBook) {
      book.updatedAt = nowDt;
      book.updatedBy = actorName;
    }

    saveDb(db);
    res.json({
      success: true,
      item: newItem,
      items: db.stateProperties,
      bookSynced: syncToBook,
      message: syncToBook
        ? `បានបំពេញចូលតារាងទី ${toKh(sheetId)} ក្នុងសៀវភៅ MoEYS ស្វ័យប្រវត្តិ និងបង្កើត QR ចំនួន ${toKh(qty)} សន្លឹកជោគជ័យ!`
        : `បានរក្សាទុកក្នុងតារាងទី ${toKh(sheetId)} និងបង្កើត QR Code ចំនួន ${toKh(qty)} សន្លឹកជោគជ័យ!`,
    });
  });

  app.get('/api/state-properties/public/init', (req, res) => {
    const db = loadDb();
    const book = ensurePropertyBook(db);
    const token = String(req.query.token || '').trim();
    const preview = req.query.preview === 'true';
    if (!preview && (!token || token !== book.formQrToken)) {
      res.status(403).json({
        success: false,
        message: 'កូដ QR បំពេញទិន្នន័យទ្រព្យសម្បត្តិរដ្ឋមិនត្រឹមត្រូវ ឬផុតកំណត់ហើយ! សូមស្កែន QR ថ្មីពីគណៈគ្រប់គ្រង។',
      });
      return;
    }

    const landFields: Record<string, string | boolean> = {};
    Object.entries(book.fields || {}).forEach(([k, v]) => {
      if (k.startsWith('s4_')) landFields[k] = v;
    });
    if (!landFields.s4_cadastral_no && landFields.s4_title_no) landFields.s4_cadastral_no = landFields.s4_title_no;
    if (!landFields.s4_start_date && landFields.s4_acq_date) landFields.s4_start_date = landFields.s4_acq_date;
    if (!landFields.s4_border_east && landFields.s4_border_e) landFields.s4_border_east = landFields.s4_border_e;
    if (!landFields.s4_border_west && landFields.s4_border_w) landFields.s4_border_west = landFields.s4_border_w;
    if (!landFields.s4_border_north && landFields.s4_border_n) landFields.s4_border_north = landFields.s4_border_n;
    if (!landFields.s4_border_south && landFields.s4_border_s) landFields.s4_border_south = landFields.s4_border_s;

    const buildings = (book.buildingSheets || []).map((b, idx) => ({
      index: idx,
      landNo: String(b.s5_land_no || ''),
      bldgNo1: String(b.s5_bldg_no1 || ''),
      bldgNo2: String(b.s5_bldg_no2 || ''),
      address: String(b.s5_loc_addr || b.s5_address || ''),
      area: String(b.s5_area || ''),
      fields: b,
    }));

    const nonEmptyCount = (rows: Array<Record<string, string>>, key: string) =>
      (rows || []).filter((r) => String(r[key] || '').trim().length > 0).length;

    res.json({
      success: true,
      orgInfo: db.settings?.orgInfo || {},
      landFields,
      buildings,
      counts: {
        buildings: buildings.length,
        s6: nonEmptyCount(book.tables?.s6 || [], 'c2'),
        s7: nonEmptyCount(book.tables?.s7 || [], 'c3'),
        s8: nonEmptyCount(book.tables?.s8 || [], 'c3'),
      },
    });
  });

  app.post('/api/state-properties/public/submit', (req, res) => {
    const db = loadDb();
    const book = ensurePropertyBook(db);
    const body = req.body || {};
    const token = String(body.token || '').trim();
    const preview = body.preview === true;

    if (!preview && (!token || token !== book.formQrToken)) {
      res.status(403).json({
        success: false,
        message: 'កូដ QR មិនត្រឹមត្រូវ ឬផុតកំណត់ហើយ! សូមស្កែន QR ថ្មីម្ដងទៀត។',
      });
      return;
    }

    const formId = String(body.formId || '').trim();
    const submitterName = String(body.submitterName || '').trim().slice(0, 120) || 'ក្រុមការងារសារពើភណ្ឌ';
    const data = body.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : {};
    const khDigits = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
    const toKh = (n: number | string) => String(n).replace(/\d/g, (d) => khDigits[Number(d)] || d);
    const nowDt = getNowDateTime();
    const org = db.settings?.orgInfo || { province: '', district: '', orgName: '' };
    const prov = (org.province || '').replace(/^ខេត្ត\s*/, '').trim();
    const dist = (org.district || '').replace(/^ស្រុក\s*/, '').trim();
    const school = (org.orgName || '').trim();

    const cleanStr = (v: unknown, max = 1000) => String(v ?? '').trim().slice(0, max);
    const parseNum = (s: unknown) => {
      let out = String(s ?? '').trim();
      khDigits.forEach((kd, i) => {
        out = out.split(kd).join(String(i));
      });
      const v = Number(out.replace(/,/g, '').replace(/[^\d.-]/g, ''));
      return Number.isFinite(v) ? v : 0;
    };
    const normCond = (raw: string): import('./src/types').StatePropertyItem['condition'] => {
      if (raw.includes('ខូច')) return 'ខូច';
      if (raw.includes('មធ្យម') || raw.includes('អន់')) return 'មធ្យម';
      if (raw.includes('ជម្រះ')) return 'ជម្រះបញ្ជី';
      return 'ល្អ';
    };
    const trimTrailingOrEmptyPlaceholders = (rows: Array<Record<string, string>>, mainKeys: string[]) =>
      rows.filter((r) => mainKeys.some((k) => String(r[k] || '').trim().length > 0));
    const upsertProp = (item: import('./src/types').StatePropertyItem) => {
      const list = [...(db.stateProperties || [])];
      const idx = list.findIndex((p) => p.id === item.id);
      if (idx >= 0) list[idx] = { ...item, createdAt: list[idx].createdAt || nowDt };
      else list.unshift(item);
      db.stateProperties = list.slice(0, 5000);
    };

    let summaryLabel = '';
    const year = new Date().getFullYear();

    if (formId === '5') {
      const nextFields = { ...(book.fields || {}) };
      Object.entries(data)
        .slice(0, 80)
        .forEach(([k, v]) => {
          if (!k.startsWith('s4_')) return;
          if (typeof v === 'boolean') nextFields[k] = v;
          else nextFields[k] = cleanStr(v, 3000);
        });
      if (!nextFields.s4_province) nextFields.s4_province = prov;
      if (!nextFields.s4_district) nextFields.s4_district = dist;
      if (!nextFields.s4_school) nextFields.s4_school = school;
      if (!nextFields.s4_type) nextFields.s4_type = 'រប';
      if (nextFields.s4_cadastral_no) nextFields.s4_title_no = nextFields.s4_cadastral_no;
      if (nextFields.s4_start_date) nextFields.s4_acq_date = nextFields.s4_start_date;
      if (nextFields.s4_border_east) nextFields.s4_border_e = nextFields.s4_border_east;
      if (nextFields.s4_border_west) nextFields.s4_border_w = nextFields.s4_border_west;
      if (nextFields.s4_border_north) nextFields.s4_border_n = nextFields.s4_border_north;
      if (nextFields.s4_border_south) nextFields.s4_border_s = nextFields.s4_border_south;
      book.fields = nextFields;

      const landExtra: Record<string, string | boolean> = {};
      Object.entries(nextFields).forEach(([k, v]) => {
        if (k.startsWith('s4_')) landExtra[k] = v;
      });
      const landNo = cleanStr(nextFields.s4_land_no1, 60) || '១';
      const cadastral = cleanStr(nextFields.s4_cadastral_no || nextFields.s4_title_no, 120);
      const area = cleanStr(nextFields.s4_area, 80);
      const loc = [cleanStr(nextFields.s4_loc_addr, 140), cleanStr(nextFields.s4_loc_dist, 80), cleanStr(nextFields.s4_loc_prov, 80)]
        .filter(Boolean)
        .join(', ');
      const existingLand = (db.stateProperties || []).find((p) => p.sheetType === '5');
      const propId = existingLand?.id || `PROP-S5-QR-${Date.now()}`;
      upsertProp({
        id: propId,
        assetTag: existingLand?.assetTag || `SRN-S5-${year}-0001`,
        sheetType: '5',
        sheetExtra: landExtra,
        category: 'សន្លឹកទី ៥៖ ដីធ្លី',
        description: `ដីលេខ ${landNo}${area ? ` (${area} ម²)` : ''}${cadastral ? ` · ប្លង់:${cadastral}` : ''}${loc ? ` — ${loc}` : ''}`,
        useDate: cleanStr(nextFields.s4_start_date || getTodayYMD(), 40),
        manufacturer: cadastral || 'ប្លង់ដីរដ្ឋ',
        modelName: area ? `${area} ម²` : '',
        serialNumber: cadastral || `ដី-${landNo}`,
        quantity: 1,
        valueRiels: Math.max(0, parseNum(nextFields.s4_value)),
        condition: 'ល្អ',
        source: cleanStr(nextFields.s4_origin || 'ទ្រព្យសម្បត្តិរដ្ឋ', 140),
        assignedUser: cleanStr(submitterName || school, 140),
        roomLocation: loc || undefined,
        createdAt: existingLand?.createdAt || nowDt,
        updatedAt: nowDt,
      });
      summaryLabel = 'សលាកប័ត្រលម្អិតអំពីដី (តារាងទី ៥)';
    } else if (formId === '6') {
      const buildings = [...(book.buildingSheets || [])];
      const targetIdx =
        typeof body.targetBuildingIndex === 'number' &&
        body.targetBuildingIndex >= 0 &&
        body.targetBuildingIndex < buildings.length
          ? body.targetBuildingIndex
          : -1;

      const existingTarget = targetIdx >= 0 ? buildings[targetIdx] : undefined;
      const propId = String(existingTarget?._propId || '') || `PROP-S6-QR-${Date.now()}`;
      const sheetObj: Record<string, string | boolean> = {
        ...(existingTarget || {}),
        _propId: propId,
        s5_province: cleanStr(data.s5_province || prov, 150),
        s5_type: cleanStr(data.s5_type || 'រប', 40),
        s5_district: cleanStr(data.s5_district || dist, 150),
        s5_school: cleanStr(data.s5_school || school, 200),
      };
      Object.entries(data)
        .slice(0, 80)
        .forEach(([k, v]) => {
          if (!k.startsWith('s5_')) return;
          if (typeof v === 'boolean') sheetObj[k] = v;
          else sheetObj[k] = cleanStr(v, 1000);
        });
      if (sheetObj.s5_loc_addr) sheetObj.s5_address = sheetObj.s5_loc_addr;
      if (sheetObj.s5_total_value) sheetObj.s5_cost = sheetObj.s5_total_value;
      if (sheetObj.s5_use_date) sheetObj.s5_year_built = sheetObj.s5_use_date;

      if (targetIdx >= 0) {
        buildings[targetIdx] = sheetObj;
        summaryLabel = `កែប្រែសលាកប័ត្រអគារទី ${toKh(targetIdx + 1)} (តារាងទី ៦)`;
      } else {
        const nextNum = buildings.length + 1;
        if (!sheetObj.s5_bldg_no1) sheetObj.s5_bldg_no1 = toKh(nextNum);
        buildings.push(sheetObj);
        const totalKh = toKh(buildings.length);
        buildings.forEach((b) => {
          b.s5_bldg_no2 = totalKh;
        });
        summaryLabel = `បន្ថែមសលាកប័ត្រអគារទី ${toKh(nextNum)} (តារាងទី ៦)`;
      }
      book.buildingSheets = buildings.slice(0, 100);

      const bldgNo = cleanStr(sheetObj.s5_bldg_no1, 40) || toKh(targetIdx >= 0 ? targetIdx + 1 : buildings.length);
      const addr = cleanStr(sheetObj.s5_loc_addr || sheetObj.s5_address, 180);
      const area = cleanStr(sheetObj.s5_area, 60);
      const valStr = cleanStr(sheetObj.s5_total_value || sheetObj.s5_cost || '0', 60);
      const condRaw = sheetObj.s5_cond_wall_poor || sheetObj.s5_cond_roof_poor
        ? 'ខូច'
        : sheetObj.s5_cond_wall_med || sheetObj.s5_cond_roof_med
        ? 'មធ្យម'
        : 'ល្អ';
      const existingBldgProp = (db.stateProperties || []).find((p) => p.id === propId);
      upsertProp({
        id: propId,
        assetTag: existingBldgProp?.assetTag || `SRN-S6-${year}-${String((db.stateProperties || []).length + 1).padStart(4, '0')}`,
        sheetType: '6',
        sheetExtra: sheetObj,
        category: 'សន្លឹកទី ៦៖ អគារ',
        description: `អគារលេខ ${bldgNo}${addr ? ` — ${addr}` : ''}${area ? ` (${area} ម²)` : ''}`,
        useDate: cleanStr(sheetObj.s5_use_date || String(year), 40),
        manufacturer: cleanStr(sheetObj.s5_floors ? `${sheetObj.s5_floors} ជាន់` : '', 80),
        modelName: cleanStr(sheetObj.s5_floor_desc || (area ? `${area} ម²` : ''), 100),
        serialNumber: `ដី:${cleanStr(sheetObj.s5_land_no || '១', 20)} / អគារ:${bldgNo}`,
        quantity: 1,
        valueRiels: Math.max(0, parseNum(valStr)),
        condition: condRaw,
        source: 'ថវិការដ្ឋ',
        assignedUser: cleanStr(submitterName || school, 140),
        roomLocation: addr || undefined,
        createdAt: existingBldgProp?.createdAt || nowDt,
        updatedAt: nowDt,
      });
    } else if (formId === '7') {
      const desc = cleanStr(data.c2, 300);
      if (!desc) {
        res.status(400).json({ success: false, message: 'សូមបញ្ចូលបរិយាយបរិក្ខារ (៤)!' });
        return;
      }
      const propId = `PROP-S7-QR-${Date.now()}`;
      const maker = cleanStr(data.c3, 180);
      const useDate = cleanStr(data.c4 || getTodayYMD(), 60);
      const priceStr = cleanStr(data.c5 || '0', 60);
      const condStr = cleanStr(data.c6 || 'ល្អ', 40);
      const loc = cleanStr(data.c7, 200);
      const landNo = cleanStr(data.c8, 60);
      const bldgNo = cleanStr(data.c9, 60);

      const existing = trimTrailingOrEmptyPlaceholders(book.tables?.s6 || [], ['c2', 'c3', 'c5']);
      const nextIdx = existing.length + 1;
      existing.push({
        _propId: propId,
        c1: toKh(nextIdx),
        c2: desc,
        c3: maker,
        c4: useDate,
        c5: priceStr,
        c6: condStr,
        c7: loc,
        c8: landNo,
        c9: bldgNo,
      });
      book.tables.s6 = existing.slice(0, 2000);
      upsertProp({
        id: propId,
        assetTag: `SRN-S7-${year}-${String((db.stateProperties || []).length + 1).padStart(4, '0')}`,
        sheetType: '7',
        sheetExtra: { c2: desc, c3: maker, c4: useDate, c5: priceStr, c6: condStr, c7: loc, c8: landNo, c9: bldgNo },
        category: 'សន្លឹកទី ៧៖ បរិក្ខារបច្ចេកទេស/ឧស្សាហកម្ម',
        description: desc,
        useDate,
        manufacturer: maker,
        modelName: bldgNo ? `អគារ ${bldgNo}` : '',
        serialNumber: landNo ? `ដី ${landNo}` : '',
        quantity: 1,
        valueRiels: Math.max(0, parseNum(priceStr)),
        condition: normCond(condStr),
        source: 'ថវិការដ្ឋ',
        assignedUser: submitterName,
        roomLocation: [loc, landNo ? `ដី:${landNo}` : '', bldgNo ? `អគារ:${bldgNo}` : ''].filter(Boolean).join(' · ') || undefined,
        createdAt: nowDt,
        updatedAt: nowDt,
      });
      summaryLabel = `បរិក្ខារបច្ចេកទេស «${desc}» (តារាងទី ៧)`;
    } else if (formId === '8') {
      const desc = cleanStr(data.c3, 300);
      if (!desc) {
        res.status(400).json({ success: false, message: 'សូមបញ្ចូលបរិយាយយានយន្ត/គ្រឿងចក្រ (៥)!' });
        return;
      }
      const propId = `PROP-S8-QR-${Date.now()}`;
      const typeCode = cleanStr(data.c2 || 'រដជ', 40);
      const useDate = cleanStr(data.c4 || getTodayYMD(), 60);
      const idMaker = cleanStr(data.id_maker, 160);
      const idModel = cleanStr(data.id_model, 160);
      const chYear = cleanStr(data.ch_year, 60);
      const chHp = cleanStr(data.ch_hp, 60);
      const chChassis = cleanStr(data.ch_chassis, 120);
      const chEngine = cleanStr(data.ch_engine, 120);
      const chPlate = cleanStr(data.ch_plate, 80);
      const chOther = cleanStr(data.ch_other, 240);
      const priceStr = cleanStr(data.c7 || '0', 60);
      const condStr = cleanStr(data.c8 || 'ល្អ', 40);
      const srcStr = cleanStr(data.c9 || 'ថវិការដ្ឋ', 120);
      const userStr = cleanStr(data.c10 || submitterName, 140);

      const existing = trimTrailingOrEmptyPlaceholders(book.tables?.s7 || [], ['c2', 'c3', 'id_maker', 'ch_plate']);
      const nextIdx = existing.length + 1;
      existing.push({
        _propId: propId,
        c1: toKh(nextIdx),
        c2: typeCode,
        c3: desc,
        c4: useDate,
        id_maker: idMaker,
        id_model: idModel,
        ch_year: chYear,
        ch_hp: chHp,
        ch_chassis: chChassis,
        ch_engine: chEngine,
        ch_plate: chPlate,
        ch_other: chOther,
        c7: priceStr,
        c8: condStr,
        c9: srcStr,
        c10: userStr,
      });
      book.tables.s7 = existing.slice(0, 2000);
      upsertProp({
        id: propId,
        assetTag: `SRN-S8-${year}-${String((db.stateProperties || []).length + 1).padStart(4, '0')}`,
        sheetType: '8',
        sheetExtra: {
          c2: typeCode, c3: desc, c4: useDate, id_maker: idMaker, id_model: idModel,
          ch_year: chYear, ch_hp: chHp, ch_chassis: chChassis, ch_engine: chEngine,
          ch_plate: chPlate, ch_other: chOther, c7: priceStr, c8: condStr, c9: srcStr, c10: userStr,
        },
        category: `សន្លឹកទី ៨៖ យានយន្ត/គ្រឿងចក្រ (${typeCode})`,
        description: desc,
        useDate,
        manufacturer: idMaker,
        modelName: idModel,
        serialNumber: [chPlate ? `ផ្លាក:${chPlate}` : '', chChassis ? `តួ:${chChassis}` : '', chEngine ? `ម៉ាស៊ីន:${chEngine}` : ''].filter(Boolean).join(' / '),
        quantity: 1,
        valueRiels: Math.max(0, parseNum(priceStr)),
        condition: normCond(condStr),
        source: srcStr,
        assignedUser: userStr,
        roomLocation: chHp ? `កម្លាំង ${chHp} សេះ` : undefined,
        createdAt: nowDt,
        updatedAt: nowDt,
      });
      summaryLabel = `យានយន្ត/គ្រឿងចក្រ «${desc}» (តារាងទី ៨)`;
    } else if (formId === '9') {
      const desc = cleanStr(data.c3, 300);
      if (!desc) {
        res.status(400).json({ success: false, message: 'សូមបញ្ចូលបរិយាយសម្ភារៈ/សង្ហារិម (៥)!' });
        return;
      }
      const existing = trimTrailingOrEmptyPlaceholders(book.tables?.s8 || [], ['c2', 'c3', 'c5', 'c13']);
      const nextIdx = existing.length + 1;
      const rawTag = cleanStr(data.c13, 80).replace(/-\d{2,3}\s*~\s*\d{2,3}$/, '').trim();
      const autoTag = rawTag || `SRN-PROP-${year}-${String(nextIdx).padStart(4, '0')}`;
      const qtyNum = Math.max(1, Math.min(500, Math.floor(parseNum(data.c8 || '1') || 1)));
      const padLen = qtyNum >= 100 ? 3 : 2;
      const tagRange = qtyNum > 1 ? `${autoTag}-01 ~ ${String(qtyNum).padStart(padLen, '0')}` : autoTag;
      const propId = `PROP-QR-${Date.now()}`;
      const rowObj: Record<string, string> = {
        _propId: propId,
        c1: toKh(nextIdx),
        c2: cleanStr(data.c2 || 'សភការិ', 80),
        c3: desc,
        c4: cleanStr(data.c4 || getTodayYMD(), 60),
        c5: cleanStr(data.c5, 140),
        c6: cleanStr(data.c6, 140),
        c7: cleanStr(data.c7, 120),
        c8: String(qtyNum),
        c9: cleanStr(data.c9 || '0', 50),
        c10: cleanStr(data.c10 || 'ល្អ', 40),
        c11: cleanStr(data.c11 || 'ថវិការដ្ឋ', 120),
        c12: cleanStr(data.c12 || submitterName, 140),
        c13: tagRange,
      };
      existing.push(rowObj);
      book.tables.s8 = existing.slice(0, 2000);

      upsertProp({
        id: propId,
        assetTag: autoTag,
        sheetType: '9',
        sheetExtra: { ...rowObj, c13: autoTag },
        category: rowObj.c2,
        description: rowObj.c3,
        useDate: rowObj.c4,
        manufacturer: rowObj.c5,
        modelName: rowObj.c6,
        serialNumber: rowObj.c7,
        quantity: qtyNum,
        valueRiels: Math.max(0, parseNum(rowObj.c9)),
        condition: normCond(rowObj.c10),
        source: rowObj.c11,
        assignedUser: rowObj.c12,
        createdAt: nowDt,
        updatedAt: nowDt,
      });
      summaryLabel = `សម្ភារៈ/សង្ហារិម «${desc}» (${tagRange}) (តារាងទី ៩)`;
    } else {
      res.status(400).json({ success: false, message: 'លេខតារាងមិនត្រឹមត្រូវ (ត្រូវជា 5, 6, 7, 8 ឬ 9)!' });
      return;
    }

    book.updatedAt = nowDt;
    book.updatedBy = `${submitterName} (QR)`;

    // Notify Admin / Leadership in-app
    db.notifications = [
      {
        id: `NOTIF-PROP-${Date.now()}`,
        createdAt: nowDt,
        targetUser: 'LEADERSHIP',
        title: '🏛️ មានការបំពេញទ្រព្យសម្បត្តិរដ្ឋតាម QR',
        message: `${submitterName} បានបញ្ចូល ${summaryLabel}`,
        type: 'INFO' as const,
        senderName: submitterName,
        readBy: [] as string[],
      },
      ...(db.notifications || []),
    ].slice(0, 400);

    saveDb(db);
    res.json({
      success: true,
      message: `បានរក្សាទុក ${summaryLabel} ចូលក្នុងបញ្ជីសារពើភណ្ឌសាលាដោយជោគជ័យ!`,
      buildingCount: (book.buildingSheets || []).length,
    });
  });

  // API error handler so persistence or runtime failures always return structured JSON
  app.use('/api', (err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[API Error]', err);
    res.status(err?.status || 500).json({
      success: false,
      message: err?.message || 'មានបញ្ហាក្នុងការរក្សាទុក ឬទាញទិន្នន័យលើម៉ាស៊ីនមេ!',
    });
  });

  const onListening = () => {
    startCloudHydrationIfNeeded();
    void ensureCloudSqlHydrated(8000)
      .catch(() => {})
      .finally(() => {
        try {
          seedDispatchedPushIds(loadDb());
        } catch (err) {
          console.error('[startup] Initial loadDb warning:', err);
        }
        startStudentSheetBackgroundPoller();
      });
  };

  return { app, onListening, flushAllCloudSqlWrites };
}

export function createApp() {
  return createAppWithLifecycle().app;
}

let cachedVercelApp: ReturnType<typeof createApp> | undefined;

export default function handler(req: express.Request, res: express.Response) {
  try {
    if (!cachedVercelApp) {
      cachedVercelApp = createApp();
    }
    return cachedVercelApp(req, res);
  } catch (err: any) {
    console.error('[Vercel API Error]', err);
    return res.status(500).json({
      success: false,
      message: `Server error: ${err?.message || err}`,
    });
  }
}

async function startServer() {
  const { app, onListening, flushAllCloudSqlWrites } = createAppWithLifecycle();
  const httpServer = http.createServer(app);
  let viteInstance: { close: () => Promise<void>; middlewares: express.RequestHandler } | null = null;

  // ---------------- VITE / STATIC SERVING ----------------
  if (!isProduction) {
    const vitePkg = 'vite';
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const viteReadyPromise = import(vitePkg).then(async ({ createServer: createViteServer }) => {
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: !disableHmr,
          ws: disableHmr ? false : { server: httpServer },
        },
        appType: 'spa',
      });
      viteInstance = vite;
      return vite;
    });
    viteReadyPromise.catch((err) => {
      console.error('[vite] Initialization failed:', err);
    });
    app.use(async (req, res, next) => {
      try {
        const vite = await viteReadyPromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    const indexHtmlPath = path.join(distPath, 'index.html');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      if (fs.existsSync(indexHtmlPath)) {
        res.sendFile(indexHtmlPath);
      } else {
        res.status(503).send('Application build not found. Run npm run build first.');
      }
    });
  }

  httpServer.on('error', (err) => {
    console.error('[server] Failed to bind HTTP server:', err);
    process.exit(1);
  });

  const server = httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Sraenoy High School v6 Server running on http://0.0.0.0:${PORT} (${isProduction ? 'production' : 'development'})`
    );
    onListening();
  });

  // Flush all pending Cloud SQL writes and close keep-alive sockets/Vite before shutdown
  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[server] Received ${signal}, flushing Cloud SQL writes...`);
    const finishShutdown = () => {
      void Promise.allSettled([
        flushLocalDiskWrites(4000),
        flushAllCloudSqlWrites(4000),
      ]).finally(() => {
        process.exit(0);
      });
    };
    Promise.allSettled([
      viteInstance ? viteInstance.close() : Promise.resolve(),
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      }),
    ]).finally(finishShutdown);
    setTimeout(finishShutdown, 3000).unref();
  };
  process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.once('SIGINT', () => gracefulShutdown('SIGINT'));
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
