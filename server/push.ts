import fs from 'fs';
import { createRequire } from 'module';
import os from 'os';
import path from 'path';
import type * as WebPushTypes from 'web-push';
import type { Employee } from '../src/types.ts';
import { normalizeName } from './store.ts';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof WebPushTypes;

export interface PushSubscriptionRecord {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userName: string;
  isAdmin: boolean;
  duty: string;
  deviceInfo?: string;
  updatedAt: string;
}

interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

function resolvePushDataDir(): string {
  const bundled = path.resolve(process.cwd(), 'data');
  try {
    if (!fs.existsSync(bundled)) fs.mkdirSync(bundled, { recursive: true });
    const probe = path.join(bundled, `.push-probe-${process.pid}`);
    fs.writeFileSync(probe, 'ok', 'utf-8');
    fs.unlinkSync(probe);
    return bundled;
  } catch {
    const tmpDir = path.join(os.tmpdir(), 'sraenoy-data');
    try {
      fs.mkdirSync(tmpDir, { recursive: true });
    } catch {
      // ignore
    }
    return tmpDir;
  }
}

const PUSH_DATA_DIR = resolvePushDataDir();
const VAPID_FILE = path.join(PUSH_DATA_DIR, 'vapid-keys.json');
const SUBS_FILE = path.join(PUSH_DATA_DIR, 'push-subscriptions.json');

let cachedVapid: VapidConfig | null = null;
let cachedSubs: PushSubscriptionRecord[] | null = null;

function ensureVapid(): VapidConfig {
  if (cachedVapid) return cachedVapid;

  const envPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const envSubj = (process.env.VAPID_SUBJECT || 'mailto:admin@sraenoy.edu.kh').trim();

  if (envPub && envPriv) {
    cachedVapid = { publicKey: envPub, privateKey: envPriv, subject: envSubj };
  } else {
    try {
      if (fs.existsSync(VAPID_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf-8'));
        if (parsed?.publicKey && parsed?.privateKey) {
          cachedVapid = {
            publicKey: String(parsed.publicKey),
            privateKey: String(parsed.privateKey),
            subject: String(parsed.subject || envSubj),
          };
        }
      }
    } catch {
      // fall through to regenerate
    }

    if (!cachedVapid) {
      const keys = webpush.generateVAPIDKeys();
      cachedVapid = {
        publicKey: keys.publicKey,
        privateKey: keys.privateKey,
        subject: envSubj,
      };
      try {
        fs.writeFileSync(VAPID_FILE, JSON.stringify(cachedVapid, null, 2), 'utf-8');
      } catch {
        // non-fatal on read-only fs
      }
    }
  }

  try {
    webpush.setVapidDetails(cachedVapid.subject, cachedVapid.publicKey, cachedVapid.privateKey);
  } catch (err) {
    console.warn('[push] Failed to configure VAPID details:', err);
  }
  return cachedVapid;
}

function loadSubscriptions(): PushSubscriptionRecord[] {
  if (cachedSubs) return cachedSubs;
  try {
    if (fs.existsSync(SUBS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SUBS_FILE, 'utf-8'));
      if (Array.isArray(parsed)) {
        cachedSubs = parsed.filter((s) => s && typeof s.endpoint === 'string' && s.keys?.p256dh && s.keys?.auth);
        return cachedSubs;
      }
    }
  } catch {
    // ignore
  }
  cachedSubs = [];
  return cachedSubs;
}

function persistSubscriptions(subs: PushSubscriptionRecord[]): void {
  cachedSubs = subs;
  try {
    fs.writeFileSync(SUBS_FILE, JSON.stringify(subs, null, 2), 'utf-8');
  } catch {
    // non-fatal
  }
}

export function getVapidPublicKey(): string {
  return ensureVapid().publicKey;
}

export function savePushSubscription(rec: PushSubscriptionRecord): {
  totalForUser: number;
  totalAll: number;
} {
  ensureVapid();
  const subs = [...loadSubscriptions()];
  const idx = subs.findIndex((s) => s.endpoint === rec.endpoint);
  if (idx !== -1) {
    subs[idx] = rec;
  } else {
    subs.push(rec);
  }
  persistSubscriptions(subs);
  const normUser = normalizeName(rec.userName);
  return {
    totalForUser: subs.filter((s) => normalizeName(s.userName) === normUser).length,
    totalAll: subs.length,
  };
}

export function removePushSubscription(endpoint: string): boolean {
  const subs = loadSubscriptions();
  const next = subs.filter((s) => s.endpoint !== endpoint);
  if (next.length === subs.length) return false;
  persistSubscriptions(next);
  return true;
}

export function getPushSubscriptionCountForUser(userName: string): number {
  const normUser = normalizeName(userName);
  return loadSubscriptions().filter((s) => normalizeName(s.userName) === normUser).length;
}

function isLeadershipMember(sub: PushSubscriptionRecord, staffList?: Employee[]): boolean {
  const normU = normalizeName(sub.userName);
  if (normU === 'Admin' || normU.toLowerCase() === 'admin') return true;
  if (normU.replace(/\s+/g, '') === 'ធន់លាប') return true;
  if (String(sub.duty || '').includes('នាយក')) return true;
  if (staffList && staffList.length > 0) {
    const emp = staffList.find((e) => normalizeName(e.nameKh) === normU);
    if (emp && String(emp.duty || '').includes('នាយក')) return true;
  }
  return false;
}

async function deliverToSubs(
  targets: PushSubscriptionRecord[],
  payload: { title: string; body: string; tag?: string; type?: string; url?: string }
): Promise<{ sent: number; failed: number }> {
  if (targets.length === 0) return { sent: 0, failed: 0 };
  ensureVapid();
  const serialized = JSON.stringify({
    title: payload.title || 'វិទ្យាល័យ ស្រែណូយ',
    body: payload.body || '',
    tag: payload.tag || `sraenoy-${Date.now()}`,
    type: payload.type || 'INFO',
    url: payload.url || '/',
  });

  let sent = 0;
  let failed = 0;
  const expiredEndpoints = new Set<string>();

  await Promise.all(
    targets.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: sub.keys,
          },
          serialized,
          { TTL: 86400, urgency: 'high' }
        );
        sent++;
      } catch (err: any) {
        failed++;
        const code = err?.statusCode || err?.status;
        if (code === 404 || code === 410) {
          expiredEndpoints.add(sub.endpoint);
        }
      }
    })
  );

  if (expiredEndpoints.size > 0) {
    const remaining = loadSubscriptions().filter((s) => !expiredEndpoints.has(s.endpoint));
    persistSubscriptions(remaining);
  }
  return { sent, failed };
}

export async function sendWebPushToRecipients(opts: {
  targetUser: string;
  title: string;
  body: string;
  tag?: string;
  type?: string;
  url?: string;
  staffList?: Employee[];
}): Promise<{ sent: number; failed: number }> {
  const subs = loadSubscriptions();
  if (subs.length === 0) return { sent: 0, failed: 0 };

  const target = String(opts.targetUser || 'ALL').trim();
  const normTarget = normalizeName(target);

  const matched = subs.filter((sub) => {
    if (target === 'ALL') return true;
    if (target === 'ADMIN' || target === 'ADMINS') {
      return sub.isAdmin || normalizeName(sub.userName) === 'Admin';
    }
    if (target === 'LEADERSHIP') return isLeadershipMember(sub, opts.staffList);
    return normalizeName(sub.userName) === normTarget;
  });

  return deliverToSubs(matched, {
    title: opts.title,
    body: opts.body,
    tag: opts.tag,
    type: opts.type,
    url: opts.url,
  });
}

export async function sendWebPushToUser(opts: {
  userName: string;
  title: string;
  body: string;
  tag?: string;
  type?: string;
  url?: string;
}): Promise<{ sent: number; failed: number }> {
  const normU = normalizeName(opts.userName);
  const matched = loadSubscriptions().filter((s) => normalizeName(s.userName) === normU);
  return deliverToSubs(matched, opts);
}
