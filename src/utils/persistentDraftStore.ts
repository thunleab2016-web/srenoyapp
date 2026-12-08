import { useCallback, useEffect, useRef, useState } from 'react';

export const DRAFT_STORAGE_PREFIX = 'sraenoy_draft_v1:';
const DRAFT_SCHEMA_VERSION = 1;
const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_ENTRY_CHARS = 180_000; // ~180 KB safety cap per LocalStorage draft
const MAX_BASE64_INLINE_CHARS = 4096;

interface StoredEnvelope<T> {
  v: number;
  updatedAt: number;
  expiresAt: number;
  data: T;
}

export interface DebouncedSync<TArgs extends unknown[]> {
  (...args: TArgs): void;
  flush: () => void;
  cancel: () => void;
  isPending: () => boolean;
}

/**
 * Creates a debounced sync function with a maxWait periodic backup ceiling,
 * plus `.flush()` for immediate synchronous persistence on pagehide/beforeunload.
 */
export function createDebouncedSync<TArgs extends unknown[]>(
  fn: (...args: TArgs) => void,
  delayMs = 400,
  maxWaitMs = 4000
): DebouncedSync<TArgs> {
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let maxWaitTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingArgs: TArgs | null = null;

  const clearTimers = () => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (maxWaitTimer !== null) {
      clearTimeout(maxWaitTimer);
      maxWaitTimer = null;
    }
  };

  const invoke = () => {
    if (pendingArgs === null) return;
    const args = pendingArgs;
    pendingArgs = null;
    clearTimers();
    fn(...args);
  };

  const debounced = ((...args: TArgs) => {
    pendingArgs = args;
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(invoke, delayMs);

    if (maxWaitMs > 0 && maxWaitTimer === null) {
      maxWaitTimer = setTimeout(invoke, Math.max(delayMs, maxWaitMs));
    }
  }) as DebouncedSync<TArgs>;

  debounced.flush = () => {
    invoke();
  };

  debounced.cancel = () => {
    pendingArgs = null;
    clearTimers();
  };

  debounced.isPending = () => pendingArgs !== null;

  return debounced;
}

const SENSITIVE_NAME_PATTERN =
  /pass(word|code)?|pin|secret|token|api[-_]?key|master[-_]?pass|otp|credential|auth|signature/i;

export function isSensitiveFieldName(name: string | null | undefined): boolean {
  if (!name) return false;
  return SENSITIVE_NAME_PATTERN.test(name);
}

export function isSensitiveInputElement(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return true;
  if (el.dataset.noPersist === 'true' || el.closest('[data-no-persist="true"]')) {
    return true;
  }

  if (el instanceof HTMLInputElement) {
    const type = (el.type || 'text').toLowerCase();
    if (
      type === 'password' ||
      type === 'file' ||
      type === 'hidden' ||
      type === 'submit' ||
      type === 'button' ||
      type === 'reset' ||
      type === 'image'
    ) {
      return true;
    }
    if (el.readOnly || el.disabled) return true;
    const ac = (el.autocomplete || '').toLowerCase();
    if (ac.includes('password') || ac.includes('cc-') || ac.includes('one-time-code')) {
      return true;
    }
  } else if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    if (el.disabled) return true;
    if (el instanceof HTMLTextAreaElement && el.readOnly) return true;
  } else {
    return true;
  }

  const attrs = [
    el.getAttribute('name'),
    el.getAttribute('id'),
    el.getAttribute('aria-label'),
    el.getAttribute('data-field'),
    el.getAttribute('placeholder'),
  ];
  return attrs.some((v) => isSensitiveFieldName(v));
}

/**
 * Recursively strips sensitive keys and oversized inline base64 blobs
 * before writing any draft snapshot to LocalStorage.
 */
export function sanitizeDraftValue<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (value.startsWith('data:') && value.length > MAX_BASE64_INLINE_CHARS) {
      return '' as unknown as T;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeDraftValue(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveFieldName(k)) continue;
      out[k] = sanitizeDraftValue(v);
    }
    return out as T;
  }
  return value;
}

function fullKey(key: string): string {
  return key.startsWith(DRAFT_STORAGE_PREFIX) ? key : `${DRAFT_STORAGE_PREFIX}${key}`;
}

function getLocalStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function pruneExpiredDrafts(): void {
  const ls = getLocalStorage();
  if (!ls) return;
  const now = Date.now();
  const keysToRemove: string[] = [];
  try {
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (!k || !k.startsWith(DRAFT_STORAGE_PREFIX)) continue;
      const raw = ls.getItem(k);
      if (!raw) {
        keysToRemove.push(k);
        continue;
      }
      try {
        const parsed = JSON.parse(raw) as Partial<StoredEnvelope<unknown>>;
        if (
          parsed.v !== DRAFT_SCHEMA_VERSION ||
          (typeof parsed.expiresAt === 'number' && parsed.expiresAt < now)
        ) {
          keysToRemove.push(k);
        }
      } catch {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => ls.removeItem(k));
  } catch {
    // Ignore storage enumeration errors
  }
}

function evictOldestDrafts(count = 5): void {
  const ls = getLocalStorage();
  if (!ls) return;
  const entries: Array<{ key: string; updatedAt: number }> = [];
  try {
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (!k || !k.startsWith(DRAFT_STORAGE_PREFIX)) continue;
      const raw = ls.getItem(k);
      let updatedAt = 0;
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as Partial<StoredEnvelope<unknown>>;
          updatedAt = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0;
        } catch {
          updatedAt = 0;
        }
      }
      entries.push({ key: k, updatedAt });
    }
    entries.sort((a, b) => a.updatedAt - b.updatedAt);
    entries.slice(0, count).forEach((e) => ls.removeItem(e.key));
  } catch {
    // Ignore eviction errors
  }
}

export function readDraftRecord<T>(key: string): { data: T; updatedAt: number } | null {
  const ls = getLocalStorage();
  if (!ls) return null;
  const storageKey = fullKey(key);
  try {
    const raw = ls.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredEnvelope<T>>;
    if (parsed.v !== DRAFT_SCHEMA_VERSION || parsed.data === undefined) {
      ls.removeItem(storageKey);
      return null;
    }
    if (typeof parsed.expiresAt === 'number' && parsed.expiresAt < Date.now()) {
      ls.removeItem(storageKey);
      return null;
    }
    return {
      data: parsed.data,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function writeDraftRecord<T>(
  key: string,
  value: T,
  ttlMs: number = DEFAULT_TTL_MS
): boolean {
  const ls = getLocalStorage();
  if (!ls) return false;
  const storageKey = fullKey(key);
  const sanitized = sanitizeDraftValue(value);
  const now = Date.now();
  const envelope: StoredEnvelope<T> = {
    v: DRAFT_SCHEMA_VERSION,
    updatedAt: now,
    expiresAt: now + ttlMs,
    data: sanitized,
  };

  let serialized = '';
  try {
    serialized = JSON.stringify(envelope);
  } catch {
    return false;
  }

  if (serialized.length > MAX_ENTRY_CHARS) {
    return false;
  }

  try {
    ls.setItem(storageKey, serialized);
    return true;
  } catch {
    // Attempt quota recovery by pruning expired + oldest draft entries, then retry once
    pruneExpiredDrafts();
    evictOldestDrafts(6);
    try {
      ls.setItem(storageKey, serialized);
      return true;
    } catch {
      return false;
    }
  }
}

export function removeDraftRecord(key: string): void {
  const ls = getLocalStorage();
  if (!ls) return;
  try {
    ls.removeItem(fullKey(key));
  } catch {
    // Ignore storage error
  }
}

export interface PersistedStateOptions<T> {
  delayMs?: number;
  maxWaitMs?: number;
  ttlMs?: number;
  enabled?: boolean;
  validate?: (raw: unknown) => raw is T;
}

/**
 * React hook for persistent LocalStorage state with debounced sync,
 * periodic maxWait flush, cross-tab synchronization, and guaranteed
 * pagehide/beforeunload/visibilitychange persistence.
 */
export function usePersistedState<T>(
  key: string,
  initialValue: T | (() => T),
  options?: PersistedStateOptions<T>
): [T, React.Dispatch<React.SetStateAction<T>>, { flush: () => void; clear: () => void }] {
  const delayMs = options?.delayMs ?? 300;
  const maxWaitMs = options?.maxWaitMs ?? 3000;
  const ttlMs = options?.ttlMs ?? DEFAULT_TTL_MS;
  const enabled = options?.enabled ?? true;
  const validate = options?.validate;

  const resolveInitial = useCallback((): T => {
    return typeof initialValue === 'function' ? (initialValue as () => T)() : initialValue;
  }, [initialValue]);

  const readForKey = useCallback(
    (targetKey: string): T => {
      if (!enabled || !targetKey) return resolveInitial();
      const stored = readDraftRecord<T>(targetKey);
      if (stored && (!validate || validate(stored.data))) {
        return stored.data;
      }
      return resolveInitial();
    },
    [enabled, resolveInitial, validate]
  );

  const [state, setState] = useState<T>(() => readForKey(key));
  const keyRef = useRef(key);
  const enabledRef = useRef(enabled);
  const ttlRef = useRef(ttlMs);
  const initializedKeyRef = useRef(key);
  const latestStateRef = useRef<T>(state);

  enabledRef.current = enabled;
  ttlRef.current = ttlMs;
  latestStateRef.current = state;

  const debouncedWriteRef = useRef<DebouncedSync<[string, T]> | null>(null);
  if (!debouncedWriteRef.current) {
    debouncedWriteRef.current = createDebouncedSync(
      (k: string, val: T) => {
        if (!enabledRef.current || !k) return;
        writeDraftRecord(k, val, ttlRef.current);
      },
      delayMs,
      maxWaitMs
    );
  }

  // Re-hydrate if key changes (e.g., user login/switch or academic year change)
  useEffect(() => {
    if (keyRef.current === key) return;
    debouncedWriteRef.current?.flush();
    keyRef.current = key;
    initializedKeyRef.current = key;
    setState(readForKey(key));
  }, [key, readForKey]);

  // Queue debounced write on state updates (skip the initial hydration render)
  const didMountRef = useRef(false);
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    if (!enabled || !key) return;
    if (initializedKeyRef.current !== key) {
      initializedKeyRef.current = key;
      return;
    }
    debouncedWriteRef.current?.(key, state);
  }, [key, state, enabled]);

  // Guarantee synchronous flush on page close, navigation, tab hide, or unmount
  useEffect(() => {
    const flushNow = () => {
      debouncedWriteRef.current?.flush();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('beforeunload', flushNow);
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('beforeunload', flushNow);
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisibility);
      flushNow();
    };
  }, []);

  // Cross-tab LocalStorage sync
  useEffect(() => {
    if (!enabled || !key) return;
    const targetFullKey = fullKey(key);
    const onStorage = (ev: StorageEvent) => {
      if (ev.key !== targetFullKey || ev.newValue === null) return;
      const stored = readDraftRecord<T>(key);
      if (stored && (!validate || validate(stored.data))) {
        setState(stored.data);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [key, enabled, validate]);

  const flush = useCallback(() => {
    debouncedWriteRef.current?.flush();
  }, []);

  const clear = useCallback(() => {
    debouncedWriteRef.current?.cancel();
    if (keyRef.current) {
      removeDraftRecord(keyRef.current);
    }
    const fresh = resolveInitial();
    latestStateRef.current = fresh;
    setState(fresh);
  }, [resolveInitial]);

  return [state, setState, { flush, clear }];
}

export interface PersistedDraftOptions {
  delayMs?: number;
  maxWaitMs?: number;
  ttlMs?: number;
  enabled?: boolean;
  /** Periodic backup interval while dirty (ms). Defaults to 4500ms. */
  periodicBackupMs?: number;
}

/**
 * React hook for form draft persistence backed by LocalStorage with:
 * - Debounced sync on every keystroke (`delayMs`, default 350ms)
 * - Periodic backup ceiling (`maxWaitMs` / `periodicBackupMs`)
 * - Immediate synchronous flush on `beforeunload`, `pagehide`, `visibilitychange`, and unmount
 * - Clean `clearDraft()` helper to erase LocalStorage backup on successful form submission
 */
export function usePersistedDraft<T extends Record<string, unknown>>(
  draftKey: string,
  defaultDraft: T | (() => T),
  options?: PersistedDraftOptions
) {
  const delayMs = options?.delayMs ?? 350;
  const maxWaitMs = options?.maxWaitMs ?? 3500;
  const ttlMs = options?.ttlMs ?? DEFAULT_TTL_MS;
  const enabled = options?.enabled ?? true;
  const periodicBackupMs = options?.periodicBackupMs ?? 4500;

  const defaultDraftRef = useRef(defaultDraft);
  defaultDraftRef.current = defaultDraft;

  const getDefaults = useCallback((): T => {
    const d = defaultDraftRef.current;
    return typeof d === 'function' ? (d as () => T)() : { ...d };
  }, []);

  const storageKey = draftKey ? `form:${draftKey}` : '';

  const loadInitial = useCallback(
    (k: string): { value: T; restored: boolean } => {
      const defaults = getDefaults();
      if (!enabled || !k) return { value: defaults, restored: false };
      const stored = readDraftRecord<Partial<T>>(k);
      if (stored && stored.data && typeof stored.data === 'object' && !Array.isArray(stored.data)) {
        return { value: { ...defaults, ...stored.data }, restored: true };
      }
      return { value: defaults, restored: false };
    },
    [enabled, getDefaults]
  );

  const initialRef = useRef<{ value: T; restored: boolean } | null>(null);
  if (initialRef.current === null) {
    initialRef.current = loadInitial(storageKey);
  }

  const [draft, setDraftState] = useState<T>(initialRef.current.value);
  const [restoredFromDraft, setRestoredFromDraft] = useState<boolean>(initialRef.current.restored);

  const dirtyRef = useRef(false);
  const latestDraftRef = useRef<T>(draft);
  const keyRef = useRef(storageKey);
  const enabledRef = useRef(enabled);
  const ttlRef = useRef(ttlMs);

  latestDraftRef.current = draft;
  enabledRef.current = enabled;
  ttlRef.current = ttlMs;

  const writeNow = useCallback((k: string, data: T) => {
    if (!enabledRef.current || !k) return;
    writeDraftRecord(k, data, ttlRef.current);
    dirtyRef.current = false;
  }, []);

  const debouncedSyncRef = useRef<DebouncedSync<[string, T]> | null>(null);
  if (!debouncedSyncRef.current) {
    debouncedSyncRef.current = createDebouncedSync(writeNow, delayMs, maxWaitMs);
  }

  // Re-hydrate if draftKey changes
  useEffect(() => {
    if (keyRef.current === storageKey) return;
    if (dirtyRef.current && keyRef.current) {
      debouncedSyncRef.current?.flush();
    }
    keyRef.current = storageKey;
    const loaded = loadInitial(storageKey);
    dirtyRef.current = false;
    setDraftState(loaded.value);
    setRestoredFromDraft(loaded.restored);
  }, [storageKey, loadInitial]);

  // Periodic backup interval & page-leave synchronous flush
  useEffect(() => {
    const flushIfDirty = () => {
      if (debouncedSyncRef.current?.isPending()) {
        debouncedSyncRef.current.flush();
      } else if (dirtyRef.current && keyRef.current && enabledRef.current) {
        writeNow(keyRef.current, latestDraftRef.current);
      }
    };

    const interval = setInterval(flushIfDirty, periodicBackupMs);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushIfDirty();
    };

    window.addEventListener('beforeunload', flushIfDirty);
    window.addEventListener('pagehide', flushIfDirty);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      clearInterval(interval);
      window.removeEventListener('beforeunload', flushIfDirty);
      window.removeEventListener('pagehide', flushIfDirty);
      document.removeEventListener('visibilitychange', onVisibility);
      flushIfDirty();
    };
  }, [periodicBackupMs, writeNow]);

  const setDraft = useCallback((updater: T | ((prev: T) => T)) => {
    setDraftState((prev) => {
      const next = typeof updater === 'function' ? (updater as (p: T) => T)(prev) : updater;
      latestDraftRef.current = next;
      if (enabledRef.current && keyRef.current) {
        dirtyRef.current = true;
        debouncedSyncRef.current?.(keyRef.current, next);
      }
      return next;
    });
  }, []);

  const updateField = useCallback(<K extends keyof T>(field: K, value: T[K]) => {
    setDraft((prev) => (prev[field] === value ? prev : { ...prev, [field]: value }));
  }, [setDraft]);

  const clearDraft = useCallback(
    (overrides?: Partial<T>) => {
      debouncedSyncRef.current?.cancel();
      dirtyRef.current = false;
      if (keyRef.current) {
        removeDraftRecord(keyRef.current);
      }
      const next = { ...getDefaults(), ...(overrides || {}) };
      latestDraftRef.current = next;
      setDraftState(next);
      setRestoredFromDraft(false);
    },
    [getDefaults]
  );

  const flushDraft = useCallback(() => {
    if (debouncedSyncRef.current?.isPending()) {
      debouncedSyncRef.current.flush();
    } else if (dirtyRef.current && keyRef.current && enabledRef.current) {
      writeNow(keyRef.current, latestDraftRef.current);
    }
  }, [writeNow]);

  return {
    draft,
    setDraft,
    updateField,
    clearDraft,
    flushDraft,
    restoredFromDraft,
  };
}
