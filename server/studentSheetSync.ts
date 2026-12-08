import crypto from 'crypto';
import type { StudentLiveSheetConfig } from '../src/types.ts';
import {
  DEFAULT_ACADEMIC_YEAR,
  normalizeAcademicYear,
  type AcademicYear,
} from '../src/utils/academicYear.ts';
import {
  getExistingLocalYears,
  getNowDateTime,
  loadDbForYear,
  saveDbForYear,
} from './store.ts';
import {
  importStudentSheetRows,
  parseStudentTsvText,
  type ParsedStudentInput,
} from './studentImport.ts';
import {
  importInforSheetRows,
  parseInforSheetText,
  type ParsedInforStaffRow,
} from './inforImport.ts';

const MAX_REDIRECT_HOPS = 5;
const FETCH_TIMEOUT_MS = 15000;
const MAX_PAYLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

const syncInFlightByYear = new Map<AcademicYear, Promise<StudentLiveSheetSyncResult>>();
const staffSyncInFlightByYear = new Map<AcademicYear, Promise<StaffLiveSheetSyncResult>>();
let pollerIntervalHandle: ReturnType<typeof setInterval> | null = null;

export interface DiscoveredSheetTab {
  gid: string;
  name: string;
}

export interface StudentLiveSheetSyncResult {
  success: boolean;
  changed: boolean;
  status: 'idle' | 'synced' | 'unchanged' | 'error';
  message: string;
  resolvedCsvUrl?: string;
  discoveredTabs?: DiscoveredSheetTab[];
  importedCount?: number;
  createdCount?: number;
  updatedCount?: number;
  classCount?: number;
  totalStudents?: number;
  config: StudentLiveSheetConfig;
}

export interface StaffLiveSheetSyncResult {
  success: boolean;
  changed: boolean;
  status: 'idle' | 'synced' | 'unchanged' | 'error';
  message: string;
  resolvedCsvUrl?: string;
  discoveredTabs?: DiscoveredSheetTab[];
  importedCount?: number;
  createdCount?: number;
  updatedCount?: number;
  totalStaff?: number;
  config: StudentLiveSheetConfig;
}

export function validateStudentSheetUrl(rawUrl: string): {
  valid: boolean;
  url?: string;
  reason?: string;
} {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, reason: 'សូមបញ្ចូលតំណ Google Sheet ឬ Link CSV ជាមុនសិន!' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'ទម្រង់តំណ URL មិនត្រឹមត្រូវទេ (ត្រូវចាប់ផ្ដើមដោយ https://)!' };
  }
  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: 'តំណទាញទិន្នន័យត្រូវតែប្រើ https:// ប៉ុណ្ណោះ!' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'មិនអនុញ្ញាតឱ្យភ្ជាប់ username/password ក្នុងតំណ URL ទេ!' };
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
    host === '::' ||
    host === '::1' ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80') ||
    host.startsWith('::ffff:127.') ||
    host.startsWith('::ffff:10.') ||
    host.startsWith('::ffff:192.168.') ||
    host.startsWith('::ffff:169.254.') ||
    host.startsWith('::ffff:172.')
  ) {
    return {
      valid: false,
      reason: 'តំណមិនអនុញ្ញាតឱ្យចង្អុលទៅអាសយដ្ឋានបណ្ដាញផ្ទៃក្នុង (Private/Localhost) ទេ!',
    };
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
      return {
        valid: false,
        reason: 'តំណមិនអនុញ្ញាតឱ្យប្រើ Private/Metadata IP ទេ!',
      };
    }
  }
  return { valid: true, url: parsed.toString() };
}

export function extractGidFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const qGid = parsed.searchParams.get('gid');
    if (qGid && /^\d+$/.test(qGid.trim())) return qGid.trim();
    const hashMatch = parsed.hash.match(/gid=(\d+)/i);
    if (hashMatch?.[1]) return hashMatch[1];
  } catch {
    // ignore
  }
  return '';
}

export function buildCandidateCsvUrls(
  rawUrl: string,
  sheetNameOverride?: string,
  gidOverride?: string
): string[] {
  const checked = validateStudentSheetUrl(rawUrl);
  if (!checked.valid || !checked.url) return [];
  const parsed = new URL(checked.url);
  const sheetName = String(sheetNameOverride || '').trim();
  const gid = String(gidOverride || extractGidFromUrl(checked.url) || '').trim();
  const candidates: string[] = [];

  // Case 1: Published Google Sheet URL (/spreadsheets/d/e/<PUB_ID>/pubhtml or /pub)
  const pubMatch = parsed.pathname.match(/\/spreadsheets\/d\/e\/([^/]+)/i);
  if (pubMatch?.[1] && parsed.hostname.endsWith('google.com')) {
    const pubId = pubMatch[1];
    const basePub = `https://docs.google.com/spreadsheets/d/e/${encodeURIComponent(pubId)}/pub`;
    const p1 = new URLSearchParams({ output: 'csv' });
    if (gid && /^\d+$/.test(gid)) {
      p1.set('gid', gid);
      p1.set('single', 'true');
    }
    candidates.push(`${basePub}?${p1.toString()}`);
    if (gid) {
      candidates.push(`${basePub}?output=csv`);
    }
    return Array.from(new Set(candidates));
  }

  // Case 2: Standard Google Sheets URL (/spreadsheets/d/<ID>/...)
  const docMatch = parsed.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/i);
  if (docMatch?.[1] && parsed.hostname.endsWith('google.com')) {
    const spreadsheetId = docMatch[1];
    const base = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}`;

    if (sheetName) {
      const gvizByName = new URLSearchParams({ tqx: 'out:csv', sheet: sheetName });
      candidates.push(`${base}/gviz/tq?${gvizByName.toString()}`);
    }

    if (gid && /^\d+$/.test(gid)) {
      candidates.push(`${base}/export?format=csv&gid=${encodeURIComponent(gid)}`);
      candidates.push(`${base}/gviz/tq?tqx=out:csv&gid=${encodeURIComponent(gid)}`);
    } else {
      candidates.push(`${base}/export?format=csv`);
      candidates.push(`${base}/gviz/tq?tqx=out:csv`);
    }

    return Array.from(new Set(candidates));
  }

  // Case 3: Google Drive file link (/file/d/<ID> or /open?id=<ID>)
  if (parsed.hostname === 'drive.google.com') {
    const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/i);
    const openId = parsed.searchParams.get('id');
    const fileId = fileMatch?.[1] || openId || '';
    if (fileId) {
      candidates.push(`https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`);
      return candidates;
    }
  }

  // Case 4: Direct CSV/TSV or Google Apps Script URL
  candidates.push(checked.url);
  return candidates;
}

function decodeJsEscapedUnicode(str: string): string {
  return str
    .replace(/\\u([0-9a-fA-F]{4})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\x([0-9a-fA-F]{2})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\"/g, '"')
    .replace(/\\\//g, '/')
    .replace(/\\\\/g, '\\')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function parseGoogleSheetTabsFromHtml(html: string): DiscoveredSheetTab[] {
  const tabs: DiscoveredSheetTab[] = [];
  const seenGid = new Set<string>();
  const addTab = (gid: string, rawName: string) => {
    const cleanGid = String(gid || '').trim();
    const cleanName = decodeJsEscapedUnicode(String(rawName || '').trim());
    if (!cleanGid || !/^\d+$/.test(cleanGid) || !cleanName) return;
    if (seenGid.has(cleanGid)) return;
    seenGid.add(cleanGid);
    tabs.push({ gid: cleanGid, name: cleanName });
  };

  // Pattern 1: /htmlview JS items.push({name: "...", pageUrl: "...", gid: "..."})
  const pushRe = /items\.push\(\{name:\s*"((?:[^"\\]|\\.)*)"[^}]*?(?:gid|id):\s*"(\d+)"/g;
  let m: RegExpExecArray | null;
  while ((m = pushRe.exec(html)) !== null) {
    addTab(m[2], m[1]);
  }

  // Pattern 2: /pubhtml <li id="sheet-button-123"><a ...>Name</a></li>
  const liRe = /id=["']sheet-button-(\d+)["'][^>]*>\s*<a[^>]*>([^<]+)<\/a>/gi;
  while ((m = liRe.exec(html)) !== null) {
    addTab(m[1], m[2]);
  }

  // Pattern 3: switchToSheet('123') links
  const switchRe = /switchToSheet\(['"](\d+)['"]\)[^>]*>([^<]+)</gi;
  while ((m = switchRe.exec(html)) !== null) {
    addTab(m[1], m[2]);
  }

  return tabs;
}

export async function discoverTabsFromStudentLink(rawUrl: string): Promise<{
  success: boolean;
  tabs: DiscoveredSheetTab[];
  message?: string;
}> {
  const checked = validateStudentSheetUrl(rawUrl);
  if (!checked.valid || !checked.url) {
    return { success: false, tabs: [], message: checked.reason || 'តំណ URL មិនត្រឹមត្រូវ!' };
  }
  const parsed = new URL(checked.url);
  if (!parsed.hostname.endsWith('google.com')) {
    return { success: true, tabs: [] };
  }

  const probeUrls: string[] = [];
  const pubMatch = parsed.pathname.match(/\/spreadsheets\/d\/e\/([^/]+)/i);
  const docMatch = parsed.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/i);

  if (pubMatch?.[1]) {
    probeUrls.push(`https://docs.google.com/spreadsheets/d/e/${encodeURIComponent(pubMatch[1])}/pubhtml`);
  } else if (docMatch?.[1]) {
    probeUrls.push(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(docMatch[1])}/htmlview`);
  }

  for (const probeUrl of probeUrls) {
    const res = await fetchUrlSafely(probeUrl);
    if (!res.ok || !res.text) continue;
    const headLower = res.text.slice(0, 600).toLowerCase();
    if (headLower.includes('accounts.google.com/servicelogin')) {
      return {
        success: false,
        tabs: [],
        message:
          'Google Sheet នេះមិនទាន់បើកសិទ្ធិ «Anyone with the link (Viewer)» ឬ Publish to Web ទេ!',
      };
    }
    const tabs = parseGoogleSheetTabsFromHtml(res.text);
    if (tabs.length > 0) {
      return { success: true, tabs };
    }
  }

  return { success: true, tabs: [] };
}

function appendCacheBuster(urlStr: string): string {
  try {
    const u = new URL(urlStr);
    // Do not modify pre-signed S3/GCS URLs that already carry signatures
    if (!u.searchParams.has('X-Amz-Signature') && !u.searchParams.has('Signature')) {
      u.searchParams.set('_cb', String(Date.now()));
    }
    return u.toString();
  } catch {
    return urlStr;
  }
}

export async function fetchUrlSafely(targetUrl: string): Promise<{
  ok: boolean;
  status: number;
  contentType: string;
  text: string;
  finalUrl: string;
  error?: string;
}> {
  let currentUrl = appendCacheBuster(targetUrl);
  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    const valid = validateStudentSheetUrl(currentUrl);
    if (!valid.valid || !valid.url) {
      return {
        ok: false,
        status: 400,
        contentType: '',
        text: '',
        finalUrl: currentUrl,
        error: valid.reason || 'តំណ Redirect មិនមានសុវត្ថិភាព!',
      };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    let resp: Response;
    try {
      resp = await fetch(valid.url, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept: 'text/csv,text/tab-separated-values,text/plain,application/json;q=0.9,*/*;q=0.5',
          'Cache-Control': 'no-cache',
        },
        signal: controller.signal,
      });
    } catch (err: any) {
      clearTimeout(timeoutId);
      return {
        ok: false,
        status: 0,
        contentType: '',
        text: '',
        finalUrl: valid.url,
        error:
          err?.name === 'AbortError'
            ? 'ការតភ្ជាប់ទៅ Link អស់ពេលកំណត់ (Timeout)!'
            : String(err?.message || 'មិនអាចតភ្ជាប់ទៅ Link បានទេ!'),
      };
    } finally {
      clearTimeout(timeoutId);
    }

    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get('location');
      if (!loc) {
        return {
          ok: false,
          status: resp.status,
          contentType: '',
          text: '',
          finalUrl: valid.url,
          error: `HTTP ${resp.status} redirect ដោយគ្មានទីតាំងបន្ត!`,
        };
      }
      try {
        currentUrl = new URL(loc, valid.url).toString();
      } catch {
        return {
          ok: false,
          status: resp.status,
          contentType: '',
          text: '',
          finalUrl: valid.url,
          error: 'ទម្រង់តំណ Redirect មិនត្រឹមត្រូវ!',
        };
      }
      continue;
    }

    const contentLength = Number(resp.headers.get('content-length') || 0);
    if (contentLength > MAX_PAYLOAD_BYTES) {
      return {
        ok: false,
        status: resp.status,
        contentType: resp.headers.get('content-type') || '',
        text: '',
        finalUrl: valid.url,
        error: 'ទំហំឯកសារលើសពី 10 MB!',
      };
    }

    const buf = await resp.arrayBuffer();
    if (buf.byteLength > MAX_PAYLOAD_BYTES) {
      return {
        ok: false,
        status: resp.status,
        contentType: resp.headers.get('content-type') || '',
        text: '',
        finalUrl: valid.url,
        error: 'ទំហំឯកសារលើសពី 10 MB!',
      };
    }

    const text = new TextDecoder('utf-8').decode(buf);
    return {
      ok: resp.ok,
      status: resp.status,
      contentType: resp.headers.get('content-type') || '',
      text,
      finalUrl: valid.url,
    };
  }

  return {
    ok: false,
    status: 310,
    contentType: '',
    text: '',
    finalUrl: currentUrl,
    error: 'មានការ Redirect ច្រើនដងពេក!',
  };
}

function matrixToTsvServer(matrix: unknown[][]): string {
  return matrix
    .map((row) =>
      (Array.isArray(row) ? row : [])
        .map((cell) =>
          String(cell ?? '')
            .replace(/\t/g, ' ')
            .replace(/\r?\n/g, ' ')
            .trim()
        )
        .join('\t')
    )
    .join('\n');
}

export function normalizeFetchedPayloadToDelimited(rawText: string): {
  isHtml: boolean;
  delimitedText: string;
} {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return { isHtml: false, delimitedText: '' };

  const headLower = trimmed.slice(0, 600).toLowerCase();
  if (
    headLower.startsWith('<!doctype html') ||
    headLower.startsWith('<html') ||
    headLower.includes('accounts.google.com/servicelogin') ||
    headLower.includes('<title>google sheets')
  ) {
    return { isHtml: true, delimitedText: '' };
  }

  // Support Apps Script JSON endpoints returning { csv }, { rows }, or array of rows/objects
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const json = JSON.parse(trimmed);
      if (json && typeof json === 'object' && !Array.isArray(json)) {
        if (typeof json.csv === 'string') {
          return { isHtml: false, delimitedText: json.csv };
        }
        if (typeof json.tsv === 'string') {
          return { isHtml: false, delimitedText: json.tsv };
        }
        if (Array.isArray(json.rows)) {
          return {
            isHtml: false,
            delimitedText: convertJsonRowsToTsv(json.rows),
          };
        }
        if (Array.isArray(json.data)) {
          return {
            isHtml: false,
            delimitedText: convertJsonRowsToTsv(json.data),
          };
        }
      } else if (Array.isArray(json)) {
        return {
          isHtml: false,
          delimitedText: convertJsonRowsToTsv(json),
        };
      }
    } catch {
      // Fallback to treating text directly as CSV/TSV
    }
  }

  return { isHtml: false, delimitedText: rawText };
}

function convertJsonRowsToTsv(rows: unknown[]): string {
  if (rows.length === 0) return '';
  if (Array.isArray(rows[0])) {
    return matrixToTsvServer(rows as unknown[][]);
  }
  if (typeof rows[0] === 'object' && rows[0] !== null) {
    const keys = Array.from(
      new Set(
        rows.flatMap((r) => (r && typeof r === 'object' ? Object.keys(r as Record<string, unknown>) : []))
      )
    );
    const matrix: unknown[][] = [
      keys,
      ...rows.map((r) =>
        keys.map((k) => (r && typeof r === 'object' ? (r as Record<string, unknown>)[k] ?? '' : ''))
      ),
    ];
    return matrixToTsvServer(matrix);
  }
  return '';
}

function computeParsedStudentsHash(
  parsed: ParsedStudentInput[],
  syncMode: 'replace' | 'merge'
): string {
  const canonical = parsed.map((p) => ({
    id: p.studentId,
    name: p.studentName,
    gender: p.gender,
    dob: p.dob,
    cls: p.className,
    phone: p.parentPhone,
    addr: p.address,
    vals: p.values,
    prof: {
      orphan: p.profile.orphan,
      poverty: p.profile.poverty,
      familyDiff: p.profile.familyDiff,
      disability: p.profile.disability,
      health: p.profile.health,
      status: p.profile.studentStatus || '',
      track: p.profile.classTrack || '',
      schol: p.profile.scholarshipType || '',
      note: p.profile.note || '',
      geipId: p.profile.geipId || '',
      nameLatin: p.profile.nameLatin || '',
      nationality: p.profile.nationality || '',
      ethnicity: p.profile.ethnicity || '',
      religion: p.profile.religion || '',
      studentPhone: p.profile.studentPhone || '',
      fatherPhone: p.profile.fatherPhone || '',
      motherPhone: p.profile.motherPhone || '',
      guardianName: p.profile.guardianName || '',
      guardianJob: p.profile.guardianJob || '',
      guardianPhone: p.profile.guardianPhone || '',
      guardianRelation: p.profile.guardianRelation || '',
      poorCardNo: p.profile.poorCardNo || '',
      previousSchool: p.profile.previousSchool || '',
      previousClass: p.profile.previousClass || '',
      residenceType: p.profile.residenceType || '',
      distanceToSchool: p.profile.distanceToSchool || '',
      shift: p.profile.shift || '',
      enrollmentDate: p.profile.enrollmentDate || '',
      slowLearnerSupport: p.profile.slowLearnerSupport || '',
      birthPlace: p.profile.birthPlace || null,
      currentAddress: p.profile.currentAddress || null,
      linkFields: p.profile.linkFields || [],
    },
  }));
  return crypto
    .createHash('sha256')
    .update(`${syncMode}:${JSON.stringify(canonical)}`)
    .digest('hex');
}

function computeParsedStaffHash(
  parsed: ParsedInforStaffRow[],
  syncMode: 'replace' | 'merge'
): string {
  const canonical = parsed.map((p) => ({
    id: p.id,
    nameKh: p.nameKh,
    photoUrl: p.photoUrl || '',
    values: p.values,
    profile: p.profile || null,
  }));
  return crypto
    .createHash('sha256')
    .update(`${syncMode}:${JSON.stringify(canonical)}`)
    .digest('hex');
}

async function runSyncForYearInternal(
  targetYear: AcademicYear,
  options: { force?: boolean } = {}
): Promise<StudentLiveSheetSyncResult> {
  const db = loadDbForYear(targetYear);
  const cfg: StudentLiveSheetConfig = {
    enabled: Boolean(db.settings.studentLiveSheet?.enabled),
    url: String(db.settings.studentLiveSheet?.url || '').trim(),
    resolvedCsvUrl: db.settings.studentLiveSheet?.resolvedCsvUrl,
    sheetName: db.settings.studentLiveSheet?.sheetName,
    gid: db.settings.studentLiveSheet?.gid,
    syncMode: db.settings.studentLiveSheet?.syncMode === 'merge' ? 'merge' : 'replace',
    pollIntervalMinutes: Math.max(
      1,
      Math.min(120, Number(db.settings.studentLiveSheet?.pollIntervalMinutes) || 5)
    ),
    lastCheckedAt: db.settings.studentLiveSheet?.lastCheckedAt,
    lastCheckedMs: db.settings.studentLiveSheet?.lastCheckedMs,
    lastSyncedAt: db.settings.studentLiveSheet?.lastSyncedAt,
    lastContentHash: db.settings.studentLiveSheet?.lastContentHash,
    lastRowCount: db.settings.studentLiveSheet?.lastRowCount,
    lastClassCount: db.settings.studentLiveSheet?.lastClassCount,
    lastStatus: db.settings.studentLiveSheet?.lastStatus || 'idle',
    lastMessage: db.settings.studentLiveSheet?.lastMessage,
    lastError: db.settings.studentLiveSheet?.lastError,
  };

  if (!cfg.url) {
    return {
      success: false,
      changed: false,
      status: 'error',
      message: 'មិនទាន់បានភ្ជាប់ Link ទិន្នន័យសិស្សទេ!',
      config: cfg,
    };
  }

  const candidateUrls = buildCandidateCsvUrls(cfg.url, cfg.sheetName, cfg.gid);
  if (candidateUrls.length === 0) {
    const errMsg = 'ទម្រង់ Link មិនត្រឹមត្រូវ ឬមិនអនុញ្ញាត!';
    cfg.lastCheckedAt = getNowDateTime();
    cfg.lastCheckedMs = Date.now();
    cfg.lastStatus = 'error';
    cfg.lastError = errMsg;
    cfg.lastMessage = errMsg;
    db.settings.studentLiveSheet = cfg;
    saveDbForYear(targetYear, db);
    return { success: false, changed: false, status: 'error', message: errMsg, config: cfg };
  }

  let chosenUrl = candidateUrls[0];
  let fetchedText = '';
  let sawHtmlPermissionPage = false;
  let lastFetchError = '';

  for (const candidate of candidateUrls) {
    const res = await fetchUrlSafely(candidate);
    if (!res.ok) {
      lastFetchError = res.error || `HTTP ${res.status}`;
      continue;
    }
    const normalized = normalizeFetchedPayloadToDelimited(res.text);
    if (normalized.isHtml) {
      sawHtmlPermissionPage = true;
      lastFetchError =
        'Google Sheet មិនទាន់បើកសិទ្ធិ «Anyone with the link (Viewer)» ឬ Publish to web ជា CSV ទេ!';
      continue;
    }
    if (!normalized.delimitedText.trim()) {
      lastFetchError = 'ឯកសារក្នុង Link ទទេ គ្មានទិន្នន័យ!';
      continue;
    }
    chosenUrl = candidate;
    fetchedText = normalized.delimitedText;
    break;
  }

  const nowDateTime = getNowDateTime();
  const nowMs = Date.now();

  if (!fetchedText) {
    const errMsg = sawHtmlPermissionPage
      ? 'Google Sheet នេះមិនទាន់បើកសិទ្ធិ «Anyone with the link (Viewer)» ឬ Publish to Web (CSV) ទេ — សូមបើកសិទ្ធិមើលជាសាធារណៈជាមុនសិន!'
      : lastFetchError || 'មិនអាចទាញទិន្នន័យពី Link បានទេ!';
    cfg.lastCheckedAt = nowDateTime;
    cfg.lastCheckedMs = nowMs;
    cfg.lastStatus = 'error';
    cfg.lastError = errMsg;
    cfg.lastMessage = errMsg;
    db.settings.studentLiveSheet = cfg;
    saveDbForYear(targetYear, db);
    return {
      success: false,
      changed: false,
      status: 'error',
      message: errMsg,
      config: cfg,
    };
  }

  let parsedRows = parseStudentTsvText(fetchedText);
  let discoveredTabs: DiscoveredSheetTab[] = [];

  // Auto-discover student tab if default tab has no student roster (e.g., Tab 1 is School Info GEIP)
  if (parsedRows.length === 0 && !cfg.sheetName) {
    const disc = await discoverTabsFromStudentLink(cfg.url);
    discoveredTabs = disc.tabs || [];
    if (discoveredTabs.length > 0) {
      const scoreTab = (name: string): number => {
        const low = name.toLowerCase();
        if (low.includes('students_infor') || low.includes('៣.០_ព័ត៌.សិស្ស') || low.includes('ព័ត៌.សិស្ស')) {
          if (low.includes('បណ្ណ') || low.includes('កាត')) return 2;
          return 0;
        }
        if (low.includes('សិស្ស') || low.includes('student')) {
          if (low.includes('បណ្ណ') || low.includes('កាត') || low.includes('សុខភាព') || low.includes('ស្ថិតិ') || low.includes('pisa')) {
            return 2;
          }
          return 1;
        }
        if (low.includes('បញ្ជី') || low.includes('roster') || low.includes('infor')) return 2;
        if (/\b(7|8|9|10|11|12)\b|[៧៨៩]|១០|១១|១២/.test(low)) return 3;
        return 4;
      };
      const orderedTabs = [...discoveredTabs]
        .filter((t) => t.gid !== cfg.gid)
        .sort((a, b) => scoreTab(a.name) - scoreTab(b.name))
        .slice(0, 12);

      for (const tab of orderedTabs) {
        const tabCandidates = buildCandidateCsvUrls(cfg.url, '', tab.gid);
        for (const tabUrl of tabCandidates) {
          const tabRes = await fetchUrlSafely(tabUrl);
          if (!tabRes.ok) continue;
          const normTab = normalizeFetchedPayloadToDelimited(tabRes.text);
          if (normTab.isHtml || !normTab.delimitedText.trim()) continue;
          const tabParsed = parseStudentTsvText(normTab.delimitedText);
          if (tabParsed.length > 0) {
            parsedRows = tabParsed;
            chosenUrl = tabUrl;
            cfg.gid = tab.gid;
            cfg.sheetName = tab.name;
            break;
          }
        }
        if (parsedRows.length > 0) break;
      }
    }
  }

  if (parsedRows.length === 0) {
    if (discoveredTabs.length === 0) {
      const disc = await discoverTabsFromStudentLink(cfg.url);
      discoveredTabs = disc.tabs || [];
    }
    const tabHint =
      discoveredTabs.length > 0
        ? ` (រកឃើញ Tab៖ ${discoveredTabs.map((t) => `${t.name}`).slice(0, 5).join(', ')})`
        : '';
    const errMsg = `ទាញ Link បានជោគជ័យ ប៉ុន្តែរកមិនឃើញជួរឈ្មោះសិស្ស (អត្តលេខ/ឈ្មោះ/ថ្នាក់) ក្នុង Tab នេះទេ${tabHint} — សូមជ្រើស Tab ឈ្មោះសិស្ស ឬពិនិត្យក្បាលតារាង!`;
    cfg.lastCheckedAt = nowDateTime;
    cfg.lastCheckedMs = nowMs;
    cfg.resolvedCsvUrl = chosenUrl;
    cfg.lastStatus = 'error';
    cfg.lastError = errMsg;
    cfg.lastMessage = errMsg;
    db.settings.studentLiveSheet = cfg;
    saveDbForYear(targetYear, db);
    return {
      success: false,
      changed: false,
      status: 'error',
      message: errMsg,
      resolvedCsvUrl: chosenUrl,
      discoveredTabs,
      config: cfg,
    };
  }

  const nextHash = computeParsedStudentsHash(parsedRows, cfg.syncMode);
  const currentNonSeedCount = (db.studentsInfor || []).filter(
    (s) => !/^S2026-0(0[1-9]|1[0-2])$/.test(String(s.studentId || ''))
  ).length;

  const isUnchanged =
    !options.force &&
    Boolean(cfg.lastContentHash) &&
    cfg.lastContentHash === nextHash &&
    currentNonSeedCount > 0;

  if (isUnchanged) {
    const prevStatus = cfg.lastStatus;
    cfg.lastCheckedAt = nowDateTime;
    cfg.lastCheckedMs = nowMs;
    cfg.resolvedCsvUrl = chosenUrl;
    cfg.lastStatus = 'unchanged';
    cfg.lastError = '';
    cfg.lastMessage = `ទិន្នន័យក្នុង Link មិនទាន់មានការប្រែប្រួលថ្មីទេ (${parsedRows.length} នាក់)`;
    db.settings.studentLiveSheet = cfg;
    if (prevStatus !== 'unchanged') {
      saveDbForYear(targetYear, db);
    }
    return {
      success: true,
      changed: false,
      status: 'unchanged',
      message: cfg.lastMessage,
      resolvedCsvUrl: chosenUrl,
      importedCount: parsedRows.length,
      totalStudents: db.studentsInfor.length,
      config: cfg,
    };
  }

  const summary = importStudentSheetRows(db, parsedRows, { mode: cfg.syncMode });
  cfg.lastCheckedAt = nowDateTime;
  cfg.lastCheckedMs = nowMs;
  cfg.lastSyncedAt = nowDateTime;
  cfg.lastContentHash = nextHash;
  cfg.resolvedCsvUrl = chosenUrl;
  cfg.lastRowCount = summary.importedCount;
  cfg.lastClassCount = summary.classCount;
  cfg.lastStatus = 'synced';
  cfg.lastError = '';
  cfg.lastMessage = `បានធ្វើបច្ចុប្បន្នភាពទិន្នន័យសិស្សពី Link ជោគជ័យ (${summary.importedCount} នាក់ • ${summary.classCount} ថ្នាក់ — បន្ថែមថ្មី ${summary.createdCount}, កែប្រែ ${summary.updatedCount})!`;
  db.settings.studentLiveSheet = cfg;

  if (!Array.isArray(db.operationLogs)) db.operationLogs = [];
  db.operationLogs.unshift({
    id: `OP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: nowDateTime,
    module: 'គ្រូបន្ទុកថ្នាក់ (សិស្ស)',
    method: 'POST',
    path: '/api/homeroom/live-sheet/sync',
    actor: 'Link Auto-Sync',
    summary: cfg.lastMessage,
  });
  if (db.operationLogs.length > 2000) {
    db.operationLogs = db.operationLogs.slice(0, 2000);
  }

  saveDbForYear(targetYear, db);

  return {
    success: true,
    changed: true,
    status: 'synced',
    message: cfg.lastMessage,
    resolvedCsvUrl: chosenUrl,
    discoveredTabs: discoveredTabs.length > 0 ? discoveredTabs : undefined,
    importedCount: summary.importedCount,
    createdCount: summary.createdCount,
    updatedCount: summary.updatedCount,
    classCount: summary.classCount,
    totalStudents: db.studentsInfor.length,
    config: cfg,
  };
}

export async function syncStudentLiveSheetForYear(
  targetYear: AcademicYear = DEFAULT_ACADEMIC_YEAR,
  options: { force?: boolean } = {}
): Promise<StudentLiveSheetSyncResult> {
  const year = normalizeAcademicYear(targetYear);
  const existing = syncInFlightByYear.get(year);
  if (existing) {
    return existing;
  }
  const promise = runSyncForYearInternal(year, options).finally(() => {
    syncInFlightByYear.delete(year);
  });
  syncInFlightByYear.set(year, promise);
  return promise;
}

async function runStaffSyncForYearInternal(
  targetYear: AcademicYear,
  options: { force?: boolean } = {}
): Promise<StaffLiveSheetSyncResult> {
  const db = loadDbForYear(targetYear);
  const cfg: StudentLiveSheetConfig = {
    enabled: Boolean(db.settings.staffLiveSheet?.enabled),
    url: String(db.settings.staffLiveSheet?.url || '').trim(),
    resolvedCsvUrl: db.settings.staffLiveSheet?.resolvedCsvUrl,
    sheetName: db.settings.staffLiveSheet?.sheetName,
    gid: db.settings.staffLiveSheet?.gid,
    syncMode: db.settings.staffLiveSheet?.syncMode === 'merge' ? 'merge' : 'replace',
    pollIntervalMinutes: Math.max(
      1,
      Math.min(120, Number(db.settings.staffLiveSheet?.pollIntervalMinutes) || 5)
    ),
    lastCheckedAt: db.settings.staffLiveSheet?.lastCheckedAt,
    lastCheckedMs: db.settings.staffLiveSheet?.lastCheckedMs,
    lastSyncedAt: db.settings.staffLiveSheet?.lastSyncedAt,
    lastContentHash: db.settings.staffLiveSheet?.lastContentHash,
    lastRowCount: db.settings.staffLiveSheet?.lastRowCount,
    lastStatus: db.settings.staffLiveSheet?.lastStatus || 'idle',
    lastMessage: db.settings.staffLiveSheet?.lastMessage,
    lastError: db.settings.staffLiveSheet?.lastError,
  };

  if (!cfg.url) {
    return {
      success: false,
      changed: false,
      status: 'error',
      message: 'មិនទាន់បានភ្ជាប់ Link ទិន្នន័យបុគ្គលិកទេ!',
      config: cfg,
    };
  }

  const candidateUrls = buildCandidateCsvUrls(cfg.url, cfg.sheetName, cfg.gid);
  if (candidateUrls.length === 0) {
    const errMsg = 'ទម្រង់ Link មិនត្រឹមត្រូវ ឬមិនអនុញ្ញាត!';
    cfg.lastCheckedAt = getNowDateTime();
    cfg.lastCheckedMs = Date.now();
    cfg.lastStatus = 'error';
    cfg.lastError = errMsg;
    cfg.lastMessage = errMsg;
    db.settings.staffLiveSheet = cfg;
    saveDbForYear(targetYear, db);
    return { success: false, changed: false, status: 'error', message: errMsg, config: cfg };
  }

  let chosenUrl = candidateUrls[0];
  let fetchedText = '';
  let sawHtmlPermissionPage = false;
  let lastFetchError = '';

  for (const candidate of candidateUrls) {
    const res = await fetchUrlSafely(candidate);
    if (!res.ok) {
      lastFetchError = res.error || `HTTP ${res.status}`;
      continue;
    }
    const normalized = normalizeFetchedPayloadToDelimited(res.text);
    if (normalized.isHtml) {
      sawHtmlPermissionPage = true;
      lastFetchError =
        'Google Sheet មិនទាន់បើកសិទ្ធិ «Anyone with the link (Viewer)» ឬ Publish to web ជា CSV ទេ!';
      continue;
    }
    if (!normalized.delimitedText.trim()) {
      lastFetchError = 'ឯកសារក្នុង Link ទទេ គ្មានទិន្នន័យ!';
      continue;
    }
    chosenUrl = candidate;
    fetchedText = normalized.delimitedText;
    break;
  }

  const nowDateTime = getNowDateTime();
  const nowMs = Date.now();

  if (!fetchedText) {
    const errMsg = sawHtmlPermissionPage
      ? 'Google Sheet នេះមិនទាន់បើកសិទ្ធិ «Anyone with the link (Viewer)» ឬ Publish to Web (CSV) ទេ — សូមបើកសិទ្ធិមើលជាសាធារណៈជាមុនសិន!'
      : lastFetchError || 'មិនអាចទាញទិន្នន័យបុគ្គលិកពី Link បានទេ!';
    cfg.lastCheckedAt = nowDateTime;
    cfg.lastCheckedMs = nowMs;
    cfg.lastStatus = 'error';
    cfg.lastError = errMsg;
    cfg.lastMessage = errMsg;
    db.settings.staffLiveSheet = cfg;
    saveDbForYear(targetYear, db);
    return {
      success: false,
      changed: false,
      status: 'error',
      message: errMsg,
      config: cfg,
    };
  }

  let parsedRows = parseInforSheetText(fetchedText);
  let discoveredTabs: DiscoveredSheetTab[] = [];

  // Auto-discover staff/teacher tab if the initial tab does not contain a staff roster
  if (parsedRows.length === 0 && !cfg.sheetName) {
    const disc = await discoverTabsFromStudentLink(cfg.url);
    discoveredTabs = disc.tabs || [];
    if (discoveredTabs.length > 0) {
      const scoreStaffTab = (name: string): number => {
        const low = name.toLowerCase();
        if (low.includes('infor') || low.includes('គ្រូ') || low.includes('បុគ្គលិក') || low.includes('staff') || low.includes('teacher')) {
          if (low.includes('សិស្ស') || low.includes('student') || low.includes('កាត') || low.includes('បណ្ណ') || low.includes('ស្ថិតិ')) {
            return 3;
          }
          return 0;
        }
        if (low.includes('មន្ត្រី') || low.includes('មន្ដ្រី') || low.includes('បញ្ជីឈ្មោះ')) {
          if (low.includes('សិស្ស') || low.includes('student')) return 3;
          return 1;
        }
        if (low.includes('សិស្ស') || low.includes('student') || low.includes('pisa')) return 5;
        return 2;
      };
      const orderedTabs = [...discoveredTabs]
        .filter((t) => t.gid !== cfg.gid)
        .sort((a, b) => scoreStaffTab(a.name) - scoreStaffTab(b.name))
        .slice(0, 12);

      for (const tab of orderedTabs) {
        const tabCandidates = buildCandidateCsvUrls(cfg.url, '', tab.gid);
        for (const tabUrl of tabCandidates) {
          const tabRes = await fetchUrlSafely(tabUrl);
          if (!tabRes.ok) continue;
          const normTab = normalizeFetchedPayloadToDelimited(tabRes.text);
          if (normTab.isHtml || !normTab.delimitedText.trim()) continue;
          const tabParsed = parseInforSheetText(normTab.delimitedText);
          if (tabParsed.length > 0) {
            parsedRows = tabParsed;
            chosenUrl = tabUrl;
            cfg.gid = tab.gid;
            cfg.sheetName = tab.name;
            break;
          }
        }
        if (parsedRows.length > 0) break;
      }
    }
  }

  if (parsedRows.length === 0) {
    if (discoveredTabs.length === 0) {
      const disc = await discoverTabsFromStudentLink(cfg.url);
      discoveredTabs = disc.tabs || [];
    }
    const tabHint =
      discoveredTabs.length > 0
        ? ` (រកឃើញ Tab៖ ${discoveredTabs.map((t) => `${t.name}`).slice(0, 5).join(', ')})`
        : '';
    const errMsg = `ទាញ Link បានជោគជ័យ ប៉ុន្តែរកមិនឃើញជួរឈ្មោះបុគ្គលិក/គ្រូ (អត្តលេខ/ឈ្មោះ/តួនាទី) ក្នុង Tab នេះទេ${tabHint} — សូមជ្រើស Tab បុគ្គលិក ឬពិនិត្យក្បាលតារាង!`;
    cfg.lastCheckedAt = nowDateTime;
    cfg.lastCheckedMs = nowMs;
    cfg.resolvedCsvUrl = chosenUrl;
    cfg.lastStatus = 'error';
    cfg.lastError = errMsg;
    cfg.lastMessage = errMsg;
    db.settings.staffLiveSheet = cfg;
    saveDbForYear(targetYear, db);
    return {
      success: false,
      changed: false,
      status: 'error',
      message: errMsg,
      resolvedCsvUrl: chosenUrl,
      discoveredTabs,
      config: cfg,
    };
  }

  const nextHash = computeParsedStaffHash(parsedRows, cfg.syncMode);
  const isUnchanged =
    !options.force &&
    Boolean(cfg.lastContentHash) &&
    cfg.lastContentHash === nextHash &&
    (db.inforRecords?.length || 0) > 0;

  if (isUnchanged) {
    const prevStatus = cfg.lastStatus;
    cfg.lastCheckedAt = nowDateTime;
    cfg.lastCheckedMs = nowMs;
    cfg.resolvedCsvUrl = chosenUrl;
    cfg.lastStatus = 'unchanged';
    cfg.lastError = '';
    cfg.lastMessage = `ទិន្នន័យបុគ្គលិកក្នុង Link មិនទាន់មានការប្រែប្រួលថ្មីទេ (${parsedRows.length} នាក់)`;
    db.settings.staffLiveSheet = cfg;
    if (prevStatus !== 'unchanged') {
      saveDbForYear(targetYear, db);
    }
    return {
      success: true,
      changed: false,
      status: 'unchanged',
      message: cfg.lastMessage,
      resolvedCsvUrl: chosenUrl,
      importedCount: parsedRows.length,
      totalStaff: db.inforRecords.length,
      config: cfg,
    };
  }

  const summary = importInforSheetRows(db, parsedRows, { mode: cfg.syncMode });
  cfg.lastCheckedAt = nowDateTime;
  cfg.lastCheckedMs = nowMs;
  cfg.lastSyncedAt = nowDateTime;
  cfg.lastContentHash = nextHash;
  cfg.resolvedCsvUrl = chosenUrl;
  cfg.lastRowCount = summary.importedCount;
  cfg.lastStatus = 'synced';
  cfg.lastError = '';
  cfg.lastMessage = `បានធ្វើបច្ចុប្បន្នភាពទិន្នន័យបុគ្គលិកពី Link ជោគជ័យ (${summary.importedCount} នាក់ — បន្ថែមថ្មី ${summary.createdCount}, កែប្រែ ${summary.updatedCount})!`;
  db.settings.staffLiveSheet = cfg;

  if (!Array.isArray(db.operationLogs)) db.operationLogs = [];
  db.operationLogs.unshift({
    id: `OP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: nowDateTime,
    module: 'ព័ត៌មានបុគ្គលិក (INFOR)',
    method: 'POST',
    path: '/api/infor/live-sheet/sync',
    actor: 'Link Auto-Sync',
    summary: cfg.lastMessage,
  });
  if (db.operationLogs.length > 2000) {
    db.operationLogs = db.operationLogs.slice(0, 2000);
  }

  saveDbForYear(targetYear, db);

  return {
    success: true,
    changed: true,
    status: 'synced',
    message: cfg.lastMessage,
    resolvedCsvUrl: chosenUrl,
    discoveredTabs: discoveredTabs.length > 0 ? discoveredTabs : undefined,
    importedCount: summary.importedCount,
    createdCount: summary.createdCount,
    updatedCount: summary.updatedCount,
    totalStaff: db.inforRecords.length,
    config: cfg,
  };
}

export async function syncStaffLiveSheetForYear(
  targetYear: AcademicYear = DEFAULT_ACADEMIC_YEAR,
  options: { force?: boolean } = {}
): Promise<StaffLiveSheetSyncResult> {
  const year = normalizeAcademicYear(targetYear);
  const existing = staffSyncInFlightByYear.get(year);
  if (existing) {
    return existing;
  }
  const promise = runStaffSyncForYearInternal(year, options).finally(() => {
    staffSyncInFlightByYear.delete(year);
  });
  staffSyncInFlightByYear.set(year, promise);
  return promise;
}

export function startStudentSheetBackgroundPoller(): void {
  if (pollerIntervalHandle) return;
  pollerIntervalHandle = setInterval(() => {
    void (async () => {
      try {
        const years = getExistingLocalYears();
        for (const year of years) {
          const db = loadDbForYear(year);
          const cfg = db.settings.studentLiveSheet;
          if (cfg?.enabled && cfg.url) {
            const intervalMs = Math.max(1, Number(cfg.pollIntervalMinutes) || 5) * 60_000;
            const lastMs = Number(cfg.lastCheckedMs) || 0;
            if (Date.now() - lastMs >= intervalMs) {
              await syncStudentLiveSheetForYear(year, { force: false });
            }
          }
          const staffCfg = db.settings.staffLiveSheet;
          if (staffCfg?.enabled && staffCfg.url) {
            const staffIntervalMs = Math.max(1, Number(staffCfg.pollIntervalMinutes) || 5) * 60_000;
            const staffLastMs = Number(staffCfg.lastCheckedMs) || 0;
            if (Date.now() - staffLastMs >= staffIntervalMs) {
              await syncStaffLiveSheetForYear(year, { force: false });
            }
          }
        }
      } catch (err) {
        console.warn('[LiveSheetPoller] Tick error:', err);
      }
    })();
  }, 60_000);
  pollerIntervalHandle.unref?.();
}
