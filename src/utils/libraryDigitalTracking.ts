import { getStoredAcademicYear } from './academicYear.ts';

export interface DigitalVisitPayload {
  kind: 'portal_open' | 'portal_link' | 'digital_item';
  targetId: string;
  targetName: string;
  targetUrl?: string;
  visitorName?: string;
  visitorType?: 'STUDENT' | 'STAFF' | 'GUEST' | 'PUBLIC_QR';
  className?: string;
  source?: 'QR_STEP1' | 'STUDENT_WORKSPACE' | 'STAFF_VIEW' | 'LIBRARIAN_VIEW';
}

export function trackDigitalLibraryVisit(payload: DigitalVisitPayload): Promise<void> {
  try {
    const academicYear = getStoredAcademicYear();
    return fetch('/api/library/digital-visit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(academicYear ? { 'x-academic-year': academicYear } : {}),
      },
      body: JSON.stringify(payload),
      keepalive: true,
    })
      .then(() => undefined)
      .catch(() => undefined);
  } catch {
    return Promise.resolve();
  }
}

export function getTodayIsoLocal(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeBorrowedDays(borrowedAt?: string): number {
  if (!borrowedAt) return 0;
  const clean = String(borrowedAt).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return 0;
  const startMs = new Date(`${clean}T00:00:00`).getTime();
  const todayMs = new Date(`${getTodayIsoLocal()}T00:00:00`).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(todayMs)) return 0;
  const diff = Math.round((todayMs - startMs) / (1000 * 60 * 60 * 24));
  return Math.max(0, diff);
}

export function computeOverdueDays(dueDate?: string): number {
  if (!dueDate) return 0;
  const clean = String(dueDate).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return 0;
  const dueMs = new Date(`${clean}T00:00:00`).getTime();
  const todayMs = new Date(`${getTodayIsoLocal()}T00:00:00`).getTime();
  if (Number.isNaN(dueMs) || Number.isNaN(todayMs)) return 0;
  const diff = Math.round((todayMs - dueMs) / (1000 * 60 * 60 * 24));
  return diff > 0 ? diff : 0;
}
