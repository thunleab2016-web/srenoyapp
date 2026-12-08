import {
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
} from '@simplewebauthn/browser';
import type { BiometricKind } from '../types.ts';

const LAST_BIOMETRIC_USER_KEY = 'sraenoy_v6_last_bio_user';

export interface BiometricEnvironmentInfo {
  isIOS: boolean;
  isAndroid: boolean;
  isMobile: boolean;
  isStandalonePwa: boolean;
  isEmbeddedIframe: boolean;
  webAuthnSupported: boolean;
  platformBiometricAvailable: boolean;
  cameraSupported: boolean;
}

export function detectMobilePlatform(): {
  isIOS: boolean;
  isAndroid: boolean;
  isMobile: boolean;
  isStandalonePwa: boolean;
  isEmbeddedIframe: boolean;
} {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      isIOS: false,
      isAndroid: false,
      isMobile: false,
      isStandalonePwa: false,
      isEmbeddedIframe: false,
    };
  }
  const ua = navigator.userAgent || '';
  const isIOS =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints || 0) > 1);
  const isAndroid = /Android/i.test(ua);
  const isMobile = isIOS || isAndroid || /Mobile/i.test(ua);

  let isStandalonePwa = false;
  try {
    isStandalonePwa =
      window.matchMedia?.('(display-mode: standalone)').matches === true ||
      (window.navigator as { standalone?: boolean }).standalone === true;
  } catch {
    isStandalonePwa = false;
  }

  let isEmbeddedIframe = false;
  try {
    isEmbeddedIframe = window.self !== window.top;
  } catch {
    isEmbeddedIframe = true;
  }

  return { isIOS, isAndroid, isMobile, isStandalonePwa, isEmbeddedIframe };
}

export async function isPlatformBiometricSupported(): Promise<boolean> {
  if (!browserSupportsWebAuthn()) return false;
  try {
    return await platformAuthenticatorIsAvailable();
  } catch {
    return false;
  }
}

export async function getBiometricEnvironmentInfo(): Promise<BiometricEnvironmentInfo> {
  const plat = detectMobilePlatform();
  const webAuthnSupported = browserSupportsWebAuthn();
  const platformBiometricAvailable = webAuthnSupported ? await isPlatformBiometricSupported() : false;
  const cameraSupported = Boolean(
    typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function'
  );
  return {
    ...plat,
    webAuthnSupported,
    platformBiometricAvailable,
    cameraSupported,
  };
}

export function getDefaultBiometricDeviceLabel(kind: BiometricKind): string {
  const { isIOS, isAndroid } = detectMobilePlatform();
  if (isIOS) {
    return kind === 'face' ? 'iPhone / iPad (Face ID)' : 'iPhone / iPad (Touch ID)';
  }
  if (isAndroid) {
    return kind === 'face' ? 'Android (Face Unlock)' : 'Android (ស្កែនក្រយៅដៃ)';
  }
  return kind === 'face' ? 'ទម្រង់មុខឧបករណ៍ (Passkey)' : 'ក្រយៅដៃឧបករណ៍ (Passkey)';
}

export function translateWebAuthnErrorKh(
  err: any,
  mode: 'register' | 'login'
): string {
  const { isIOS, isAndroid, isEmbeddedIframe } = detectMobilePlatform();
  const name = String(err?.name || '');
  const msg = String(err?.message || '');

  if (name === 'InvalidStateError') {
    return isIOS
      ? 'Face ID / Touch ID របស់ឧបករណ៍ iPhone / iPad នេះបានចុះឈ្មោះសម្រាប់គណនីនេះរួចហើយ!'
      : 'ឧបករណ៍នេះបានចុះឈ្មោះក្រយៅដៃ ឬ Passkey សម្រាប់គណនីនេះរួចហើយ!';
  }
  if (name === 'NotSupportedError') {
    return isIOS
      ? 'កម្មវិធីរុករកនេះមិនគាំទ្រ Face ID / Touch ID ទេ — សូមបើកតាមកម្មវិធី Safari ឬ Add to Home Screen!'
      : 'កម្មវិធីរុករកនេះមិនគាំទ្រការស្កែនក្រយៅដៃ/Face ID ផ្ទាល់ទេ — សូមបើកតាម Safari (iOS) / Chrome (Android) ឬប្រើការស្កែនទម្រង់មុខតាមកាមេរ៉ា!';
  }
  if (name === 'SecurityError' || (name === 'NotAllowedError' && isEmbeddedIframe)) {
    return isIOS
      ? 'ការប្រើ Face ID / Touch ID របស់ iOS ត្រូវការបើកតំណនេះដោយផ្ទាល់ក្នុងកម្មវិធី Safari ឬ Add to Home Screen (មិនអាចប្រើក្នុងផ្ទាំង Preview បង្កប់បានទេ)!'
      : isAndroid
      ? 'ការស្កែនក្រយៅដៃត្រូវការបើកតំណនេះដោយផ្ទាល់ក្នុងកម្មវិធី Chrome ឬដំឡើងជា App — ឬលោកអ្នកអាចប្រើមុខងារ «ស្កែនទម្រង់មុខ (កាមេរ៉ា)» បានភ្លាម!'
      : 'កម្មវិធីរុករកមិនអនុញ្ញាតឱ្យប្រើក្រយៅដៃ/Passkey ក្នុងផ្ទាំងបង្កប់ទេ — សូមបើកក្នុងផ្ទាំងថ្មី ឬប្រើការស្កែនទម្រង់មុខតាមកាមេរ៉ា!';
  }
  if (name === 'NotAllowedError' || name === 'AbortError') {
    if (isIOS) {
      return mode === 'register'
        ? 'ការចុះឈ្មោះ Face ID / Touch ID ត្រូវបានបោះបង់ ឬអស់ម៉ោង! សូមប្រាកដថា iPhone/iPad បានបើក Face ID & Passcode និង iCloud Passwords/Keychain ក្នុង Settings។'
        : 'ការស្កែន Face ID / Touch ID ត្រូវបានបោះបង់ ឬមិនទាន់មាន Passkey លើ iPhone/iPad នេះទេ (សូមសាកល្បងចុចម្ដងទៀត ឬចូលដោយលេខសម្ងាត់)។';
    }
    return mode === 'register'
      ? 'ការចុះឈ្មោះក្រយៅដៃ ឬ Face ID ត្រូវបានបោះបង់ ឬអស់ម៉ោង! សូមប្រាកដថាទូរស័ព្ទបានបើក Face ID / Touch ID ឬ Screen Lock រួចជាស្រេច។'
      : 'ការស្កែនក្រយៅដៃ ឬ Face ID ត្រូវបានបោះបង់ ឬមិនទាន់មាន Passkey លើទូរស័ព្ទនេះទេ។';
  }
  if (msg) return msg;
  return mode === 'register'
    ? 'មិនអាចចុះឈ្មោះក្រយៅដៃ ឬ Face ID បានទេ!'
    : 'មិនអាចផ្ទៀងផ្ទាត់ក្រយៅដៃ ឬ Face ID បានទេ!';
}

export async function openFrontCameraStream(): Promise<MediaStream> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    throw new Error(
      'កម្មវិធីរុករកនេះមិនគាំទ្រការបើកកាមេរ៉ាទេ! សូមប្រើ Safari (iOS) ឬ Chrome (Android) លើ HTTPS។'
    );
  }

  try {
    return await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'user' },
        width: { ideal: 720 },
        height: { ideal: 960 },
      },
      audio: false,
    });
  } catch (err: any) {
    if (err?.name === 'OverconstrainedError') {
      return await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });
    }
    const { isIOS, isAndroid } = detectMobilePlatform();
    if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
      throw new Error(
        isIOS
          ? 'សូមអនុញ្ញាតសិទ្ធិប្រើកាមេរ៉ា (Settings > Safari > Camera > Allow) ដើម្បីស្កែនទម្រង់មុខ!'
          : isAndroid
          ? 'សូមចុច Allow អនុញ្ញាតសិទ្ធិកាមេរ៉ាក្នុង Chrome Site Settings ដើម្បីស្កែនទម្រង់មុខ!'
          : 'សូមអនុញ្ញាតសិទ្ធិប្រើកាមេរ៉ាក្នុងកម្មវិធីរុករកជាមុនសិន!'
      );
    }
    if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
      throw new Error('រកមិនឃើញកាមេរ៉ាមុខលើឧបករណ៍នេះទេ!');
    }
    if (err?.name === 'NotReadableError') {
      throw new Error('កាមេរ៉ាកំពុងត្រូវបានប្រើប្រាស់ដោយកម្មវិធីផ្សេង! សូមបិទកម្មវិធីនោះជាមុនសិន។');
    }
    throw new Error(err?.message || 'មិនអាចបើកកាមេរ៉ាបានទេ!');
  }
}

export function stopCameraStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  try {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // ignore track stop error
      }
    });
  } catch {
    // ignore
  }
}

export function captureCompressedVideoFrame(
  videoEl: HTMLVideoElement | null,
  maxDimension = 720,
  jpegQuality = 0.86
): string | null {
  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
    return null;
  }
  const srcW = videoEl.videoWidth;
  const srcH = videoEl.videoHeight;
  const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
  const outW = Math.max(160, Math.round(srcW * scale));
  const outH = Math.max(160, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(videoEl, 0, 0, outW, outH);
  return canvas.toDataURL('image/jpeg', jpegQuality);
}

export function rememberLastBiometricUser(nameKh: string): void {
  const clean = String(nameKh || '').trim();
  if (!clean || clean.toLowerCase() === 'admin') return;
  try {
    localStorage.setItem(LAST_BIOMETRIC_USER_KEY, clean);
  } catch {
    // ignore storage quota errors
  }
}

export function getRememberedBiometricUser(): string {
  try {
    const val = String(localStorage.getItem(LAST_BIOMETRIC_USER_KEY) || '').trim();
    if (!val || val.toLowerCase() === 'admin') return '';
    return val;
  } catch {
    return '';
  }
}

export function clearRememberedBiometricUser(): void {
  try {
    localStorage.removeItem(LAST_BIOMETRIC_USER_KEY);
  } catch {
    // ignore
  }
}

const DEVICE_BIOMETRICS_KEY = 'sraenoy_v6_device_biometrics';

export interface DeviceBiometricEntry {
  userName: string;
  credentialIds: string[];
  credentialHashes: string[];
  preferredPasskeyKind?: BiometricKind;
  faceEnrolledOnDevice?: boolean;
  updatedAtMs: number;
}

function normalizeUserKey(nameKh: string): string {
  return String(nameKh || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function readDeviceBiometricsMap(): Record<string, DeviceBiometricEntry> {
  try {
    const raw = localStorage.getItem(DEVICE_BIOMETRICS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, DeviceBiometricEntry>;
    }
  } catch {
    // ignore invalid JSON or storage error
  }
  return {};
}

function writeDeviceBiometricsMap(map: Record<string, DeviceBiometricEntry>): void {
  try {
    localStorage.setItem(DEVICE_BIOMETRICS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

async function sha256Prefix16(input: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 16);
    }
  } catch {
    // ignore WebCrypto fallback
  }
  return '';
}

export async function recordDevicePasskeyEnrollment(
  userName: string,
  credentialId: string,
  kind: BiometricKind
): Promise<void> {
  const key = normalizeUserKey(userName);
  const cleanId = String(credentialId || '').trim();
  if (!key || !cleanId) return;

  const hash = await sha256Prefix16(cleanId);
  const map = readDeviceBiometricsMap();
  const prev = map[key] || {
    userName: userName.trim(),
    credentialIds: [],
    credentialHashes: [],
    faceEnrolledOnDevice: false,
    updatedAtMs: Date.now(),
  };

  const nextIds = Array.from(new Set([cleanId, ...(prev.credentialIds || [])]));
  const nextHashes = Array.from(
    new Set([...(hash ? [hash] : []), ...(prev.credentialHashes || [])].filter(Boolean))
  );

  map[key] = {
    ...prev,
    userName: userName.trim(),
    credentialIds: nextIds,
    credentialHashes: nextHashes,
    preferredPasskeyKind: kind,
    updatedAtMs: Date.now(),
  };
  writeDeviceBiometricsMap(map);
}

export function recordDeviceFaceEnrollment(userName: string, enabled: boolean): void {
  const key = normalizeUserKey(userName);
  if (!key) return;
  const map = readDeviceBiometricsMap();
  const prev = map[key] || {
    userName: userName.trim(),
    credentialIds: [],
    credentialHashes: [],
    updatedAtMs: Date.now(),
  };
  map[key] = {
    ...prev,
    userName: userName.trim(),
    faceEnrolledOnDevice: Boolean(enabled),
    updatedAtMs: Date.now(),
  };
  if (
    !map[key].faceEnrolledOnDevice &&
    (!map[key].credentialIds || map[key].credentialIds.length === 0)
  ) {
    delete map[key];
  }
  writeDeviceBiometricsMap(map);
}

export async function syncDeviceBiometricWithServer(
  userName: string,
  serverPasskeys: Array<{ id: string; biometricKind?: BiometricKind }>,
  serverFaceEnrolled: boolean
): Promise<void> {
  const key = normalizeUserKey(userName);
  if (!key) return;
  const map = readDeviceBiometricsMap();
  const prev = map[key];
  if (!prev) return;

  const validServerIds = new Set(serverPasskeys.map((p) => p.id));
  const keptIds = (prev.credentialIds || []).filter((id) => validServerIds.has(id));
  const keptHashes: string[] = [];
  for (const id of keptIds) {
    const h = await sha256Prefix16(id);
    if (h) keptHashes.push(h);
  }
  const latestMatching = serverPasskeys.find((p) => keptIds.includes(p.id));
  const nextFace = Boolean(prev.faceEnrolledOnDevice && serverFaceEnrolled);

  if (keptIds.length === 0 && !nextFace) {
    delete map[key];
  } else {
    map[key] = {
      ...prev,
      credentialIds: keptIds,
      credentialHashes: keptHashes,
      preferredPasskeyKind: latestMatching?.biometricKind || prev.preferredPasskeyKind,
      faceEnrolledOnDevice: nextFace,
      updatedAtMs: Date.now(),
    };
  }
  writeDeviceBiometricsMap(map);
}

export function syncDevicePublicStatus(
  userName: string,
  status: {
    hasPasskeys?: boolean;
    hasFaceEnrolled?: boolean;
    passkeyIdHashes?: string[];
    preferredKind?: BiometricKind | null;
  }
): void {
  const key = normalizeUserKey(userName);
  if (!key) return;
  const map = readDeviceBiometricsMap();
  const prev = map[key];
  if (!prev) return;

  let changed = false;
  let nextIds = prev.credentialIds || [];
  let nextHashes = prev.credentialHashes || [];

  if (status.hasPasskeys === false) {
    if (nextIds.length > 0 || nextHashes.length > 0) {
      nextIds = [];
      nextHashes = [];
      changed = true;
    }
  } else if (Array.isArray(status.passkeyIdHashes) && nextHashes.length > 0) {
    const valid = new Set(status.passkeyIdHashes);
    const keepIdx = nextHashes
      .map((h, i) => (valid.has(h) ? i : -1))
      .filter((i) => i !== -1);
    if (keepIdx.length !== nextHashes.length) {
      nextHashes = keepIdx.map((i) => nextHashes[i]);
      if (nextIds.length >= keepIdx.length) {
        nextIds = keepIdx.map((i) => nextIds[i]).filter(Boolean);
      }
      changed = true;
    }
  }

  let nextFace = Boolean(prev.faceEnrolledOnDevice);
  if (status.hasFaceEnrolled === false && nextFace) {
    nextFace = false;
    changed = true;
  }

  if (changed) {
    if (nextIds.length === 0 && nextHashes.length === 0 && !nextFace) {
      delete map[key];
    } else {
      map[key] = {
        ...prev,
        credentialIds: nextIds,
        credentialHashes: nextHashes,
        faceEnrolledOnDevice: nextFace,
        preferredPasskeyKind: status.preferredKind || prev.preferredPasskeyKind,
        updatedAtMs: Date.now(),
      };
    }
    writeDeviceBiometricsMap(map);
  }
}

export function getDeviceBiometricForUser(userName: string): {
  hasPasskeyOnDevice: boolean;
  preferredKind?: BiometricKind;
  hasFaceOnDevice: boolean;
  hasAnyOnDevice: boolean;
} {
  const key = normalizeUserKey(userName);
  if (!key) {
    return { hasPasskeyOnDevice: false, hasFaceOnDevice: false, hasAnyOnDevice: false };
  }
  const map = readDeviceBiometricsMap();
  const entry = map[key];
  if (!entry) {
    return { hasPasskeyOnDevice: false, hasFaceOnDevice: false, hasAnyOnDevice: false };
  }
  const hasPasskeyOnDevice = Boolean(entry.credentialIds && entry.credentialIds.length > 0);
  const hasFaceOnDevice = Boolean(entry.faceEnrolledOnDevice);
  return {
    hasPasskeyOnDevice,
    preferredKind: entry.preferredPasskeyKind,
    hasFaceOnDevice,
    hasAnyOnDevice: hasPasskeyOnDevice || hasFaceOnDevice,
  };
}

export function getDevicePasskeyUserNames(): string[] {
  const map = readDeviceBiometricsMap();
  return Object.values(map)
    .filter((entry) => entry && entry.userName && Array.isArray(entry.credentialIds) && entry.credentialIds.length > 0)
    .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
    .map((entry) => entry.userName);
}

