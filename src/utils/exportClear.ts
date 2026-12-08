import type { UserSession } from '../types.ts';
import { apiPost } from './api.ts';

export interface ClearAuthHints {
  isAdmin?: boolean;
  canManage?: boolean;
  canTechInspect?: boolean;
  canInspect?: boolean;
  isLibrarian?: boolean;
}

export type ConfirmFn = (message: string, title?: string, danger?: boolean) => Promise<boolean>;
export type NotifyFn = (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;

export async function confirmReplaceOnImport(
  confirmAction: ConfirmFn,
  moduleLabel: string
): Promise<boolean> {
  return confirmAction(
    `ការនាំចូលទិន្នន័យថ្មីនេះ នឹងលុបទិន្នន័យចាស់ដែលមានស្រាប់ចេញពីក្នុងប្រព័ន្ធសម្រាប់មុខងារ «${moduleLabel}» ទាំងអស់ មុននឹងបញ្ចូលទិន្នន័យថ្មី។\n\nតើអ្នកយល់ព្រមបន្តនាំចូលដែរឬទេ?`,
    'បញ្ជាក់ការនាំចូល និងលុបទិន្នន័យចាស់',
    true
  );
}

export async function confirmClearModuleAfterExport(opts: {
  moduleKey: string;
  moduleLabel: string;
  user?: UserSession | null;
  auth?: ClearAuthHints;
  confirmAction: ConfirmFn;
  notify: NotifyFn;
  onCleared?: () => void;
}): Promise<boolean> {
  const { moduleKey, moduleLabel, user, auth, confirmAction, notify, onCleared } = opts;
  const accepted = await confirmAction(
    `បាននាំចេញទិន្នន័យ «${moduleLabel}» រួចរាល់!\n\nតើអ្នកចង់លុបទិន្នន័យចាស់ចេញពីក្នុងប្រព័ន្ធសម្រាប់មុខងារ «${moduleLabel}» ឥឡូវនេះដែរឬទេ?`,
    'លុបទិន្នន័យចាស់ចេញពីប្រព័ន្ធ',
    true
  );
  if (!accepted) return false;

  try {
    const res = await apiPost<{ success: boolean; message?: string }>(
      '/api/system/clear-module-data',
      {
        moduleKey,
        isAdmin: auth?.isAdmin ?? user?.isAdmin ?? false,
        canManage: auth?.canManage ?? true,
        canTechInspect: auth?.canTechInspect ?? user?.canTechInspect ?? false,
        canInspect: auth?.canInspect ?? user?.canInspect ?? false,
        isLibrarian: auth?.isLibrarian ?? false,
      }
    );
    if (res.success) {
      notify(res.message || `បានលុបទិន្នន័យចាស់សម្រាប់ «${moduleLabel}» ចេញពីប្រព័ន្ធរួចរាល់!`, 'success');
      onCleared?.();
      return true;
    }
    notify(res.message || 'មិនអាចលុបទិន្នន័យចាស់បានទេ!', 'error');
    return false;
  } catch (err) {
    notify(err instanceof Error ? err.message : 'មានបញ្ហាក្នុងការលុបទិន្នន័យចាស់!', 'error');
    return false;
  }
}
