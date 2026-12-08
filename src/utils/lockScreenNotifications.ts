import type { UserSession } from '../types.ts';
import { apiGet, apiPost } from './api.ts';
import { getDeviceSummary } from './khmer.ts';

const PUSH_PREF_KEY = 'sraenoy_v6_lockscreen_push_enabled';

export interface LockScreenPushStatus {
  supported: boolean;
  pushSupported: boolean;
  permission: NotificationPermission | 'unsupported';
  enabled: boolean;
  subscribedToPush: boolean;
  isIOS: boolean;
  isStandalone: boolean;
  needsIOSInstall: boolean;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isLockScreenPrefEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(PUSH_PREF_KEY) !== 'false';
  } catch {
    return true;
  }
}

function setLockScreenPref(enabled: boolean): void {
  try {
    window.localStorage.setItem(PUSH_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore
  }
}

export async function registerAppServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    return reg;
  } catch {
    return null;
  }
}

export async function getLockScreenPushStatus(): Promise<LockScreenPushStatus> {
  const isBrowser = typeof window !== 'undefined';
  const ua = isBrowser ? window.navigator.userAgent.toLowerCase() : '';
  const isIOS = /iphone|ipad|ipod/.test(ua);
  const isStandalone = isBrowser
    ? window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    : false;
  const supported = isBrowser && 'Notification' in window;
  const pushSupported = isBrowser && 'serviceWorker' in navigator && 'PushManager' in window;
  const permission: NotificationPermission | 'unsupported' = supported
    ? Notification.permission
    : 'unsupported';

  let subscribedToPush = false;
  if (pushSupported && permission === 'granted') {
    try {
      const reg = await navigator.serviceWorker.getRegistration('/');
      const sub = await reg?.pushManager.getSubscription();
      subscribedToPush = Boolean(sub);
    } catch {
      subscribedToPush = false;
    }
  }

  const prefEnabled = isLockScreenPrefEnabled();
  const enabled = permission === 'granted' && prefEnabled;

  return {
    supported,
    pushSupported,
    permission,
    enabled,
    subscribedToPush,
    isIOS,
    isStandalone,
    needsIOSInstall: isIOS && !isStandalone,
  };
}

export async function syncExistingPushSubscription(user: UserSession): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted' || !isLockScreenPrefEnabled()) return false;
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false;

  try {
    const reg = (await navigator.serviceWorker.getRegistration('/')) || (await registerAppServiceWorker());
    if (!reg) return false;
    await navigator.serviceWorker.ready;

    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const keyRes = await apiGet<{ success: boolean; publicKey?: string }>('/api/push/vapid-public-key');
      if (keyRes.success && keyRes.publicKey) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(keyRes.publicKey) as BufferSource,
        });
      }
    }

    if (sub) {
      const json = sub.toJSON();
      if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
        const { deviceInfo } = getDeviceSummary();
        await apiPost('/api/push/subscribe', {
          userName: user.nameKh,
          isAdmin: user.isAdmin,
          duty: user.duty || '',
          deviceInfo,
          subscription: {
            endpoint: json.endpoint,
            keys: {
              p256dh: json.keys.p256dh,
              auth: json.keys.auth,
            },
          },
        });
        return true;
      }
    }
  } catch {
    // Non-fatal fallback: local OS notifications will still fire while tab/SW runs
  }
  return false;
}

export async function enableLockScreenNotifications(user: UserSession): Promise<{
  success: boolean;
  pushSubscribed: boolean;
  message: string;
}> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return {
      success: false,
      pushSubscribed: false,
      message: 'Browser នេះមិនគាំទ្រការជូនដំណឹងលើប្រព័ន្ធ (Lock Screen) ទេ។ សូមប្រើ Chrome, Edge ឬ Safari (Add to Home Screen)។',
    };
  }

  let perm = Notification.permission;
  if (perm === 'default') {
    try {
      perm = await Notification.requestPermission();
    } catch {
      return {
        success: false,
        pushSubscribed: false,
        message: 'មិនអាចស្នើសុំសិទ្ធិជូនដំណឹងបានទេ។ សូមបើក Notification ក្នុងការកំណត់ Browser។',
      };
    }
  }

  if (perm !== 'granted') {
    return {
      success: false,
      pushSubscribed: false,
      message: 'ការជូនដំណឹងត្រូវបានបិទក្នុង Browser! សូមចុចរូបសោ 🔒 លើ Address Bar ហើយបើក Notifications → Allow។',
    };
  }

  setLockScreenPref(true);
  const pushSubscribed = await syncExistingPushSubscription(user);

  // Show an immediate confirmation notification so user knows OS/Lock Screen permission is active
  await showLocalLockScreenNotification({
    title: 'វិទ្យាល័យ ស្រែណូយ — បើកជូនដំណឹងរួចរាល់',
    body: pushSubscribed
      ? 'អ្នកនឹងទទួលបានសារជូនដំណឹងភ្លាមៗ ទោះបីទូរស័ព្ទ ឬកុំព្យូទ័រកំពុង Lock Screen ក៏ដោយ។'
      : 'បានបើកការជូនដំណឹងប្រព័ន្ធរួចរាល់ (ដំណើរការពេលបើក Browser ឬ Lock Screen)។',
    tag: 'sraenoy-push-enabled',
  });

  return {
    success: true,
    pushSubscribed,
    message: pushSubscribed
      ? 'បានបើកការជូនដំណឹង Lock Screen (Web Push) ជោគជ័យ!'
      : 'បានបើកការជូនដំណឹងប្រព័ន្ធជោគជ័យ!',
  };
}

export async function disableLockScreenNotifications(): Promise<void> {
  setLockScreenPref(false);
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      const endpoint = sub.endpoint;
      await sub.unsubscribe().catch(() => {});
      await apiPost('/api/push/unsubscribe', { endpoint }).catch(() => {});
    }
  } catch {
    // ignore
  }
}

export async function showLocalLockScreenNotification(payload: {
  title: string;
  body: string;
  tag?: string;
  type?: string;
  url?: string;
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted' || !isLockScreenPrefEnabled()) return false;

  const options: NotificationOptions & {
    renotify?: boolean;
    vibrate?: number[];
  } = {
    body: payload.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: payload.tag || `sraenoy-local-${Date.now()}`,
    renotify: true,
    requireInteraction: true,
    silent: false,
    vibrate: [250, 120, 250, 120, 300],
    data: {
      url: payload.url || '/',
      type: payload.type || 'INFO',
    },
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration('/');
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(payload.title, options);
        return true;
      }
    }
    const n = new Notification(payload.title, options);
    n.onclick = () => {
      window.focus();
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

export async function sendTestLockScreenNotification(
  user: UserSession,
  delaySeconds = 5
): Promise<{ success: boolean; viaPush: boolean; message: string }> {
  const status = await getLockScreenPushStatus();
  if (!status.enabled) {
    const enabled = await enableLockScreenNotifications(user);
    if (!enabled.success) {
      return { success: false, viaPush: false, message: enabled.message };
    }
  }

  try {
    const res = await apiPost<{ success: boolean; sent?: number; message?: string }>('/api/push/test', {
      userName: user.nameKh,
      delaySeconds,
    });
    if (res.success && (res.sent ?? 0) > 0) {
      return {
        success: true,
        viaPush: true,
        message:
          delaySeconds > 0
            ? `នឹងផ្ញើសារជូនដំណឹងសាកល្បងក្នុង ${delaySeconds} វិនាទី — អ្នកអាចចាក់សោអេក្រង់ (Lock Screen) ឥឡូវនេះដើម្បីសាកល្បង!`
            : 'បានផ្ញើសារជូនដំណឹងសាកល្បងជោគជ័យ!',
      };
    }
  } catch {
    // fallback to delayed local SW notification
  }

  setTimeout(() => {
    showLocalLockScreenNotification({
      title: '🔔 សាកល្បងជូនដំណឹង Lock Screen — វិទ្យាល័យ ស្រែណូយ',
      body: `សួស្ដី ${user.nameKh}! ប្រព័ន្ធជូនដំណឹងពេល Lock Screen កំពុងដំណើរការល្អប្រសើរ។`,
      tag: `sraenoy-test-${Date.now()}`,
    });
  }, Math.max(0, delaySeconds) * 1000);

  return {
    success: true,
    viaPush: false,
    message:
      delaySeconds > 0
        ? `នឹងបង្ហាញការជូនដំណឹងសាកល្បងក្នុង ${delaySeconds} វិនាទី — សូមសាកចាក់សោអេក្រង់ (Lock Screen) ឥឡូវនេះ!`
        : 'បានផ្ញើការជូនដំណឹងសាកល្បងជោគជ័យ!',
  };
}
