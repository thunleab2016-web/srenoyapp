import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'node:crypto';
import type { Request } from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { CredentialDeviceType } from '@simplewebauthn/server';
import type { BiometricCredentialSummary, BiometricKind } from '../src/types.ts';
import { normalizeName } from './masterImport.ts';
import { loadBiometricsFromSql, persistBiometricsToSql } from '../src/db/repository.ts';

export interface StoredPasskeyRecord {
  id: string; // Base64URLString
  publicKeyB64: string; // Base64URL encoded Uint8Array
  counter: number;
  transports?: string[];
  deviceType?: CredentialDeviceType;
  backedUp?: boolean;
  biometricKind: BiometricKind;
  deviceLabel: string;
  createdAt: string;
  lastUsedAt?: string;
}

export interface StoredFaceEnrollment {
  enabled: boolean;
  referenceImageDataUrl: string;
  enrolledAt: string;
  lastVerifiedAt?: string;
}

export interface UserBiometricProfile {
  userName: string;
  webauthnUserIdB64: string;
  passkeys: StoredPasskeyRecord[];
  faceEnrollment: StoredFaceEnrollment | null;
}

export interface BiometricsStoreSchema {
  version: number;
  updatedAtMs: number;
  users: Record<string, UserBiometricProfile>; // key = normalizeName(userName)
}

function resolveBiometricsDir(): string {
  const bundled = path.resolve(process.cwd(), 'data');
  try {
    if (!fs.existsSync(bundled)) fs.mkdirSync(bundled, { recursive: true });
    const probe = path.join(bundled, `.bio-probe-${process.pid}`);
    fs.writeFileSync(probe, 'ok', 'utf-8');
    fs.unlinkSync(probe);
    return bundled;
  } catch {
    const tmp = path.join(os.tmpdir(), 'sraenoy-data');
    try {
      if (!fs.existsSync(tmp)) fs.mkdirSync(tmp, { recursive: true });
    } catch {
      // ignore
    }
    return tmp;
  }
}

const BIO_DIR = resolveBiometricsDir();
const BIO_FILE = path.join(BIO_DIR, 'biometrics.json');
const BIO_TMP = path.join(BIO_DIR, 'biometrics.json.tmp');

let cachedStore: BiometricsStoreSchema | null = null;

function createEmptyStore(): BiometricsStoreSchema {
  return {
    version: 1,
    updatedAtMs: Date.now(),
    users: {},
  };
}

export function loadBiometricsStore(): BiometricsStoreSchema {
  if (cachedStore) return cachedStore;
  try {
    if (fs.existsSync(BIO_FILE)) {
      const raw = fs.readFileSync(BIO_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.users && typeof parsed.users === 'object') {
        cachedStore = {
          version: Number(parsed.version || 1),
          updatedAtMs: Number(parsed.updatedAtMs || Date.now()),
          users: parsed.users,
        };
        return cachedStore;
      }
    }
  } catch (err) {
    console.warn('[Biometrics] Failed reading local biometrics.json:', err);
  }
  cachedStore = createEmptyStore();
  return cachedStore;
}

export function saveBiometricsStore(store: BiometricsStoreSchema): void {
  store.updatedAtMs = Date.now();
  cachedStore = store;
  try {
    fs.writeFileSync(BIO_TMP, JSON.stringify(store, null, 2), 'utf-8');
    fs.renameSync(BIO_TMP, BIO_FILE);
  } catch (err) {
    console.warn('[Biometrics] Failed writing biometrics.json:', err);
  }
  void persistBiometricsToSql(store as unknown as Record<string, unknown>);
}

export async function hydrateBiometricsFromSql(): Promise<void> {
  try {
    const sqlDoc = await loadBiometricsFromSql();
    if (!sqlDoc?.payload) return;
    const remote = sqlDoc.payload as Partial<BiometricsStoreSchema>;
    if (!remote.users || typeof remote.users !== 'object') return;
    const local = loadBiometricsStore();
    const remoteTs = Number(remote.updatedAtMs || sqlDoc.updatedAt?.getTime() || 0);
    const localHasUsers = Object.keys(local.users || {}).length > 0;
    if (!localHasUsers || remoteTs > (local.updatedAtMs || 0)) {
      const merged: BiometricsStoreSchema = {
        version: Number(remote.version || 1),
        updatedAtMs: remoteTs || Date.now(),
        users: remote.users as Record<string, UserBiometricProfile>,
      };
      cachedStore = merged;
      try {
        fs.writeFileSync(BIO_TMP, JSON.stringify(merged, null, 2), 'utf-8');
        fs.renameSync(BIO_TMP, BIO_FILE);
      } catch {
        // ignore local write error
      }
    }
  } catch (err) {
    console.warn('[Biometrics] Cloud SQL hydration failed:', err);
  }
}

export function getOrCreateUserBiometricProfile(
  store: BiometricsStoreSchema,
  userName: string
): UserBiometricProfile {
  const key = normalizeName(userName);
  const existing = store.users[key];
  if (existing) {
    if (!existing.webauthnUserIdB64) {
      existing.webauthnUserIdB64 = crypto.randomBytes(32).toString('base64url');
    }
    if (!Array.isArray(existing.passkeys)) existing.passkeys = [];
    return existing;
  }
  const created: UserBiometricProfile = {
    userName: userName.trim(),
    webauthnUserIdB64: crypto.randomBytes(32).toString('base64url'),
    passkeys: [],
    faceEnrollment: null,
  };
  store.users[key] = created;
  return created;
}

export function findPasskeyOwner(
  store: BiometricsStoreSchema,
  credentialId: string
): { key: string; profile: UserBiometricProfile; passkey: StoredPasskeyRecord } | null {
  for (const [key, profile] of Object.entries(store.users || {})) {
    const found = (profile.passkeys || []).find((pk) => pk.id === credentialId);
    if (found) {
      return { key, profile, passkey: found };
    }
  }
  return null;
}

export function toPasskeySummaries(profile?: UserBiometricProfile | null): BiometricCredentialSummary[] {
  if (!profile?.passkeys?.length) return [];
  return profile.passkeys.map((pk) => ({
    id: pk.id,
    biometricKind: pk.biometricKind || 'fingerprint',
    deviceLabel: pk.deviceLabel || 'ឧបករណ៍ផ្ទាល់ខ្លួន',
    deviceType: pk.deviceType,
    backedUp: pk.backedUp,
    createdAt: pk.createdAt,
    lastUsedAt: pk.lastUsedAt,
  }));
}

// ---------------- SIGNED EPHEMERAL SESSION TOKENS ----------------
const SESSION_SIGNING_SECRET =
  String(process.env.SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
const SESSION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

export interface VerifiedSessionPayload {
  userName: string;
  isAdmin: boolean;
  exp: number;
}

export function issueAuthSessionToken(userName: string, isAdmin: boolean): string {
  const payload: VerifiedSessionPayload = {
    userName: String(userName || '').trim(),
    isAdmin: Boolean(isAdmin),
    exp: Date.now() + SESSION_TOKEN_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifyAuthSessionToken(tokenRaw: unknown): VerifiedSessionPayload | null {
  const token = String(tokenRaw || '').trim();
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSigB64 = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(payloadB64)
    .digest('base64url');

  const a = Buffer.from(sigB64, 'utf-8');
  const b = Buffer.from(expectedSigB64, 'utf-8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
    if (!parsed || typeof parsed.userName !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    return {
      userName: parsed.userName.trim(),
      isAdmin: Boolean(parsed.isAdmin),
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

// ---------------- WEBAUTHN RP & ORIGIN RESOLUTION ----------------
export function resolveWebAuthnContext(req: Request): {
  rpID: string;
  expectedOrigins: string[];
} {
  const fwdHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  const hostHeader = fwdHost || String(req.headers.host || 'localhost:3000').trim();
  const hostNoPort = hostHeader.replace(/:\d+$/, '').toLowerCase() || 'localhost';

  const fwdProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = fwdProto || (hostNoPort === 'localhost' || hostNoPort === '127.0.0.1' ? 'http' : 'https');

  const origins = new Set<string>();
  origins.add(`${proto}://${hostHeader}`);
  if (hostNoPort === 'localhost' || hostNoPort === '127.0.0.1') {
    origins.add(`http://${hostHeader}`);
  } else {
    origins.add(`https://${hostHeader}`);
    origins.add(`https://${hostNoPort}`);
  }

  const reqOrigin = String(req.headers.origin || '').trim();
  if (reqOrigin) {
    try {
      const u = new URL(reqOrigin);
      if (u.hostname.toLowerCase() === hostNoPort) {
        origins.add(u.origin);
      }
    } catch {
      // ignore invalid origin header
    }
  }

  return {
    rpID: hostNoPort,
    expectedOrigins: Array.from(origins),
  };
}

// ---------------- CHALLENGE STORE (ONE-TIME USE) ----------------
interface WebAuthnChallengeEntry {
  kind: 'reg' | 'auth';
  challenge: string;
  userName?: string;
  rpID: string;
  expectedOrigins: string[];
  expiresAt: number;
}

interface FaceChallengeEntry {
  challengeId: string;
  userName: string;
  posePrompt: string;
  expiresAt: number;
}

const webauthnChallenges = new Map<string, WebAuthnChallengeEntry>();
const faceChallenges = new Map<string, FaceChallengeEntry>();

const FACE_POSE_PROMPTS = [
  'សូមមើលត្រង់កាមេរ៉ា ហើយញញឹមបន្តិច',
  'សូមមើលត្រង់កាមេរ៉ា ដោយបើកភ្នែកធម្មតា',
  'សូមផ្អៀងក្បាលទៅឆ្វេងបន្តិច រួចមើលកាមេរ៉ា',
  'សូមផ្អៀងក្បាលទៅស្ដាំបន្តិច រួចមើលកាមេរ៉ា',
];

function pruneExpiredChallenges() {
  const now = Date.now();
  for (const [k, v] of webauthnChallenges.entries()) {
    if (v.expiresAt <= now) webauthnChallenges.delete(k);
  }
  for (const [k, v] of faceChallenges.entries()) {
    if (v.expiresAt <= now) faceChallenges.delete(k);
  }
}

export function createWebAuthnChallenge(entry: Omit<WebAuthnChallengeEntry, 'expiresAt'>): string {
  pruneExpiredChallenges();
  if (webauthnChallenges.size > 1000) webauthnChallenges.clear();
  const id = crypto.randomBytes(24).toString('base64url');
  webauthnChallenges.set(id, {
    ...entry,
    expiresAt: Date.now() + 5 * 60 * 1000,
  });
  return id;
}

export function consumeWebAuthnChallenge(
  challengeId: string,
  kind: 'reg' | 'auth'
): WebAuthnChallengeEntry | null {
  pruneExpiredChallenges();
  const entry = webauthnChallenges.get(challengeId);
  if (!entry || entry.kind !== kind) return null;
  webauthnChallenges.delete(challengeId);
  if (Date.now() > entry.expiresAt) return null;
  return entry;
}

export function createFaceLivenessChallenge(userName: string): FaceChallengeEntry {
  pruneExpiredChallenges();
  if (faceChallenges.size > 1000) faceChallenges.clear();
  const challengeId = crypto.randomBytes(20).toString('base64url');
  const posePrompt = FACE_POSE_PROMPTS[crypto.randomInt(0, FACE_POSE_PROMPTS.length)];
  const entry: FaceChallengeEntry = {
    challengeId,
    userName: userName.trim(),
    posePrompt,
    expiresAt: Date.now() + 2 * 60 * 1000,
  };
  faceChallenges.set(challengeId, entry);
  return entry;
}

export function consumeFaceLivenessChallenge(
  challengeId: string,
  userName: string
): FaceChallengeEntry | null {
  pruneExpiredChallenges();
  const entry = faceChallenges.get(challengeId);
  if (!entry) return null;
  faceChallenges.delete(challengeId);
  if (Date.now() > entry.expiresAt) return null;
  if (normalizeName(entry.userName) !== normalizeName(userName)) return null;
  return entry;
}

// ---------------- RATE LIMITING FOR BIOMETRIC ATTEMPTS ----------------
interface AttemptBucket {
  failures: number;
  resetAt: number;
}
const authAttemptBuckets = new Map<string, AttemptBucket>();

export function checkBiometricRateLimit(key: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const bucket = authAttemptBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    return { allowed: true };
  }
  if (bucket.failures >= 6) {
    return { allowed: false, retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000) };
  }
  return { allowed: true };
}

export function recordBiometricFailure(key: string): void {
  const now = Date.now();
  const bucket = authAttemptBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    authAttemptBuckets.set(key, { failures: 1, resetAt: now + 5 * 60 * 1000 });
  } else {
    bucket.failures += 1;
  }
}

export function clearBiometricFailures(key: string): void {
  authAttemptBuckets.delete(key);
}

// ---------------- SERVER-SIDE GEMINI FACE VERIFICATION ----------------
let cachedGeminiAi: GoogleGenAI | null = null;
let cachedGeminiKey = '';

function getGeminiClient(): GoogleGenAI {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('MISSING_GEMINI_API_KEY');
  }
  if (!cachedGeminiAi || cachedGeminiKey !== apiKey) {
    cachedGeminiAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedGeminiKey = apiKey;
  }
  return cachedGeminiAi;
}

export function parseValidatedImageDataUrl(
  rawUrl: unknown,
  maxBytes = 3 * 1024 * 1024
): { mimeType: string; base64Data: string; normalizedDataUrl: string } | null {
  const s = String(rawUrl || '').trim();
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(s);
  if (!match) return null;
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const base64Data = match[2];
  const approxBytes = Math.floor((base64Data.length * 3) / 4);
  if (approxBytes < 500 || approxBytes > maxBytes) return null;
  return {
    mimeType,
    base64Data,
    normalizedDataUrl: `data:${mimeType};base64,${base64Data}`,
  };
}

export async function assessEnrollmentFaceWithGemini(imageDataUrl: string): Promise<{
  ok: boolean;
  reasonKh: string;
}> {
  const parsed = parseValidatedImageDataUrl(imageDataUrl);
  if (!parsed) {
    return {
      ok: false,
      reasonKh: 'ទម្រង់រូបភាពមិនត្រឹមត្រូវ ឬមានទំហំធំពេក!',
    };
  }

  const ai = getGeminiClient();
  const prompt = [
    'Inspect this selfie photograph captured to enroll a user for facial login.',
    'Verify strictly:',
    '1. singleFace: TRUE only if there is exactly 1 real human face clearly visible, unobstructed (no mask, dark sunglasses, hand covering face), and well-lit.',
    '2. isLiveHuman: TRUE if this looks like a direct live camera selfie of a real person (FALSE if it is clearly a photo of a phone/laptop screen, printed paper photo, avatar, cartoon, or blank wall).',
    '3. reasonKh: Short polite Khmer sentence explaining the result.',
  ].join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: parsed.mimeType,
            data: parsed.base64Data,
          },
        },
        { text: prompt },
      ],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          singleFace: { type: Type.BOOLEAN },
          isLiveHuman: { type: Type.BOOLEAN },
          reasonKh: { type: Type.STRING },
        },
      },
    },
  });

  const text = (response.text ?? '').trim();
  if (!text) throw new Error('EMPTY_AI_RESPONSE');
  const out = JSON.parse(text);
  const ok = Boolean(out.singleFace) && Boolean(out.isLiveHuman);
  const reasonKh =
    String(out.reasonKh || '').trim() ||
    (ok
      ? 'ផ្ទៃមុខច្បាស់លាស់ និងត្រឹមត្រូវសម្រាប់ការចុះឈ្មោះចូលប្រព័ន្ធ!'
      : 'សូមថតមុខឱ្យបានច្បាស់លាស់ តែម្នាក់ឯង និងមានពន្លឺគ្រប់គ្រាន់!');
  return { ok, reasonKh };
}

export async function verifyFaceLoginWithGemini(params: {
  referenceDataUrl: string;
  liveDataUrl: string;
  posePrompt: string;
}): Promise<{
  verified: boolean;
  confidence: number;
  reasonKh: string;
}> {
  const refParsed = parseValidatedImageDataUrl(params.referenceDataUrl);
  const liveParsed = parseValidatedImageDataUrl(params.liveDataUrl);
  if (!refParsed || !liveParsed) {
    return {
      verified: false,
      confidence: 0,
      reasonKh: 'ទិន្នន័យរូបភាពមុខមិនត្រឹមត្រូវ!',
    };
  }

  const ai = getGeminiClient();
  const prompt = [
    'Compare Image 1 (enrolled user reference photo) with Image 2 (live camera login attempt).',
    `The user was asked to perform this instruction during Image 2 capture: "${params.posePrompt}".`,
    'Be strict like a security authentication system:',
    '1. samePerson: TRUE only if Image 2 clearly shows the EXACT SAME individual human identity as Image 1 (facial structure, eyes, nose, eyebrows, jawline match). If uncertain or different person, return FALSE.',
    '2. isLiveHuman: TRUE only if Image 2 is a direct live webcam/phone camera view of a real person. Return FALSE if Image 2 appears to be a photo of another phone/tablet/monitor screen, printed paper photograph, mask, or deepfake artifact.',
    '3. matchesPosePrompt: TRUE if Image 2 reasonably complies with the requested pose/expression (and is not completely blank, looking away, or covered).',
    '4. confidence: integer 0-100 representing your confidence that Image 2 is the exact same live person.',
    '5. reasonKh: short polite Khmer explanation of the verification outcome.',
  ].join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: refParsed.mimeType,
            data: refParsed.base64Data,
          },
        },
        {
          inlineData: {
            mimeType: liveParsed.mimeType,
            data: liveParsed.base64Data,
          },
        },
        { text: prompt },
      ],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          samePerson: { type: Type.BOOLEAN },
          isLiveHuman: { type: Type.BOOLEAN },
          matchesPosePrompt: { type: Type.BOOLEAN },
          confidence: { type: Type.INTEGER },
          reasonKh: { type: Type.STRING },
        },
      },
    },
  });

  const text = (response.text ?? '').trim();
  if (!text) throw new Error('EMPTY_AI_RESPONSE');
  const out = JSON.parse(text);
  const confidence = Math.max(0, Math.min(100, Math.round(Number(out.confidence || 0))));
  const verified =
    Boolean(out.samePerson) &&
    Boolean(out.isLiveHuman) &&
    Boolean(out.matchesPosePrompt) &&
    confidence >= 80;
  const reasonKh =
    String(out.reasonKh || '').trim() ||
    (verified
      ? 'ផ្ទៀងផ្ទាត់ទម្រង់មុខជោគជ័យ!'
      : 'ទម្រង់មុខមិនត្រូវគ្នា ឬរូបភាពមិនច្បាស់លាស់! សូមសាកល្បងម្ដងទៀត ឬចូលដោយលេខសម្ងាត់។');
  return { verified, confidence, reasonKh };
}
