import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';
import {
  type AlertSoundPreset,
  getAlertPreferences,
  initAudioUnlock,
  playAlertSound,
  setAlertPreferences,
  triggerDeviceVibration,
  triggerNotificationFeedback,
} from '../utils/alertFeedback';

type ToastType = 'success' | 'error' | 'info' | 'warning';

interface ToastItem {
  id: string;
  type: ToastType;
  message: string;
}

interface ConfirmState {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  resolve: (val: boolean) => void;
}

interface UiContextValue {
  notify: (message: string, type?: ToastType, options?: { silent?: boolean }) => void;
  confirmAction: (message: string, title?: string, danger?: boolean) => Promise<boolean>;
  soundEnabled: boolean;
  vibrateEnabled: boolean;
  soundPreset: AlertSoundPreset;
  soundVolume: number;
  repeatOnRequest: boolean;
  bellRinging: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  setVibrateEnabled: (enabled: boolean) => void;
  setSoundPreset: (preset: AlertSoundPreset) => void;
  setSoundVolume: (volume: number) => void;
  setRepeatOnRequest: (repeat: boolean) => void;
  playTestAlert: (kind?: 'incoming_request' | 'incoming_message') => void;
  triggerIncomingAlert: (category?: 'request' | 'message') => void;
}

const UiContext = createContext<UiContextValue | null>(null);

export function useUi(): UiContextValue {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error('useUi must be used inside UiProvider');
  return ctx;
}

export function UiProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(
    () => getAlertPreferences().soundEnabled
  );
  const [vibrateEnabled, setVibrateEnabledState] = useState<boolean>(
    () => getAlertPreferences().vibrateEnabled
  );
  const [soundPreset, setSoundPresetState] = useState<AlertSoundPreset>(
    () => getAlertPreferences().soundPreset
  );
  const [soundVolume, setSoundVolumeState] = useState<number>(
    () => getAlertPreferences().volume
  );
  const [repeatOnRequest, setRepeatOnRequestState] = useState<boolean>(
    () => getAlertPreferences().repeatOnRequest
  );
  const [bellRinging, setBellRinging] = useState(false);
  const bellTimerRef = useRef<number | null>(null);

  useEffect(() => {
    initAudioUnlock();
    return () => {
      if (bellTimerRef.current !== null) {
        window.clearTimeout(bellTimerRef.current);
      }
    };
  }, []);

  const flashBellRing = useCallback(() => {
    setBellRinging(true);
    if (bellTimerRef.current !== null) {
      window.clearTimeout(bellTimerRef.current);
    }
    bellTimerRef.current = window.setTimeout(() => {
      setBellRinging(false);
      bellTimerRef.current = null;
    }, 4500);
  }, []);

  const setSoundEnabled = useCallback((enabled: boolean) => {
    setSoundEnabledState(enabled);
    setAlertPreferences({ soundEnabled: enabled });
    if (enabled) playAlertSound('incoming_message');
  }, []);

  const setVibrateEnabled = useCallback((enabled: boolean) => {
    setVibrateEnabledState(enabled);
    setAlertPreferences({ vibrateEnabled: enabled });
    if (enabled) triggerDeviceVibration('info');
  }, []);

  const setSoundPreset = useCallback((preset: AlertSoundPreset) => {
    setSoundPresetState(preset);
    setAlertPreferences({ soundPreset: preset });
    playAlertSound('incoming_request', { preset, repeat: false });
  }, []);

  const setSoundVolume = useCallback((volume: number) => {
    const clamped = Math.min(1, Math.max(0.15, volume));
    setSoundVolumeState(clamped);
    setAlertPreferences({ volume: clamped });
  }, []);

  const setRepeatOnRequest = useCallback((repeat: boolean) => {
    setRepeatOnRequestState(repeat);
    setAlertPreferences({ repeatOnRequest: repeat });
  }, []);

  const playTestAlert = useCallback(
    (kind: 'incoming_request' | 'incoming_message' = 'incoming_request') => {
      playAlertSound(kind);
      flashBellRing();
    },
    [flashBellRing]
  );

  const triggerIncomingAlert = useCallback(
    (category: 'request' | 'message' = 'message') => {
      const kind = category === 'request' ? 'incoming_request' : 'incoming_message';
      triggerNotificationFeedback(kind, { force: true });
      flashBellRing();
    },
    [flashBellRing]
  );

  const notify = useCallback(
    (message: string, type: ToastType = 'info', options?: { silent?: boolean }) => {
      const id = `T-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
      if (!options?.silent) {
        triggerNotificationFeedback(type);
      }
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  const confirmAction = useCallback((message: string, title = 'បញ្ជាក់សកម្មភាព', danger = true) => {
    triggerNotificationFeedback('warning');
    return new Promise<boolean>((resolve) => {
      setConfirmState({ title, message, danger, resolve });
    });
  }, []);

  const handleConfirmClose = (accepted: boolean) => {
    if (confirmState) {
      confirmState.resolve(accepted);
      setConfirmState(null);
    }
  };

  return (
    <UiContext.Provider
      value={{
        notify,
        confirmAction,
        soundEnabled,
        vibrateEnabled,
        soundPreset,
        soundVolume,
        repeatOnRequest,
        bellRinging,
        setSoundEnabled,
        setVibrateEnabled,
        setSoundPreset,
        setSoundVolume,
        setRepeatOnRequest,
        playTestAlert,
        triggerIncomingAlert,
      }}
    >
      {children}

      {/* Toast Stack */}
      <div className="fixed bottom-4 right-4 z-[90] flex flex-col gap-2 max-w-sm w-[calc(100%-2rem)] pointer-events-none no-print">
        {toasts.map((t) => {
          const styles =
            t.type === 'success'
              ? 'bg-emerald-700 text-white border-emerald-800'
              : t.type === 'error'
              ? 'bg-red-700 text-white border-red-800'
              : t.type === 'warning'
              ? 'bg-amber-600 text-white border-amber-700'
              : 'bg-slate-900 text-white border-slate-800';
          const Icon =
            t.type === 'success'
              ? CheckCircle2
              : t.type === 'error'
              ? XCircle
              : t.type === 'warning'
              ? AlertTriangle
              : Info;
          return (
            <div
              key={t.id}
              className={`pointer-events-auto flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl border shadow-lg text-xs md:text-sm font-medium ${styles}`}
            >
              <Icon className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="flex-1 leading-relaxed">{t.message}</span>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                className="opacity-80 hover:opacity-100 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Confirmation Modal */}
      {confirmState && (
        <div className="fixed inset-0 z-[95] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`p-2 rounded-xl shrink-0 ${
                  confirmState.danger ? 'bg-red-50 text-red-600' : 'bg-blue-50 text-blue-600'
                }`}
              >
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm md:text-base font-bold text-slate-900">{confirmState.title}</h3>
                <p className="text-xs md:text-sm text-slate-600 leading-relaxed">{confirmState.message}</p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleConfirmClose(false)}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              >
                បោះបង់
              </button>
              <button
                type="button"
                onClick={() => handleConfirmClose(true)}
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white shadow-xs ${
                  confirmState.danger ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                យល់ព្រម
              </button>
            </div>
          </div>
        </div>
      )}
    </UiContext.Provider>
  );
}
