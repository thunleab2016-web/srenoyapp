import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  captureCompressedVideoFrame,
  openFrontCameraStream,
  stopCameraStream,
} from '../utils/biometricClient';
import { withAutoLogoutSuspended } from '../utils/sessionGuard';

interface BiometricFaceCameraModalProps {
  open: boolean;
  mode: 'enroll' | 'login';
  username?: string;
  posePrompt?: string;
  submitting?: boolean;
  errorMessage?: string;
  onClose: () => void;
  onCaptured: (imageDataUrl: string) => Promise<void> | void;
  onUsePasswordFallback?: () => void;
}

export function BiometricFaceCameraModal({
  open,
  mode,
  username,
  posePrompt,
  submitting = false,
  errorMessage = '',
  onClose,
  onCaptured,
  onUsePasswordFallback,
}: BiometricFaceCameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const autoCapturedRef = useRef(false);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [capturedPreview, setCapturedPreview] = useState<string>('');

  const teardownCamera = useCallback(() => {
    stopCameraStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) {
      try {
        videoRef.current.srcObject = null;
      } catch {
        // ignore
      }
    }
    setCameraReady(false);
  }, []);

  const startCamera = useCallback(async () => {
    teardownCamera();
    setCameraError('');
    setCapturedPreview('');
    try {
      const stream = await withAutoLogoutSuspended(() => openFrontCameraStream(), 45_000);
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraReady(true);
    } catch (err: any) {
      setCameraError(err?.message || 'មិនអាចបើកកាមេរ៉ាមុខបានទេ!');
    }
  }, [teardownCamera]);

  useEffect(() => {
    if (!open) {
      autoCapturedRef.current = false;
      teardownCamera();
      setCapturedPreview('');
      setCameraError('');
      return;
    }
    autoCapturedRef.current = false;
    void startCamera();

    const onVisibilityChange = () => {
      if (document.hidden) {
        teardownCamera();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      teardownCamera();
    };
  }, [open, startCamera, teardownCamera]);

  // In login mode, automatically capture and submit once camera stabilizes (zero confirm clicks)
  useEffect(() => {
    if (
      !open ||
      mode !== 'login' ||
      !cameraReady ||
      submitting ||
      Boolean(errorMessage) ||
      Boolean(capturedPreview) ||
      autoCapturedRef.current
    ) {
      return;
    }
    const timer = setTimeout(() => {
      if (autoCapturedRef.current) return;
      const dataUrl = captureCompressedVideoFrame(videoRef.current, 560, 0.78);
      if (!dataUrl) return;
      autoCapturedRef.current = true;
      setCameraError('');
      setCapturedPreview(dataUrl);
      void onCaptured(dataUrl);
    }, 450);
    return () => clearTimeout(timer);
  }, [open, mode, cameraReady, submitting, errorMessage, capturedPreview, onCaptured]);

  // In login mode, if verification failed, clear captured snapshot so live camera resumes immediately
  useEffect(() => {
    if (open && mode === 'login' && !submitting && errorMessage && capturedPreview) {
      setCapturedPreview('');
    }
  }, [open, mode, submitting, errorMessage, capturedPreview]);

  if (!open) return null;

  const handleTakeShot = () => {
    const dataUrl = captureCompressedVideoFrame(
      videoRef.current,
      mode === 'login' ? 560 : 720,
      mode === 'login' ? 0.78 : 0.86
    );
    if (!dataUrl) {
      setCameraError('កាមេរ៉ាកំពុងរៀបចំរូបភាព សូមរង់ចាំ ១ វិនាទី រួចចុចម្ដងទៀត!');
      return;
    }
    setCameraError('');
    setCapturedPreview(dataUrl);
    if (mode === 'login') {
      autoCapturedRef.current = true;
      void onCaptured(dataUrl);
    }
  };

  const handleConfirm = async () => {
    if (!capturedPreview || submitting) return;
    await onCaptured(capturedPreview);
  };

  const handleRetake = () => {
    setCapturedPreview('');
    if (!streamRef.current) {
      void startCamera();
    }
  };

  const activeError = errorMessage || cameraError;

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden pb-safe sm:pb-0 flex flex-col max-h-[94vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3.5 bg-slate-900 text-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ScanFace className="w-5 h-5 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-bold truncate">
                {mode === 'enroll'
                  ? 'ចុះឈ្មោះទម្រង់មុខផ្ទាល់ (iOS & Android)'
                  : 'ស្កែនទម្រង់មុខដើម្បីចូលប្រព័ន្ធ'}
              </div>
              {username && (
                <div className="text-[11px] text-slate-300 truncate">គណនី៖ {username}</div>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="បិទផ្ទាំងស្កែនទម្រង់មុខ"
            className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-white/15 disabled:opacity-50 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Camera Viewport & Guidance */}
        <div className="p-4 space-y-3 overflow-y-auto">
          {/* Instruction Banner */}
          <div className="rounded-xl border border-sky-200 bg-sky-50 dark:bg-sky-950/40 dark:border-sky-800 px-3.5 py-2.5 text-xs text-sky-900 dark:text-sky-100 space-y-1">
            <div className="font-bold flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-sky-700 shrink-0" />
              <span>
                {mode === 'login' && posePrompt
                  ? posePrompt
                  : 'ដាក់ផ្ទៃមុខរបស់អ្នកឱ្យចំរង្វង់កាមេរ៉ា មានពន្លឺគ្រប់គ្រាន់ និងគ្មានម៉ាស់'}
              </span>
            </div>
            <p className="text-[11px] text-sky-800/90 dark:text-sky-200/80">
              {mode === 'login'
                ? 'ប្រព័ន្ធនឹងស្កែន និងចូលទៅកាន់គណនីដោយស្វ័យប្រវត្តិពេលផ្ទៃមុខត្រឹមត្រូវ។'
                : 'ដំណើរការផ្ទាល់លើកាមេរ៉ាមុខទូរស័ព្ទ iPhone (iOS) និង Android គ្រប់ម៉ូដែល។'}
            </p>
          </div>

          {/* Live Video / Captured Preview */}
          <div className="relative w-full aspect-[4/4.3] max-h-[360px] mx-auto rounded-2xl overflow-hidden bg-slate-950 border border-slate-200 dark:border-slate-700 flex items-center justify-center">
            {!capturedPreview ? (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover -scale-x-100"
                />
                {cameraReady && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="w-52 h-64 sm:w-56 sm:h-68 rounded-[999px] border-2 border-dashed border-sky-300/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.38)]" />
                  </div>
                )}
                {!cameraReady && !cameraError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-200 text-xs bg-slate-900/90">
                    <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
                    <span>កំពុងបើកកាមេរ៉ាមុខ...</span>
                  </div>
                )}
              </>
            ) : (
              <img
                src={capturedPreview}
                alt="រូបភាពមុខដែលបានថត"
                className="w-full h-full object-cover -scale-x-100"
              />
            )}

            {submitting && (
              <div className="absolute inset-0 bg-slate-950/70 backdrop-blur-xs flex flex-col items-center justify-center gap-2 text-white text-xs font-bold px-4 text-center">
                <Loader2 className="w-7 h-7 animate-spin text-sky-400" />
                <span>
                  {mode === 'enroll'
                    ? 'កំពុងត្រួតពិនិត្យភាពច្បាស់នៃទម្រង់មុខ...'
                    : 'កំពុងផ្ទៀងផ្ទាត់ទម្រង់មុខផ្ទាល់ និងចូលគណនី...'}
                </span>
              </div>
            )}
          </div>

          {activeError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
              {activeError}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {cameraError && !capturedPreview ? (
              <button
                type="button"
                onClick={() => void startCamera()}
                className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-4 h-4" />
                <span>សាកល្បងបើកកាមេរ៉ាម្ដងទៀត</span>
              </button>
            ) : mode === 'login' ? (
              <button
                type="button"
                disabled={!cameraReady || submitting}
                onClick={handleTakeShot}
                className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 active:scale-[0.99] disabled:opacity-50 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-all"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ScanFace className="w-4 h-4" />
                )}
                <span>
                  {submitting
                    ? 'កំពុងផ្ទៀងផ្ទាត់ទម្រង់មុខ...'
                    : errorMessage
                    ? 'ស្កែនផ្ទៃមុខម្ដងទៀត'
                    : 'ស្កែនផ្ទៃមុខឥឡូវនេះ'}
                </span>
              </button>
            ) : !capturedPreview ? (
              <button
                type="button"
                disabled={!cameraReady || submitting}
                onClick={handleTakeShot}
                className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 active:scale-[0.99] disabled:opacity-50 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-all"
              >
                <Camera className="w-4 h-4" />
                <span>ថតផ្ទៃមុខឥឡូវនេះ</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleRetake}
                  className="min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>ថតម្ដងទៀត</span>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleConfirm()}
                  className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 active:scale-[0.99] disabled:opacity-50 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-all"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>រក្សាទុកទម្រង់មុខនេះ</span>
                </button>
              </>
            )}
          </div>

          {mode === 'login' && onUsePasswordFallback && (
            <button
              type="button"
              disabled={submitting}
              onClick={onUsePasswordFallback}
              className="w-full min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-slate-700 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              ប្រើប្រាស់លេខកូដ / លេខសម្ងាត់ជំនួស
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
