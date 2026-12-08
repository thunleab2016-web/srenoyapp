import React, { useEffect, useRef } from 'react';
import {
  createDebouncedSync,
  isSensitiveInputElement,
  pruneExpiredDrafts,
  readDraftRecord,
  removeDraftRecord,
  writeDraftRecord,
} from '../utils/persistentDraftStore';

type FormFieldSnapshot = {
  kind: 'text' | 'checkbox' | 'radio' | 'select';
  value?: string;
  checked?: boolean;
};

type FormBackupPayload = Record<string, FormFieldSnapshot>;

const SEARCH_FILTER_PATTERN = /ស្វែងរក|search|filter|query|ច្រោះ/i;

function isSearchOrFilterControl(el: Element): boolean {
  if (el instanceof HTMLInputElement && el.type.toLowerCase() === 'search') {
    return true;
  }
  const hints = [
    el.getAttribute('name'),
    el.getAttribute('id'),
    el.getAttribute('placeholder'),
    el.getAttribute('aria-label'),
  ];
  return hints.some((h) => Boolean(h && SEARCH_FILTER_PATTERN.test(h)));
}

function isManagedForm(form: HTMLFormElement): boolean {
  if (form.dataset.persistedForm === 'manual') return false;
  if (form.dataset.noPersist === 'true' || form.closest('[data-no-persist="true"]')) {
    return false;
  }
  return true;
}

function getFormKey(root: HTMLElement, form: HTMLFormElement, scopeKey: string): string {
  if (form.dataset.persistKey) {
    return `autoform:${scopeKey}:${form.dataset.persistKey}`;
  }
  if (form.id) {
    return `autoform:${scopeKey}:id:${form.id}`;
  }
  const allForms = Array.from(root.querySelectorAll('form'));
  const idx = Math.max(0, allForms.indexOf(form));
  return `autoform:${scopeKey}:idx:${idx}`;
}

function getControlKey(form: HTMLFormElement, el: HTMLElement, fallbackIdx: number): string {
  const explicit = el.dataset.persistField || el.getAttribute('name') || el.getAttribute('id');
  if (explicit) {
    if (el instanceof HTMLInputElement && el.type.toLowerCase() === 'radio') {
      return `radio:${explicit}:${el.value}`;
    }
    return `field:${explicit}`;
  }
  const tag = el.tagName.toLowerCase();
  const type = el instanceof HTMLInputElement ? el.type.toLowerCase() : tag;
  return `pos:${tag}:${type}:${fallbackIdx}`;
}

function setNativeControlValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  snap: FormFieldSnapshot
): boolean {
  if (el instanceof HTMLInputElement) {
    const type = (el.type || 'text').toLowerCase();
    if (type === 'checkbox' || type === 'radio') {
      const targetChecked = Boolean(snap.checked);
      if (el.checked === targetChecked) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked')?.set;
      if (setter) setter.call(el, targetChecked);
      else el.checked = targetChecked;
      el.dispatchEvent(new Event('click', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    const nextVal = snap.value ?? '';
    if (el.value === nextVal) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (setter) setter.call(el, nextVal);
    else el.value = nextVal;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  if (el instanceof HTMLTextAreaElement) {
    const nextVal = snap.value ?? '';
    if (el.value === nextVal) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    if (setter) setter.call(el, nextVal);
    else el.value = nextVal;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  if (el instanceof HTMLSelectElement) {
    const nextVal = snap.value ?? '';
    if (el.value === nextVal) return false;
    const hasOption = Array.from(el.options).some((opt) => opt.value === nextVal);
    if (!hasOption) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
    if (setter) setter.call(el, nextVal);
    else el.value = nextVal;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  return false;
}

function captureFormSnapshot(form: HTMLFormElement): FormBackupPayload {
  const payload: FormBackupPayload = {};
  const controls = Array.from(form.querySelectorAll('input, textarea, select'));

  controls.forEach((node, idx) => {
    if (!(node instanceof HTMLElement)) return;
    if (isSensitiveInputElement(node) || isSearchOrFilterControl(node)) return;

    const fieldKey = getControlKey(form, node, idx);

    if (node instanceof HTMLInputElement) {
      const type = (node.type || 'text').toLowerCase();
      if (type === 'checkbox') {
        payload[fieldKey] = { kind: 'checkbox', checked: node.checked };
      } else if (type === 'radio') {
        payload[fieldKey] = { kind: 'radio', checked: node.checked };
      } else {
        payload[fieldKey] = { kind: 'text', value: node.value };
      }
    } else if (node instanceof HTMLTextAreaElement) {
      payload[fieldKey] = { kind: 'text', value: node.value };
    } else if (node instanceof HTMLSelectElement) {
      payload[fieldKey] = { kind: 'select', value: node.value };
    }
  });

  return payload;
}

function hasAnyMeaningfulValue(payload: FormBackupPayload): boolean {
  return Object.values(payload).some((entry) => {
    if (entry.kind === 'checkbox' || entry.kind === 'radio') return Boolean(entry.checked);
    return Boolean(entry.value && entry.value.trim().length > 0);
  });
}

interface PersistentStateProviderProps {
  scopeKey: string;
  children: React.ReactNode;
}

/**
 * Global LocalStorage form backup provider:
 * - Listens to all user input/change events across workspace forms
 * - Backs up non-sensitive field values using a debounced sync function (450ms)
 *   + periodic backup interval (5000ms) + synchronous flush on beforeunload/pagehide/visibilitychange
 * - Restores unsaved inputs seamlessly when returning to a tab or reopening the browser
 * - Automatically clears a form's LocalStorage backup upon submission
 */
export function PersistentStateProvider({ scopeKey, children }: PersistentStateProviderProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const scopeRef = useRef(scopeKey);
  const dirtyBuffersRef = useRef<Map<string, FormBackupPayload>>(new Map());
  const restoredFormsRef = useRef<WeakSet<HTMLFormElement>>(new WeakSet());
  const restoringRef = useRef(false);

  scopeRef.current = scopeKey;

  useEffect(() => {
    pruneExpiredDrafts();
  }, []);

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const flushAllDirty = () => {
      if (dirtyBuffersRef.current.size === 0) return;
      dirtyBuffersRef.current.forEach((payload, storageKey) => {
        if (hasAnyMeaningfulValue(payload)) {
          writeDraftRecord(storageKey, payload);
        } else {
          removeDraftRecord(storageKey);
        }
      });
      dirtyBuffersRef.current.clear();
    };

    const debouncedFlush = createDebouncedSync(flushAllDirty, 450, 4000);

    const restoreUnseenForms = () => {
      const forms = Array.from(root.querySelectorAll('form'));
      if (forms.length === 0) return;
      restoringRef.current = true;
      try {
        forms.forEach((form) => {
          if (!isManagedForm(form) || restoredFormsRef.current.has(form)) return;
          restoredFormsRef.current.add(form);

          const key = getFormKey(root, form, scopeRef.current);
          const stored = readDraftRecord<FormBackupPayload>(key);
          if (!stored?.data) return;

          const controls = Array.from(form.querySelectorAll('input, textarea, select'));

          // Detect whether this form was mounted already pre-filled with existing saved record data (Edit/Settings modal)
          const isPrepopulatedEditForm =
            form.dataset.editMode === 'true' ||
            controls.some((node) => {
              if (isSensitiveInputElement(node) || isSearchOrFilterControl(node)) return false;
              if (node instanceof HTMLTextAreaElement) return node.value.trim().length > 0;
              if (node instanceof HTMLInputElement) {
                const t = (node.type || 'text').toLowerCase();
                if (t === 'text' || t === 'email' || t === 'tel' || t === 'url' || t === 'number') {
                  return node.value.trim().length > 0;
                }
              }
              return false;
            });

          // Never overwrite existing saved records when editing!
          if (isPrepopulatedEditForm) return;

          controls.forEach((node, idx) => {
            if (
              !(
                node instanceof HTMLInputElement ||
                node instanceof HTMLTextAreaElement ||
                node instanceof HTMLSelectElement
              )
            ) {
              return;
            }
            if (isSensitiveInputElement(node) || isSearchOrFilterControl(node)) return;
            const fieldKey = getControlKey(form, node, idx);
            // Skip positional fallback keys across app updates so reordered fields never corrupt data
            if (fieldKey.startsWith('pos:')) return;
            const snap = stored.data[fieldKey];
            if (!snap) return;

            // Only restore into empty text controls or unchanged blank Add forms
            if (snap.kind === 'text') {
              if (!snap.value || node.value.trim().length > 0 || snap.value === node.value) return;
            }
            setNativeControlValue(node, snap);
          });
        });
      } finally {
        restoringRef.current = false;
      }
    };

    const handleUserInput = (ev: Event) => {
      if (restoringRef.current) return;
      const target = ev.target;
      if (!(target instanceof HTMLElement)) return;
      const form = target.closest('form');
      if (!form || !root.contains(form) || !isManagedForm(form)) return;
      if (isSensitiveInputElement(target) || isSearchOrFilterControl(target)) return;

      const key = getFormKey(root, form, scopeRef.current);
      const snapshot = captureFormSnapshot(form);
      dirtyBuffersRef.current.set(key, snapshot);
      debouncedFlush();
    };

    const handleFormSubmit = (ev: Event) => {
      const target = ev.target;
      if (!(target instanceof HTMLFormElement) || !root.contains(target)) return;
      if (!isManagedForm(target)) return;
      const key = getFormKey(root, target, scopeRef.current);
      dirtyBuffersRef.current.delete(key);
      removeDraftRecord(key);
    };

    // Initial restore pass for currently mounted forms
    const rafId = window.requestAnimationFrame(restoreUnseenForms);

    // Watch dynamically mounted modals/forms within the workspace
    let pendingRaf: number | null = null;
    const observer = new MutationObserver(() => {
      if (pendingRaf !== null) return;
      pendingRaf = window.requestAnimationFrame(() => {
        pendingRaf = null;
        restoreUnseenForms();
      });
    });
    observer.observe(root, { childList: true, subtree: true });

    // Periodic backup interval (5s) + page-exit synchronous flush
    const periodicTimer = window.setInterval(() => {
      if (dirtyBuffersRef.current.size > 0) {
        debouncedFlush.flush();
      }
    }, 5000);

    const onPageExit = () => {
      debouncedFlush.flush();
      flushAllDirty();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') onPageExit();
    };

    root.addEventListener('input', handleUserInput, true);
    root.addEventListener('change', handleUserInput, true);
    root.addEventListener('submit', handleFormSubmit, true);
    window.addEventListener('beforeunload', onPageExit);
    window.addEventListener('pagehide', onPageExit);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.cancelAnimationFrame(rafId);
      if (pendingRaf !== null) window.cancelAnimationFrame(pendingRaf);
      observer.disconnect();
      window.clearInterval(periodicTimer);
      root.removeEventListener('input', handleUserInput, true);
      root.removeEventListener('change', handleUserInput, true);
      root.removeEventListener('submit', handleFormSubmit, true);
      window.removeEventListener('beforeunload', onPageExit);
      window.removeEventListener('pagehide', onPageExit);
      document.removeEventListener('visibilitychange', onVisibility);
      onPageExit();
    };
  }, [scopeKey]);

  return (
    <div ref={containerRef} className="contents">
      {children}
    </div>
  );
}
