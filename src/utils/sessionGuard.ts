let timedSuspendUntilMs = 0;
const activeGuards = new Map<symbol, number>();

function pruneExpiredGuards(now: number): void {
  for (const [token, expiresAt] of activeGuards.entries()) {
    if (expiresAt <= now) {
      activeGuards.delete(token);
    }
  }
}

export function beginAutoLogoutGuard(durationMs = 45_000): () => void {
  const token = Symbol('auto-logout-guard');
  const safeDuration = Math.max(1_000, durationMs);
  activeGuards.set(token, Date.now() + safeDuration);
  let released = false;
  return (tailMs = 450) => {
    if (released) return;
    released = true;
    activeGuards.delete(token);
    if (tailMs > 0) {
      const next = Date.now() + tailMs;
      if (next > timedSuspendUntilMs) {
        timedSuspendUntilMs = next;
      }
    }
  };
}

export function suspendAutoLogout(durationMs = 45_000): void {
  const next = Date.now() + Math.max(0, durationMs);
  if (next > timedSuspendUntilMs) {
    timedSuspendUntilMs = next;
  }
}

export function clearAutoLogoutSuspension(tailMs = 450): void {
  if (tailMs <= 0) {
    timedSuspendUntilMs = 0;
    activeGuards.clear();
    return;
  }
  const next = Date.now() + tailMs;
  if (timedSuspendUntilMs > next || timedSuspendUntilMs === 0) {
    timedSuspendUntilMs = next;
  }
}

export function settleTimedSuspensionOnReturn(tailMs = 350): void {
  const now = Date.now();
  if (timedSuspendUntilMs > now + tailMs) {
    timedSuspendUntilMs = now + tailMs;
  }
}

export function isAutoLogoutSuspended(): boolean {
  const now = Date.now();
  if (now < timedSuspendUntilMs) return true;
  if (activeGuards.size > 0) {
    pruneExpiredGuards(now);
    return activeGuards.size > 0;
  }
  return false;
}

export async function withAutoLogoutSuspended<T>(
  fn: () => Promise<T>,
  durationMs = 60_000
): Promise<T> {
  const release = beginAutoLogoutGuard(durationMs);
  try {
    return await fn();
  } finally {
    release();
  }
}
