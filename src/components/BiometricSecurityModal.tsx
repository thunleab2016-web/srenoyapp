import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Fingerprint,
  KeyRound,
  Loader2,
  ScanFace,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { startRegistration } from '@simplewebauthn/browser';
import type {
  BiometricCredentialSummary,
  BiometricKind,
  UserBiometricStatus,
  UserSession,
} from '../types';
import { apiDelete, apiGet, apiPost, setApiSessionToken } from '../utils/api';
import {
  getBiometricEnvironmentInfo,
  getDefaultBiometricDeviceLabel,
  recordDeviceFaceEnrollment,
  recordDevicePasskeyEnrollment,
  rememberLastBiometricUser,
  syncDeviceBiometricWithServer,
  translateWebAuthnErrorKh,
  type BiometricEnvironmentInfo,
} from '../utils/biometricClient';
import { withAutoLogoutSuspended } from '../utils/sessionGuard';
import { toKhmerNum } from '../utils/khmer';
import { useUi } from './UiFeedback';
import { BiometricFaceCameraModal } from './BiometricFaceCameraModal';

interface BiometricSecurityModalProps {
  open: boolean;
  onClose: () => void;
  user: UserSession;
}

export function BiometricSecurityModal({ open, onClose, user }: BiometricSecurityModalProps) {
  const { notify, confirmAction } = useUi();
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<UserBiometricStatus>({
    passkeys: [],
    faceEnrolled: false,
    faceEnrolledAt: '',
    hasActiveSessionToken: false,
  });
  const [envInfo, setEnvInfo] = useState<BiometricEnvironmentInfo | null>(null);

  // Session unlock state (when user resumed via localStorage without in-memory token)
  const [unlockPass, setUnlockPass] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);

  // Passkey registration state
  const [deviceLabel, setDeviceLabel] = useState('');
  const [registerBusyKind, setRegisterBusyKind] = useState<BiometricKind | null>(null);
  const [deletingCredId, setDeletingCredId] = useState<string>('');

  // Camera Face enrollment state
  const [faceModalOpen, setFaceModalOpen] = useState(false);
  const [faceBusy, setFaceBusy] = useState(false);
  const [faceError, setFaceError] = useState('');
  const [showCameraFallback, setShowCameraFallback] = useState(false);

  // Pre-fetch WebAuthn registration options so iOS Safari/PWA calls startRegistration synchronously in the click handler
  const prefetchedRegRef = useRef<{ options: any; challengeId: string; fetchedAt: number } | null>(
    null
  );
  const prefetchRegInFlightRef = useRef(false);

  const prefetchRegOptions = useCallback(async () => {
    if (prefetchRegInFlightRef.current) return;
    if (prefetchedRegRef.current && Date.now() - prefetchedRegRef.current.fetchedAt < 3 * 60 * 1000) {
      return;
    }
    prefetchRegInFlightRef.current = true;
    try {
      const optRes = await apiPost<{
        success: boolean;
        options?: any;
        challengeId?: string;
        authToken?: string;
      }>('/api/auth/biometric/register/options', {});
      if (optRes.authToken) setApiSessionToken(optRes.authToken);
      if (optRes.success && optRes.options && optRes.challengeId) {
        prefetchedRegRef.current = {
          options: optRes.options,
          challengeId: optRes.challengeId,
          fetchedAt: Date.now(),
        };
      }
    } catch {
      // silent prefetch failure; handleRegisterPasskey falls back to on-demand fetch
    } finally {
      prefetchRegInFlightRef.current = false;
    }
  }, []);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    try {
      const [res, env] = await Promise.all([
        apiGet<{ success: boolean; message?: string } & Partial<UserBiometricStatus>>(
          '/api/auth/biometric/me'
        ),
        getBiometricEnvironmentInfo(),
      ]);
      setEnvInfo(env);
      if (res.success) {
        const nextPasskeys = Array.isArray(res.passkeys) ? res.passkeys : [];
        const nextFace = Boolean(res.faceEnrolled);
        setStatus({
          passkeys: nextPasskeys,
          faceEnrolled: nextFace,
          faceEnrolledAt: res.faceEnrolledAt || '',
          hasActiveSessionToken: Boolean(res.hasActiveSessionToken),
        });
        void syncDeviceBiometricWithServer(user.nameKh, nextPasskeys, nextFace);
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចទាញព័ត៌មានសុវត្ថិភាពបានទេ!', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify, user.nameKh]);

  useEffect(() => {
    if (!open) {
      prefetchedRegRef.current = null;
      setShowCameraFallback(false);
      return;
    }
    setUnlockPass('');
    setFaceError('');
    void fetchStatus();
  }, [open, fetchStatus]);

  useEffect(() => {
    if (
      open &&
      !loading &&
      status.hasActiveSessionToken &&
      envInfo?.webAuthnSupported &&
      !envInfo.isEmbeddedIframe
    ) {
      void prefetchRegOptions();
    }
  }, [
    open,
    loading,
    status.hasActiveSessionToken,
    envInfo?.webAuthnSupported,
    envInfo?.isEmbeddedIframe,
    prefetchRegOptions,
  ]);

  if (!open) return null;

  const handleUnlockSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockPass.trim()) {
      notify('សូមបញ្ចូលលេខសម្ងាត់បច្ចុប្បន្នជាមុនសិន!', 'warning');
      return;
    }
    setUnlockBusy(true);
    try {
      const res = await apiPost<{ success: boolean; authToken?: string; message?: string }>(
        '/api/auth/session/verify-password',
        { username: user.nameKh, currentPassword: unlockPass.trim() }
      );
      if (!res.success || !res.authToken) {
        notify(res.message || 'លេខសម្ងាត់មិនត្រឹមត្រូវ!', 'error');
        return;
      }
      setApiSessionToken(res.authToken);
      setUnlockPass('');
      setStatus((prev) => ({ ...prev, hasActiveSessionToken: true }));
      notify('បានផ្ទៀងផ្ទាត់សិទ្ធិសុវត្ថិភាពរួចរាល់!', 'success');
    } catch (err: any) {
      notify(err?.message || 'លេខសម្ងាត់មិនត្រឹមត្រូវ!', 'error');
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleRegisterPasskey = async (kind: BiometricKind) => {
    if (!status.hasActiveSessionToken) {
      notify('សូមបញ្ចូលលេខសម្ងាត់ខាងលើដើម្បីដោះសោសិទ្ធិសុវត្ថិភាពជាមុនសិន!', 'warning');
      return;
    }
    if (envInfo && !envInfo.webAuthnSupported) {
      notify(
        'កម្មវិធីរុករកនេះមិនគាំទ្រក្រយៅដៃ/Face ID ទេ — សូមបើកតាម Safari (iOS) / Chrome (Android) ឬប្រើការចុះឈ្មោះទម្រង់មុខតាមកាមេរ៉ា!',
        'warning'
      );
      return;
    }

    const cached = prefetchedRegRef.current;
    const hasFreshCache = Boolean(
      cached && cached.options && cached.challengeId && Date.now() - cached.fetchedAt < 4 * 60 * 1000
    );
    prefetchedRegRef.current = null;

    setRegisterBusyKind(kind);
    try {
      let optionsToUse = hasFreshCache ? cached?.options : undefined;
      let challengeIdToUse = hasFreshCache ? cached?.challengeId : undefined;

      if (!optionsToUse || !challengeIdToUse) {
        const optRes = await apiPost<{
          success: boolean;
          options?: any;
          challengeId?: string;
          authToken?: string;
          message?: string;
        }>('/api/auth/biometric/register/options', {});

        if (optRes.authToken) setApiSessionToken(optRes.authToken);
        if (!optRes.success || !optRes.options || !optRes.challengeId) {
          notify(optRes.message || 'មិនអាចបង្កើតសំណើចុះឈ្មោះជីវមាត្របានទេ!', 'error');
          return;
        }
        optionsToUse = optRes.options;
        challengeIdToUse = optRes.challengeId;
      }

      const attResp = await withAutoLogoutSuspended(
        () => startRegistration({ optionsJSON: optionsToUse }),
        60_000
      );
      const chosenLabel = deviceLabel.trim() || getDefaultBiometricDeviceLabel(kind);

      const verifyRes = await apiPost<{
        success: boolean;
        message?: string;
        passkeys?: BiometricCredentialSummary[];
        authToken?: string;
      }>('/api/auth/biometric/register/verify', {
        challengeId: challengeIdToUse,
        response: attResp,
        biometricKind: kind,
        deviceLabel: chosenLabel,
      });

      if (verifyRes.authToken) setApiSessionToken(verifyRes.authToken);
      if (!verifyRes.success) {
        notify(verifyRes.message || 'ការចុះឈ្មោះជីវមាត្រមិនជោគជ័យ!', 'error');
        return;
      }

      await recordDevicePasskeyEnrollment(user.nameKh, attResp.id, kind);
      rememberLastBiometricUser(user.nameKh);
      setDeviceLabel('');
      setStatus((prev) => ({
        ...prev,
        passkeys: Array.isArray(verifyRes.passkeys) ? verifyRes.passkeys : prev.passkeys,
      }));
      notify(verifyRes.message || 'បានចុះឈ្មោះក្រយៅដៃ/Face ID ជោគជ័យ!', 'success');
    } catch (err: any) {
      notify(translateWebAuthnErrorKh(err, 'register'), 'error');
    } finally {
      setRegisterBusyKind(null);
      if (status.hasActiveSessionToken && envInfo?.webAuthnSupported && !envInfo.isEmbeddedIframe) {
        void prefetchRegOptions();
      }
    }
  };

  const handleDeletePasskey = async (cred: BiometricCredentialSummary) => {
    if (!status.hasActiveSessionToken) {
      notify('សូមបញ្ចូលលេខសម្ងាត់ខាងលើដើម្បីដោះសោសិទ្ធិជាមុនសិន!', 'warning');
      return;
    }
    const ok = await confirmAction(
      `តើអ្នកពិតជាចង់លុប "${cred.deviceLabel}" ចេញពីគណនីរបស់អ្នកមែនទេ?`,
      'ដកឧបករណ៍ជីវមាត្រចេញ',
      true
    );
    if (!ok) return;

    setDeletingCredId(cred.id);
    try {
      const res = await apiDelete<{
        success: boolean;
        message?: string;
        passkeys?: BiometricCredentialSummary[];
        authToken?: string;
      }>(`/api/auth/biometric/credentials/${encodeURIComponent(cred.id)}`);
      if (res.authToken) setApiSessionToken(res.authToken);
      if (res.success) {
        const nextPasskeys = Array.isArray(res.passkeys)
          ? res.passkeys
          : status.passkeys.filter((p) => p.id !== cred.id);
        setStatus((prev) => ({
          ...prev,
          passkeys: nextPasskeys,
        }));
        void syncDeviceBiometricWithServer(user.nameKh, nextPasskeys, status.faceEnrolled);
        notify(res.message || 'បានដកឧបករណ៍ជីវមាត្រចេញរួចរាល់!', 'success');
      } else {
        notify(res.message || 'មិនអាចលុបបានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចលុបឧបករណ៍ជីវមាត្របានទេ!', 'error');
    } finally {
      setDeletingCredId('');
    }
  };

  const handleEnrollFaceCaptured = async (imageDataUrl: string) => {
    setFaceBusy(true);
    setFaceError('');
    try {
      const res = await apiPost<{
        success: boolean;
        faceEnrolled?: boolean;
        faceEnrolledAt?: string;
        message?: string;
        authToken?: string;
      }>('/api/auth/face/enroll', { imageDataUrl });
      if (res.authToken) setApiSessionToken(res.authToken);
      if (!res.success) {
        setFaceError(res.message || 'មិនអាចចុះឈ្មោះទម្រង់មុខបានទេ!');
        return;
      }
      recordDeviceFaceEnrollment(user.nameKh, true);
      rememberLastBiometricUser(user.nameKh);
      setStatus((prev) => ({
        ...prev,
        faceEnrolled: true,
        faceEnrolledAt: res.faceEnrolledAt || prev.faceEnrolledAt,
      }));
      setFaceModalOpen(false);
      notify(res.message || 'បានចុះឈ្មោះទម្រង់មុខដោយជោគជ័យ!', 'success');
    } catch (err: any) {
      setFaceError(err?.message || 'មានបញ្ហាក្នុងការចុះឈ្មោះទម្រង់មុខ!');
    } finally {
      setFaceBusy(false);
    }
  };

  const handleDeleteFace = async () => {
    if (!status.hasActiveSessionToken) {
      notify('សូមបញ្ចូលលេខសម្ងាត់ខាងលើដើម្បីដោះសោសិទ្ធិជាមុនសិន!', 'warning');
      return;
    }
    const ok = await confirmAction(
      'តើអ្នកពិតជាចង់លុបទម្រង់មុខដែលបានចុះឈ្មោះចេញមែនទេ?',
      'លុបទម្រង់មុខចូលប្រព័ន្ធ',
      true
    );
    if (!ok) return;

    try {
      const res = await apiDelete<{ success: boolean; message?: string; authToken?: string }>(
        '/api/auth/face/enroll'
      );
      if (res.authToken) setApiSessionToken(res.authToken);
      if (res.success) {
        recordDeviceFaceEnrollment(user.nameKh, false);
        setStatus((prev) => ({ ...prev, faceEnrolled: false, faceEnrolledAt: '' }));
        notify(res.message || 'បានលុបទម្រង់មុខចេញរួចរាល់!', 'success');
      } else {
        notify(res.message || 'មិនអាចលុបទម្រង់មុខបានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចលុបទម្រង់មុខបានទេ!', 'error');
    }
  };

  const locked = !status.hasActiveSessionToken;

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
        onClick={onClose}
      >
        <div
          className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden pb-safe sm:pb-0"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="bg-slate-900 text-white px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-blue-700/80 flex items-center justify-center shrink-0">
                <Fingerprint className="w-5 h-5 text-white" />
              </div>
              <div className="min-w-0">
                <div className="font-bold text-sm truncate">
                  សុវត្ថិភាពគណនី · ស្កែនក្រយៅដៃ & ទម្រង់មុខ
                </div>
                <div className="text-[11px] text-slate-300 truncate">
                  គណនី៖ {user.nameKh} · គាំទ្រទូរស័ព្ទ iOS & Android
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="បិទ"
              className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-white/15 flex items-center justify-center shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
            {loading ? (
              <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
                <span>កំពុងទាញព័ត៌មានសុវត្ថិភាព...</span>
              </div>
            ) : (
              <>
                {/* Inline Password Re-Auth if session was restored from localStorage */}
                {locked && (
                  <form
                    onSubmit={handleUnlockSession}
                    className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 space-y-2.5"
                  >
                    <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                      <KeyRound className="w-4 h-4 text-amber-700 shrink-0" />
                      <span>បញ្ជាក់លេខសម្ងាត់ដើម្បីបន្ថែម ឬកែប្រែក្រយៅដៃ / ទម្រង់មុខ</span>
                    </div>
                    <p className="text-[11px] text-amber-900/90">
                      ដើម្បីសុវត្ថិភាពគណនី សូមបញ្ចូលលេខសម្ងាត់របស់អ្នកម្ដងទៀតមុនពេលចុះឈ្មោះ ឬលុបជីវមាត្រ។
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="password"
                        value={unlockPass}
                        onChange={(e) => setUnlockPass(e.target.value)}
                        placeholder="បញ្ចូលលេខសម្ងាត់គណនី..."
                        className="flex-1 min-h-[42px] px-3 py-2 rounded-xl border border-amber-300 bg-white text-xs text-slate-900 outline-none focus:ring-2 focus:ring-amber-500"
                      />
                      <button
                        type="submit"
                        disabled={unlockBusy}
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 disabled:opacity-50 text-white text-xs font-bold whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5"
                      >
                        {unlockBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-3.5 h-3.5" />
                        )}
                        <span>ដោះសោសិទ្ធិសុវត្ថិភាព</span>
                      </button>
                    </div>
                  </form>
                )}

                {/* Mobile Compatibility Guidance */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700 space-y-1.5">
                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                    <Smartphone className="w-4 h-4 text-blue-700 shrink-0" />
                    <span>មគ្គុទ្ទេសក៍សម្រាប់ទូរស័ព្ទ iOS & Android</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-600">
                    <div
                      className={`rounded-xl bg-white border p-2.5 space-y-0.5 ${
                        envInfo?.isIOS ? 'border-blue-400 ring-1 ring-blue-100' : 'border-slate-200'
                      }`}
                    >
                      <div className="font-bold text-slate-900">ទូរស័ព្ទ iPhone / iPad (iOS)</div>
                      <p>
                        ប្រើមុខងារ Face ID / Touch ID ដែលមានស្រាប់លើទូរស័ព្ទផ្ទាល់ តាមរយៈ Safari ឬ Add to Home Screen។
                      </p>
                    </div>
                    <div
                      className={`rounded-xl bg-white border p-2.5 space-y-0.5 ${
                        envInfo?.isAndroid
                          ? 'border-blue-400 ring-1 ring-blue-100'
                          : 'border-slate-200'
                      }`}
                    >
                      <div className="font-bold text-slate-900">ទូរស័ព្ទ Android</div>
                      <p>
                        ប្រើ Google Chrome ឬដំឡើងជា App ដើម្បីស្កែនក្រយៅដៃ (Fingerprint) / Face Unlock និងកាមេរ៉ា។
                      </p>
                    </div>
                  </div>
                  {envInfo?.isEmbeddedIframe && (
                    <p className="text-[11px] font-medium text-amber-800 pt-0.5">
                      ចំណាំ៖ លោកអ្នកកំពុងបើកក្នុងផ្ទាំង Preview — សម្រាប់មុខងារ Face ID / ក្រយៅដៃរបស់ទូរស័ព្ទ សូមបើកតំណនេះដោយផ្ទាល់ក្នុង Safari (iOS) ឬ Chrome (Android)។
                    </p>
                  )}
                </div>

                {/* Section 1: Hardware Passkey (Built-in iOS Face ID / Touch ID / Android Fingerprint) */}
                <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {envInfo?.isIOS ? (
                        <ScanFace className="w-5 h-5 text-blue-700 shrink-0" />
                      ) : (
                        <Fingerprint className="w-5 h-5 text-blue-700 shrink-0" />
                      )}
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">
                          {envInfo?.isIOS
                            ? '១. ស្កែនមុខដោះសោរបស់ទូរស័ព្ទ iOS (Face ID / Touch ID)'
                            : '១. ក្រយៅដៃ & ទម្រង់មុខឧបករណ៍ (Touch ID / Face ID / Android)'}
                        </h3>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          ឧបករណ៍ដែលបានចុះឈ្មោះ៖ {toKhmerNum(status.passkeys.length)} គ្រឿង
                        </p>
                      </div>
                    </div>
                  </div>

                  {envInfo?.isIOS && (
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      ចុចប៊ូតុងខាងក្រោមដើម្បីភ្ជាប់គណនីជាមួយ <span className="font-bold text-slate-900">Face ID</span> (ឬ Touch ID) ដែលមានស្រាប់លើ iPhone / iPad របស់អ្នក។ ពេលចូលគណនីលើកក្រោយ ប្រព័ន្ធនឹងបង្ហាញការស្កែនមុខដោះសោរបស់ iOS តែម្ដង។
                    </p>
                  )}

                  <div className="space-y-2">
                    <label className="block text-[11px] font-bold text-slate-700">
                      ឈ្មោះសម្គាល់ឧបករណ៍ (ជាជម្រើស — ឧ. iPhone របស់ខ្ញុំ, Samsung A55)
                    </label>
                    <input
                      type="text"
                      value={deviceLabel}
                      onChange={(e) => setDeviceLabel(e.target.value)}
                      maxLength={60}
                      disabled={locked}
                      placeholder={getDefaultBiometricDeviceLabel(envInfo?.isIOS ? 'face' : 'fingerprint')}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 disabled:opacity-50 outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  {envInfo?.isIOS ? (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={locked || registerBusyKind !== null}
                        onClick={() => void handleRegisterPasskey('face')}
                        className="flex-1 min-w-[210px] min-h-[46px] px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
                      >
                        {registerBusyKind === 'face' ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <ScanFace className="w-4 h-4" />
                        )}
                        <span>ចុះឈ្មោះស្កែនមុខ Face ID (iOS)</span>
                      </button>

                      <button
                        type="button"
                        disabled={locked || registerBusyKind !== null}
                        onClick={() => void handleRegisterPasskey('fingerprint')}
                        className="min-h-[46px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                      >
                        {registerBusyKind === 'fingerprint' ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Fingerprint className="w-4 h-4 text-blue-700" />
                        )}
                        <span>Touch ID (ក្រយៅដៃ)</span>
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={locked || registerBusyKind !== null}
                        onClick={() => void handleRegisterPasskey('fingerprint')}
                        className="flex-1 min-w-[200px] min-h-[44px] px-3.5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
                      >
                        {registerBusyKind === 'fingerprint' ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Fingerprint className="w-4 h-4" />
                        )}
                        <span>ចុះឈ្មោះក្រយៅដៃ (Fingerprint / Touch ID)</span>
                      </button>

                      <button
                        type="button"
                        disabled={locked || registerBusyKind !== null}
                        onClick={() => void handleRegisterPasskey('face')}
                        className="flex-1 min-w-[200px] min-h-[44px] px-3.5 py-2.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
                      >
                        {registerBusyKind === 'face' ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <ScanFace className="w-4 h-4" />
                        )}
                        <span>ចុះឈ្មោះទម្រង់មុខឧបករណ៍ (Face ID)</span>
                      </button>
                    </div>
                  )}

                  {/* Registered Passkeys List */}
                  {status.passkeys.length > 0 ? (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                      {status.passkeys.map((pk) => (
                        <div
                          key={pk.id}
                          className="px-3.5 py-2.5 bg-slate-50/70 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
                              {pk.biometricKind === 'face' ? (
                                <ScanFace className="w-4 h-4 text-blue-700" />
                              ) : (
                                <Fingerprint className="w-4 h-4 text-blue-700" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-900 truncate">
                                {pk.deviceLabel}
                              </div>
                              <div className="text-[11px] text-slate-500 font-mono-num truncate">
                                ចុះឈ្មោះ៖ {pk.createdAt}
                                {pk.lastUsedAt ? ` · ប្រើចុងក្រោយ៖ ${pk.lastUsedAt}` : ''}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={locked || deletingCredId === pk.id}
                            onClick={() => void handleDeletePasskey(pk)}
                            aria-label={`លុប ${pk.deviceLabel}`}
                            className="min-w-[36px] min-h-[36px] px-2.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 disabled:opacity-50 text-red-700 flex items-center justify-center gap-1 text-[11px] font-bold whitespace-nowrap shrink-0"
                          >
                            {deletingCredId === pk.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                            <span>លុប</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      មិនទាន់មានក្រយៅដៃ ឬ Face ID ចុះឈ្មោះលើគណនីនេះនៅឡើយទេ។
                    </p>
                  )}
                </section>

                {/* Section 2: Live Camera Facial Recognition (Collapsed on iOS Safari/PWA unless already enrolled or user opens fallback) */}
                {envInfo?.isIOS &&
                !envInfo.isEmbeddedIframe &&
                !status.faceEnrolled &&
                !showCameraFallback ? (
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] text-slate-600">
                      <span className="font-bold text-slate-800">ជម្រើសបន្ថែម៖</span>{' '}
                      ស្កែនទម្រង់មុខតាមកាមេរ៉ា (ប្រើសម្រាប់ឧបករណ៍មិនគាំទ្រ Face ID)
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowCameraFallback(true)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-bold whitespace-nowrap shrink-0"
                    >
                      <span>បើកជម្រើសកាមេរ៉ា</span>
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ScanFace className="w-5 h-5 text-emerald-700 shrink-0" />
                        <div>
                          <h3 className="text-sm font-bold text-slate-900">
                            ២. ស្កែនទម្រង់មុខផ្ទាល់តាមកាមេរ៉ា ({envInfo?.isIOS ? 'វិធីជំនួស' : 'ដំណើរការលើគ្រប់ទូរស័ព្ទ iOS & Android'})
                          </h3>
                          <p className="text-[11px] text-slate-500">
                            {status.faceEnrolled
                              ? `បានចុះឈ្មោះរួចរាល់ (${status.faceEnrolledAt || 'សកម្ម'})`
                              : 'មិនទាន់បានចុះឈ្មោះទម្រង់មុខផ្ទាល់តាមកាមេរ៉ាទេ'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {status.faceEnrolled && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>សកម្ម</span>
                          </span>
                        )}
                        {envInfo?.isIOS && !envInfo.isEmbeddedIframe && !status.faceEnrolled && (
                          <button
                            type="button"
                            onClick={() => setShowCameraFallback(false)}
                            aria-label="លាក់ជម្រើសកាមេរ៉ា"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                          >
                            <ChevronUp className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      មុខងារនេះប្រើកាមេរ៉ាមុខផ្ទាល់ ដើម្បីផ្ទៀងផ្ទាត់ទម្រង់មុខ និងសកម្មភាពផ្ទាល់ (ការពាររូបភាពក្លែងក្លាយ) — ងាយស្រួលបំផុតសម្រាប់ទូរស័ព្ទ Android ឬក្នុងករណី Face ID មិនដំណើរការ។
                    </p>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => {
                          setFaceError('');
                          setFaceModalOpen(true);
                        }}
                        className="flex-1 min-w-[200px] min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
                      >
                        <ScanFace className="w-4 h-4" />
                        <span>
                          {status.faceEnrolled
                            ? 'ថតទម្រង់មុខថ្មីឡើងវិញ (កាមេរ៉ា)'
                            : 'បើកកាមេរ៉ាថតមុខដើម្បីចុះឈ្មោះ'}
                        </span>
                      </button>

                      {status.faceEnrolled && (
                        <button
                          type="button"
                          disabled={locked}
                          onClick={() => void handleDeleteFace()}
                          className="min-h-[44px] px-3.5 py-2.5 rounded-xl border border-red-200 bg-white hover:bg-red-50 disabled:opacity-50 text-red-700 text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                          <span>លុបទម្រង់មុខ</span>
                        </button>
                      )}
                    </div>
                  </section>
                )}
              </>
            )}
          </div>

          {/* Footer */}
          <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold whitespace-nowrap shrink-0"
            >
              រួចរាល់
            </button>
          </div>
        </div>
      </div>

      <BiometricFaceCameraModal
        open={faceModalOpen}
        mode="enroll"
        username={user.nameKh}
        submitting={faceBusy}
        errorMessage={faceError}
        onClose={() => {
          if (!faceBusy) setFaceModalOpen(false);
        }}
        onCaptured={handleEnrollFaceCaptured}
      />
    </>
  );
}
