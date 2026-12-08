import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  RefreshCw,
  RotateCcw,
  Sparkles,
  SwitchCamera,
  Upload,
  X,
} from 'lucide-react';
import {
  createDefaultIdPhotoAnalysis,
  cropToIdPortraitDataUrl,
  generateStandardizedIdPhoto,
  type BlueBackdropShade,
  type OutfitStyle,
} from '../utils/idPhotoStudio';
import { withAutoLogoutSuspended } from '../utils/sessionGuard';

interface CameraProfileModalProps {
  open: boolean;
  staffName: string;
  currentPhotoUrl?: string;
  saving?: boolean;
  subjectType?: 'student' | 'staff';
  subjectGender?: string;
  title?: string;
  onClose: () => void;
  onSavePhoto: (dataUrl: string) => void | Promise<void>;
}

function isFemaleGender(raw?: string): boolean {
  const s = String(raw || '').trim().toLowerCase();
  return s === 'ស្រី' || s === 'f' || s === 'female' || s.includes('ស្រី');
}

function getDefaultOutfitStyle(subjectType: 'student' | 'staff', subjectGender?: string): OutfitStyle {
  if (subjectType === 'staff') {
    return 'suit_white_shirt_tie';
  }
  return isFemaleGender(subjectGender) ? 'white_blouse' : 'white_shirt';
}

export function CameraProfileModal({
  open,
  staffName,
  currentPhotoUrl,
  saving = false,
  subjectType = 'staff',
  subjectGender,
  title,
  onClose,
  onSavePhoto,
}: CameraProfileModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);

  // Optional local ID Studio Enhancer (no blocking verification required)
  const [studioModeActive, setStudioModeActive] = useState(false);
  const [generatingStudioPhoto, setGeneratingStudioPhoto] = useState(false);
  const [studioPhotoUrl, setStudioPhotoUrl] = useState<string | null>(null);
  const [showOriginalCompare, setShowOriginalCompare] = useState(false);
  const [outfitStyle, setOutfitStyle] = useState<OutfitStyle>(() =>
    getDefaultOutfitStyle(subjectType, subjectGender)
  );
  const [backdropShade, setBackdropShade] = useState<BlueBackdropShade>('classic_blue');
  const [collarOffsetY, setCollarOffsetY] = useState<number>(0);
  const [bgTolerance, setBgTolerance] = useState<number>(44);
  const [studioError, setStudioError] = useState<string | null>(null);

  const isStudent = subjectType === 'student';
  const modalTitle =
    title ||
    (isStudent
      ? 'រូបថតកាតសិស្ស (អាវស · ផ្ទៃខៀវ)'
      : 'រូបថតប្រវត្តិរូបបុគ្គលិក (អាវធំ · អាវសខាងក្នុងពាក់ក្រវ៉ាត់ក)');
  const subjectLabel = isStudent ? 'សិស្ស' : 'បុគ្គលិក';

  const defaultAnalysis = useMemo(
    () => createDefaultIdPhotoAnalysis(isFemaleGender(subjectGender) ? 'female' : 'male'),
    [subjectGender]
  );

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  const resetCaptureState = useCallback(() => {
    setCapturedUrl(null);
    setStudioModeActive(false);
    setGeneratingStudioPhoto(false);
    setStudioPhotoUrl(null);
    setShowOriginalCompare(false);
    setCollarOffsetY(0);
    setBgTolerance(44);
    setStudioError(null);
    setOutfitStyle(getDefaultOutfitStyle(subjectType, subjectGender));
  }, [subjectType, subjectGender]);

  const startCamera = useCallback(
    async (mode: 'user' | 'environment') => {
      stopStream();
      setCameraError(null);
      setCameraLoading(true);

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraLoading(false);
        setCameraError(
          'កម្មវិធីរុករក (Browser) ឬឧបករណ៍នេះមិនគាំទ្រការបើកកាមេរ៉ាផ្ទាល់ទេ។ អ្នកអាចជ្រើសរើសរូបភាពពីឯកសារជំនួសបាន។'
        );
        return;
      }

      try {
        const stream = await withAutoLogoutSuspended(async () => {
          try {
            return await navigator.mediaDevices.getUserMedia({
              video: {
                facingMode: { ideal: mode },
                width: { ideal: 720 },
                height: { ideal: 960 },
              },
              audio: false,
            });
          } catch {
            return await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false,
            });
          }
        }, 45_000);

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
      } catch (err: any) {
        const errName = err?.name || '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setCameraError(
            'មិនទាន់បានអនុញ្ញាតសិទ្ធិប្រើកាមេរ៉ាទេ! សូមចុច Allow កាមេរ៉ាលើ Browser ឬជ្រើសរើសរូបភាពពីឯកសារ។'
          );
        } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          setCameraError(
            'រកមិនឃើញកាមេរ៉ានៅលើឧបករណ៍នេះទេ។ អ្នកអាចជ្រើសរើសរូបភាពពីឯកសារជំនួសបាន។'
          );
        } else {
          setCameraError(
            'មិនអាចបើកកាមេរ៉ាបានទេ (អាចកំពុងត្រូវបានប្រើដោយកម្មវិធីផ្សេង)។ សូមព្យាយាមម្ដងទៀត ឬជ្រើសរើសរូបភាពពីឯកសារ។'
          );
        }
      } finally {
        setCameraLoading(false);
      }
    },
    [stopStream]
  );

  // Re-generate optional standardized studio portrait whenever studio controls change
  useEffect(() => {
    if (!studioModeActive || !capturedUrl) return;
    let cancelled = false;
    setGeneratingStudioPhoto(true);
    setStudioError(null);

    generateStandardizedIdPhoto(capturedUrl, {
      analysis: defaultAnalysis,
      outfitStyle,
      backdropShade,
      collarOffsetY,
      bgTolerance,
    })
      .then((resultUrl) => {
        if (!cancelled) {
          setStudioPhotoUrl(resultUrl);
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setStudioError(err?.message || 'មិនអាចកែសម្រួលរូបភាពក្នុង Studio បានទេ!');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setGeneratingStudioPhoto(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [studioModeActive, capturedUrl, defaultAnalysis, outfitStyle, backdropShade, collarOffsetY, bgTolerance]);

  useEffect(() => {
    if (!open) {
      stopStream();
      resetCaptureState();
      setCameraError(null);
      setCountdown(null);
      return;
    }
    if (!capturedUrl) {
      startCamera(facingMode);
    }
    return () => {
      stopStream();
    };
  }, [open, facingMode, capturedUrl, startCamera, stopStream, resetCaptureState]);

  const handlePhotoReady = useCallback(
    (dataUrl: string) => {
      stopStream();
      setCapturedUrl(dataUrl);
      setCameraError(null);
      setStudioModeActive(false);
      setStudioPhotoUrl(null);
      setShowOriginalCompare(false);
      setStudioError(null);
    },
    [stopStream]
  );

  const captureNow = useCallback(() => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    try {
      const dataUrl = cropToIdPortraitDataUrl(
        video,
        video.videoWidth,
        video.videoHeight,
        facingMode === 'user',
        480,
        640
      );
      handlePhotoReady(dataUrl);
    } catch {
      setCameraError('មិនអាចចាប់យករូបភាពពីកាមេរ៉ាបានទេ សូមសាកល្បងម្ដងទៀត!');
    }
  }, [facingMode, handlePhotoReady]);

  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      setCountdown(null);
      captureNow();
      return;
    }
    const id = window.setTimeout(() => setCountdown((c) => (c !== null ? c - 1 : null)), 800);
    return () => window.clearTimeout(id);
  }, [countdown, captureNow]);

  const handleFallbackFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) {
      setCameraError('ឯកសាររូបភាពធំពេក (លើស 12MB)! សូមជ្រើសរើសរូបភាពតូចជាងនេះ។');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const img = new Image();
      img.onload = () => {
        try {
          const dataUrl = cropToIdPortraitDataUrl(img, img.naturalWidth, img.naturalHeight, false, 480, 640);
          handlePhotoReady(dataUrl);
        } catch {
          setCameraError('មិនអាចដំណើរការឯកសាររូបភាពនេះបានទេ!');
        }
      };
      img.onerror = () => {
        setCameraError('មិនអាចអានឯកសាររូបភាពនេះបានទេ! សូមប្រើរូបភាព JPG, PNG ឬ WebP។');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  if (!open) return null;

  const activePreviewUrl =
    studioModeActive && studioPhotoUrl && !showOriginalCompare ? studioPhotoUrl : capturedUrl;
  const finalSaveUrl = studioModeActive && studioPhotoUrl ? studioPhotoUrl : capturedUrl;
  const isReadyToSave = Boolean(finalSaveUrl && !generatingStudioPhoto);

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-900/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <div
        className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[94vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3.5 bg-blue-950 text-white flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="font-bold text-sm flex items-center gap-2 truncate">
              <Camera className="w-4 h-4 shrink-0 text-sky-300" />
              <span className="truncate">{modalTitle}</span>
            </div>
            <div className="text-[11px] text-blue-200 truncate mt-0.5">
              {subjectLabel}៖ {staffName || 'មិនទាន់មានឈ្មោះ'} · ផ្ទុករូបថតផ្ទាល់ (មិនផ្ទៀងផ្ទាត់រារាំង)
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="បិទផ្ទាំងរូបថត"
            className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-white/15 flex items-center justify-center shrink-0 disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto space-y-4">
          <div className={`grid gap-4 ${capturedUrl ? 'grid-cols-1 md:grid-cols-[240px_1fr] items-start' : 'grid-cols-1'}`}>
            {/* Left / Center: 3:4 Portrait Viewport */}
            <div className="space-y-2">
              <div className="relative aspect-[3/4] max-w-[240px] w-full mx-auto rounded-2xl overflow-hidden bg-slate-950 border-2 border-slate-200 dark:border-slate-700 flex items-center justify-center shadow-sm">
                {activePreviewUrl ? (
                  <>
                    <img
                      src={activePreviewUrl}
                      alt={`រូបថត ${staffName}`}
                      className="w-full h-full object-cover"
                    />
                    {studioModeActive && studioPhotoUrl && (
                      <div className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-blue-950/85 text-white text-[10px] font-bold">
                        {showOriginalCompare ? 'រូបដើម' : 'រូបកែ Studio'}
                      </div>
                    )}
                    {generatingStudioPhoto && (
                      <div className="absolute inset-0 bg-slate-950/60 flex flex-col items-center justify-center gap-2 text-white text-xs text-center px-3">
                        <RefreshCw className="w-6 h-6 animate-spin text-sky-300" />
                        <span className="font-semibold">កំពុងកែឈុតសម្លៀកបំពាក់ និងផ្ទៃខៀវ...</span>
                      </div>
                    )}
                  </>
                ) : cameraError ? (
                  <div className="p-4 text-center space-y-3 text-slate-200">
                    <div className="w-11 h-11 rounded-2xl bg-white/10 mx-auto flex items-center justify-center text-amber-300">
                      <Camera className="w-5 h-5" />
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-200">{cameraError}</p>
                    <button
                      type="button"
                      onClick={() => startCamera(facingMode)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold whitespace-nowrap"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>បើកកាមេរ៉ាម្ដងទៀត</span>
                    </button>
                  </div>
                ) : (
                  <>
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className={`w-full h-full object-cover ${facingMode === 'user' ? '-scale-x-100' : ''}`}
                    />
                    {/* 3:4 Portrait Head & Shoulders Guide */}
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-start pt-[11%]">
                      <div className="w-[54%] aspect-[3/3.6] rounded-[46%] border-2 border-dashed border-white/80 shadow-[0_0_0_9999px_rgba(15,23,42,0.34)]" />
                      <div className="w-[82%] h-[22%] mt-2 rounded-t-[48%] border-t-2 border-x-2 border-dashed border-sky-300/75" />
                    </div>

                    {cameraLoading && (
                      <div className="absolute inset-0 bg-slate-950/75 flex flex-col items-center justify-center gap-2 text-white text-xs">
                        <RefreshCw className="w-6 h-6 animate-spin text-sky-300" />
                        <span>កំពុងបើកកាមេរ៉ា...</span>
                      </div>
                    )}

                    {countdown !== null && countdown > 0 && (
                      <div className="absolute inset-0 bg-slate-950/35 flex items-center justify-center">
                        <span className="text-6xl font-bold text-white drop-shadow-lg tabular-nums">
                          {countdown}
                        </span>
                      </div>
                    )}
                  </>
                )}
              </div>

              {studioModeActive && studioPhotoUrl && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => setShowOriginalCompare((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{showOriginalCompare ? 'មើលរូបកែ Studio' : 'ប្រៀបធៀបជាមួយរូបដើម'}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Right Column: Instant Save Confirmation + Optional Formal ID Studio */}
            {capturedUrl && (
              <div className="space-y-3 min-w-0">
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-900 dark:text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>រូបភាពរួចរាល់សម្រាប់រក្សាទុកភ្លាមៗ!</span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-emerald-800/90 dark:text-emerald-200/80">
                    ការផ្ទៀងផ្ទាត់រារាំងត្រូវបានបិទ។ អ្នកអាចចុច «រក្សាទុក» ប្រើរូបនេះភ្លាមៗ ឬបើក Studio ខាងក្រោមដើម្បីដូរផ្ទៃខៀវ និងពាក់ឈុតអាវផ្លូវការ។
                  </p>
                </div>

                {!studioModeActive ? (
                  <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/60 dark:bg-slate-800/60 p-3.5 space-y-2.5">
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-blue-700 dark:text-sky-400" />
                      <span>ជម្រើសបន្ថែម៖ ដូរផ្ទៃខៀវ & ឈុតសម្លៀកបំពាក់ផ្លូវការ</span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      អាចជ្រើសឈុត <strong>អាវធំ (ក្រៅ) + អាវសខាងក្នុងពាក់ក្រវ៉ាត់ក</strong> សម្រាប់បុគ្គលិក ឬឈុត <strong>អាវសសិស្ស</strong> ជាមួយផ្ទៃខាងក្រោយពណ៌ខៀវស្តង់ដារ។
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setShowOriginalCompare(false);
                        setStudioModeActive(true);
                      }}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[40px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold whitespace-nowrap transition-colors shadow-xs"
                    >
                      <Sparkles className="w-4 h-4 shrink-0" />
                      <span>បើក Studio កែផ្ទៃខៀវ & ឈុតអាវ</span>
                    </button>
                  </div>
                ) : (
                  <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-slate-800/70 p-3 space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-blue-900 dark:text-sky-300 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Studio ឈុតសម្លៀកបំពាក់ & ផ្ទៃខៀវ</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setStudioModeActive(false);
                          setShowOriginalCompare(false);
                        }}
                        className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:underline whitespace-nowrap"
                      >
                        ប្រើរូបដើមវិញ
                      </button>
                    </div>

                    {studioError && (
                      <div className="text-[11px] text-rose-700 dark:text-rose-300 font-medium">
                        {studioError}
                      </div>
                    )}

                    {/* Outfit style selector — includes Formal Suit + White Inner Shirt + Tie */}
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        ជ្រើសរើសម៉ូដសម្លៀកបំពាក់
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            { id: 'suit_white_shirt_tie', label: 'អាវធំ + អាវស + ក្រវ៉ាត់ក' },
                            { id: 'white_shirt', label: 'អាវសធម្មតា' },
                            { id: 'white_blouse', label: 'អាវសនារី' },
                            { id: 'white_shirt_tie', label: 'អាវស + ក្រវ៉ាត់ក' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setOutfitStyle(opt.id)}
                            className={`px-2.5 py-2 rounded-lg text-[11px] font-bold border transition-colors whitespace-nowrap text-center ${
                              outfitStyle === opt.id
                                ? 'bg-blue-700 text-white border-blue-700 shadow-xs'
                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Backdrop shade & Collar position */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          ពណ៌ផ្ទៃខាងក្រោយខៀវ
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => setBackdropShade('classic_blue')}
                            className={`inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-bold border whitespace-nowrap ${
                              backdropShade === 'classic_blue'
                                ? 'bg-blue-700 text-white border-blue-700'
                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                            }`}
                          >
                            <span className="w-2.5 h-2.5 rounded-full bg-[#1b69c9] border border-white/70 shrink-0" />
                            <span>ខៀវស្តង់ដារ</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setBackdropShade('royal_blue')}
                            className={`inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-bold border whitespace-nowrap ${
                              backdropShade === 'royal_blue'
                                ? 'bg-blue-900 text-white border-blue-900'
                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                            }`}
                          >
                            <span className="w-2.5 h-2.5 rounded-full bg-[#154a99] border border-white/70 shrink-0" />
                            <span>ខៀវចាស់</span>
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          តម្រឹមកម្ពស់កអាវ
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setCollarOffsetY((v) => Math.max(-24, v - 4))}
                            className="flex-1 inline-flex items-center justify-center gap-0.5 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 text-[11px] font-bold whitespace-nowrap"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                            <span>លើ</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setCollarOffsetY(0)}
                            className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 text-[11px] font-semibold tabular-nums whitespace-nowrap"
                          >
                            {collarOffsetY === 0 ? 'លំនាំដើម' : `${collarOffsetY > 0 ? '+' : ''}${collarOffsetY}`}
                          </button>
                          <button
                            type="button"
                            onClick={() => setCollarOffsetY((v) => Math.min(24, v + 4))}
                            className="flex-1 inline-flex items-center justify-center gap-0.5 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 text-[11px] font-bold whitespace-nowrap"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                            <span>ក្រោម</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Background cutout sensitivity slider */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-slate-600 dark:text-slate-300">
                          កម្រិតកាត់ផ្ទៃខាងក្រោយ
                        </span>
                        <span className="font-mono-num font-bold text-slate-700 dark:text-slate-200">
                          {bgTolerance}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={26}
                        max={64}
                        step={2}
                        value={bgTolerance}
                        onChange={(e) => setBgTolerance(Number(e.target.value))}
                        className="w-full accent-blue-700 cursor-pointer"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {!capturedUrl && (
            <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
              ដាក់ផ្ទៃមុខឱ្យចំកណ្ដាលស៊ុម រួចចុច «ថតរូបឥឡូវនេះ» ឬ «រើសរូបពីឯកសារ» ដើម្បីរក្សាទុកផ្ទាល់ (មិនផ្ទៀងផ្ទាត់រារាំងទេ)។
            </p>
          )}

          {/* Bottom Controls */}
          {capturedUrl ? (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={resetCaptureState}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold whitespace-nowrap disabled:opacity-50"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>ថតម្ដងទៀត</span>
                </button>
                <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold whitespace-nowrap cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>ប្ដូររូបពីឯកសារ</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFallbackFile}
                    className="hidden"
                  />
                </label>
              </div>

              <button
                type="button"
                disabled={saving || !isReadyToSave}
                onClick={() => {
                  if (finalSaveUrl && isReadyToSave) {
                    onSavePhoto(finalSaveUrl);
                  }
                }}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 min-h-[42px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold whitespace-nowrap shadow-xs disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Check className="w-4 h-4" />
                <span>
                  {saving
                    ? 'កំពុងរក្សាទុក...'
                    : isStudent
                    ? 'រក្សាទុកជារូបកាតសិស្ស'
                    : 'រក្សាទុកជារូបប្រវត្តិរូប'}
                </span>
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                disabled={!cameraReady || countdown !== null}
                onClick={captureNow}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 min-h-[42px] rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold whitespace-nowrap shadow-xs"
              >
                <Camera className="w-4 h-4" />
                <span>ថតរូបឥឡូវនេះ</span>
              </button>
              <button
                type="button"
                disabled={!cameraReady || countdown !== null}
                onClick={() => setCountdown(3)}
                title="រាប់ថយក្រោយ ៣ វិនាទីមុនពេលថត"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 disabled:opacity-50 text-blue-900 dark:text-sky-200 text-xs font-bold whitespace-nowrap tabular-nums"
              >
                <span>រាប់ ៣ វិ.</span>
              </button>
              <button
                type="button"
                disabled={cameraLoading || countdown !== null}
                onClick={() => setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))}
                title="ប្ដូរកាមេរ៉ាមុខ / ក្រោយ"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-slate-800 dark:text-slate-100 text-xs font-semibold whitespace-nowrap"
              >
                <SwitchCamera className="w-4 h-4" />
                <span>ប្ដូរកាមេរ៉ា</span>
              </button>
              <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-slate-700 dark:text-slate-200 text-xs font-semibold whitespace-nowrap cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>រើសរូបពីឯកសារ</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFallbackFile}
                  className="hidden"
                />
              </label>
            </div>
          )}

          {currentPhotoUrl && !capturedUrl && (
            <div className="flex items-center justify-center gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
              <img
                src={currentPhotoUrl}
                alt={staffName}
                referrerPolicy="no-referrer"
                className="w-8 h-10 rounded-md object-cover border border-slate-200 dark:border-slate-700 bg-[#1b69c9]"
              />
              <span>មានរូបថតបច្ចុប្បន្នរួចហើយ (ការបញ្ចូលរូបថ្មីនឹងជំនួសរូបចាស់)</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
