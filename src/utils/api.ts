import { getFirebaseIdToken } from '../lib/firebase.ts';
import { getStoredAcademicYear } from './academicYear.ts';

let currentApiActorName = '';
let currentApiSessionToken = '';

export function setApiActorName(name: string): void {
  currentApiActorName = String(name || '').trim().slice(0, 120);
}

export function setApiSessionToken(token: string | null | undefined): void {
  currentApiSessionToken = String(token || '').trim();
}

function resolveApiActorName(): string {
  return currentApiActorName;
}

async function buildAuthHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'X-Academic-Year': getStoredAcademicYear(),
    ...(extra || {}),
  };
  const actor = resolveApiActorName();
  if (actor) {
    headers['X-Actor-Name'] = encodeURIComponent(actor);
  }
  if (currentApiSessionToken) {
    headers['X-App-Session'] = currentApiSessionToken;
  }
  try {
    const token = await getFirebaseIdToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Non-fatal: continue without Bearer token for public/local routes
  }
  return headers;
}

async function parseJsonSafe<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      if (!res.ok) {
        throw new Error(`មានបញ្ហាការតភ្ជាប់ម៉ាស៊ីនមេ (HTTP ${res.status})`);
      }
      throw new Error('ទម្រង់ទិន្នន័យឆ្លើយតបពីម៉ាស៊ីនមេមិនត្រឹមត្រូវ!');
    }
  }
  if (!res.ok && data?.success === undefined) {
    throw new Error(data?.message || `HTTP ${res.status}`);
  }
  return (data ?? { success: res.ok }) as T;
}

export async function apiGet<T>(url: string): Promise<T> {
  const headers = await buildAuthHeaders();
  const res = await fetch(url, { cache: 'no-store', credentials: 'same-origin', headers });
  return parseJsonSafe<T>(res);
}

export async function apiPost<T>(url: string, body: unknown): Promise<T> {
  const headers = await buildAuthHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch(url, {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify(body),
  });
  return parseJsonSafe<T>(res);
}

export async function apiDelete<T>(url: string): Promise<T> {
  const headers = await buildAuthHeaders();
  const res = await fetch(url, {
    method: 'DELETE',
    cache: 'no-store',
    credentials: 'same-origin',
    headers,
  });
  return parseJsonSafe<T>(res);
}
