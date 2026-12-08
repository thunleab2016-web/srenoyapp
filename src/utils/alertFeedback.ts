// Web Audio API musical chime & vibration engine for incoming requests and notifications

export type AlertFeedbackKind =
  | 'success'
  | 'error'
  | 'warning'
  | 'info'
  | 'incoming'
  | 'incoming_request'
  | 'incoming_message';

export type AlertSoundPreset = 'melody' | 'chime' | 'bell' | 'urgent' | 'soft';

export interface AlertSoundPresetInfo {
  id: AlertSoundPreset;
  label: string;
  subtitle: string;
}

export const ALERT_SOUND_PRESETS: AlertSoundPresetInfo[] = [
  {
    id: 'melody',
    label: 'តន្ត្រីខ្លីប្រពៃណី',
    subtitle: 'សំនៀងភ្លេងស្រទន់ ៥ ណូត',
  },
  {
    id: 'chime',
    label: 'ជួងភ្លឺច្បាស់',
    subtitle: 'សំឡេងជួងឡើងស្រទន់ ៤ ណូត',
  },
  {
    id: 'bell',
    label: 'កណ្ដឹងសាលា',
    subtitle: 'សំឡេងកណ្ដឹងភ្លឺច្បាស់',
  },
  {
    id: 'urgent',
    label: 'សញ្ញាបន្ទាន់',
    subtitle: 'សញ្ញាច្បាស់លាស់ ២ ជុំ',
  },
  {
    id: 'soft',
    label: 'សំឡេងស្រទន់',
    subtitle: 'ម៉ារីមបាស្រាលៗ មិនរំខាន',
  },
];

export interface AlertPreferences {
  soundEnabled: boolean;
  vibrateEnabled: boolean;
  soundPreset: AlertSoundPreset;
  volume: number; // 0.15 - 1.0
  repeatOnRequest: boolean;
}

const SOUND_STORAGE_KEY = 'sraenoy_alert_sound_v1';
const VIBRATE_STORAGE_KEY = 'sraenoy_alert_vibrate_v1';
const PRESET_STORAGE_KEY = 'sraenoy_alert_preset_v1';
const VOLUME_STORAGE_KEY = 'sraenoy_alert_volume_v1';
const REPEAT_STORAGE_KEY = 'sraenoy_alert_repeat_v1';

const VALID_PRESETS: AlertSoundPreset[] = ['melody', 'chime', 'bell', 'urgent', 'soft'];

let sharedAudioCtx: AudioContext | null = null;
let audioUnlockRegistered = false;
let lastFeedbackAt = 0;

function readBoolPref(key: string, defaultVal = true): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return defaultVal;
    return raw === 'true';
  } catch {
    return defaultVal;
  }
}

function readPresetPref(): AlertSoundPreset {
  try {
    const raw = localStorage.getItem(PRESET_STORAGE_KEY) as AlertSoundPreset | null;
    if (raw && VALID_PRESETS.includes(raw)) return raw;
    return 'melody';
  } catch {
    return 'melody';
  }
}

function readVolumePref(): number {
  try {
    const raw = localStorage.getItem(VOLUME_STORAGE_KEY);
    if (raw === null) return 0.8;
    const num = Number(raw);
    if (!Number.isFinite(num)) return 0.8;
    return Math.min(1, Math.max(0.15, num));
  } catch {
    return 0.8;
  }
}

export function getAlertPreferences(): AlertPreferences {
  return {
    soundEnabled: readBoolPref(SOUND_STORAGE_KEY, true),
    vibrateEnabled: readBoolPref(VIBRATE_STORAGE_KEY, true),
    soundPreset: readPresetPref(),
    volume: readVolumePref(),
    repeatOnRequest: readBoolPref(REPEAT_STORAGE_KEY, false),
  };
}

export function setAlertPreferences(prefs: Partial<AlertPreferences>): void {
  try {
    if (typeof prefs.soundEnabled === 'boolean') {
      localStorage.setItem(SOUND_STORAGE_KEY, String(prefs.soundEnabled));
    }
    if (typeof prefs.vibrateEnabled === 'boolean') {
      localStorage.setItem(VIBRATE_STORAGE_KEY, String(prefs.vibrateEnabled));
    }
    if (prefs.soundPreset && VALID_PRESETS.includes(prefs.soundPreset)) {
      localStorage.setItem(PRESET_STORAGE_KEY, prefs.soundPreset);
    }
    if (typeof prefs.volume === 'number' && Number.isFinite(prefs.volume)) {
      const clamped = Math.min(1, Math.max(0.15, prefs.volume));
      localStorage.setItem(VOLUME_STORAGE_KEY, String(clamped));
    }
    if (typeof prefs.repeatOnRequest === 'boolean') {
      localStorage.setItem(REPEAT_STORAGE_KEY, String(prefs.repeatOnRequest));
    }
  } catch {
    // ignore storage restriction
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

export function initAudioUnlock(): void {
  if (typeof window === 'undefined' || audioUnlockRegistered) return;
  audioUnlockRegistered = true;

  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
}

interface ToneStep {
  freq: number;
  start: number;
  duration: number;
  gain: number;
  type: OscillatorType;
  overtoneRatio?: number;
  overtoneGain?: number;
}

const BASIC_TONE_PATTERNS: Record<'success' | 'info' | 'warning' | 'error', ToneStep[]> = {
  success: [
    { freq: 587.33, start: 0, duration: 0.13, gain: 0.15, type: 'sine', overtoneRatio: 2, overtoneGain: 0.04 },
    { freq: 880, start: 0.09, duration: 0.22, gain: 0.17, type: 'sine', overtoneRatio: 2, overtoneGain: 0.05 },
  ],
  info: [
    { freq: 783.99, start: 0, duration: 0.12, gain: 0.13, type: 'sine', overtoneRatio: 2, overtoneGain: 0.03 },
    { freq: 1046.5, start: 0.08, duration: 0.16, gain: 0.11, type: 'sine' },
  ],
  warning: [
    { freq: 659.25, start: 0, duration: 0.13, gain: 0.15, type: 'triangle' },
    { freq: 523.25, start: 0.14, duration: 0.18, gain: 0.15, type: 'triangle' },
  ],
  error: [
    { freq: 349.23, start: 0, duration: 0.14, gain: 0.16, type: 'sawtooth' },
    { freq: 277.18, start: 0.16, duration: 0.22, gain: 0.14, type: 'sawtooth' },
  ],
};

// Musical presets for incoming approval requests (full melody) vs incoming messages (bright chime)
const INCOMING_PRESETS: Record<
  AlertSoundPreset,
  { request: ToneStep[]; message: ToneStep[] }
> = {
  // Pentatonic warm melody (C5 - D5 - E5 - G5 - C6)
  melody: {
    request: [
      { freq: 523.25, start: 0.0, duration: 0.16, gain: 0.18, type: 'triangle', overtoneRatio: 2, overtoneGain: 0.06 },
      { freq: 587.33, start: 0.12, duration: 0.16, gain: 0.19, type: 'triangle', overtoneRatio: 2, overtoneGain: 0.06 },
      { freq: 659.25, start: 0.24, duration: 0.16, gain: 0.2, type: 'triangle', overtoneRatio: 2, overtoneGain: 0.07 },
      { freq: 783.99, start: 0.36, duration: 0.2, gain: 0.21, type: 'sine', overtoneRatio: 2, overtoneGain: 0.08 },
      { freq: 1046.5, start: 0.5, duration: 0.42, gain: 0.22, type: 'sine', overtoneRatio: 2, overtoneGain: 0.07 },
    ],
    message: [
      { freq: 659.25, start: 0.0, duration: 0.15, gain: 0.18, type: 'triangle', overtoneRatio: 2, overtoneGain: 0.06 },
      { freq: 783.99, start: 0.12, duration: 0.16, gain: 0.19, type: 'sine', overtoneRatio: 2, overtoneGain: 0.06 },
      { freq: 1046.5, start: 0.24, duration: 0.32, gain: 0.2, type: 'sine', overtoneRatio: 2, overtoneGain: 0.05 },
    ],
  },
  // Crystal ascending chime (E5 - G#5 - B5 - E6)
  chime: {
    request: [
      { freq: 659.25, start: 0.0, duration: 0.22, gain: 0.19, type: 'sine', overtoneRatio: 2, overtoneGain: 0.06 },
      { freq: 830.61, start: 0.11, duration: 0.22, gain: 0.2, type: 'sine', overtoneRatio: 2, overtoneGain: 0.06 },
      { freq: 987.77, start: 0.22, duration: 0.26, gain: 0.21, type: 'sine', overtoneRatio: 2, overtoneGain: 0.06 },
      { freq: 1318.5, start: 0.34, duration: 0.45, gain: 0.2, type: 'sine', overtoneRatio: 1.5, overtoneGain: 0.05 },
    ],
    message: [
      { freq: 659.25, start: 0.0, duration: 0.18, gain: 0.18, type: 'sine', overtoneRatio: 2, overtoneGain: 0.05 },
      { freq: 987.77, start: 0.12, duration: 0.34, gain: 0.2, type: 'sine', overtoneRatio: 2, overtoneGain: 0.05 },
    ],
  },
  // Classic resonant school / desk bell
  bell: {
    request: [
      { freq: 880.0, start: 0.0, duration: 0.45, gain: 0.22, type: 'sine', overtoneRatio: 2.756, overtoneGain: 0.08 },
      { freq: 1174.66, start: 0.22, duration: 0.55, gain: 0.22, type: 'sine', overtoneRatio: 2.756, overtoneGain: 0.07 },
    ],
    message: [
      { freq: 1046.5, start: 0.0, duration: 0.48, gain: 0.22, type: 'sine', overtoneRatio: 2.756, overtoneGain: 0.07 },
    ],
  },
  // High-salience two-pulse admin priority alert
  urgent: {
    request: [
      { freq: 880.0, start: 0.0, duration: 0.11, gain: 0.22, type: 'triangle', overtoneRatio: 2, overtoneGain: 0.05 },
      { freq: 1174.66, start: 0.12, duration: 0.14, gain: 0.23, type: 'triangle', overtoneRatio: 2, overtoneGain: 0.05 },
      { freq: 880.0, start: 0.34, duration: 0.11, gain: 0.22, type: 'triangle', overtoneRatio: 2, overtoneGain: 0.05 },
      { freq: 1318.5, start: 0.46, duration: 0.26, gain: 0.24, type: 'triangle', overtoneRatio: 2, overtoneGain: 0.06 },
    ],
    message: [
      { freq: 880.0, start: 0.0, duration: 0.12, gain: 0.21, type: 'triangle', overtoneRatio: 2, overtoneGain: 0.05 },
      { freq: 1174.66, start: 0.14, duration: 0.22, gain: 0.22, type: 'triangle', overtoneRatio: 2, overtoneGain: 0.05 },
    ],
  },
  // Warm mellow marimba double-chime
  soft: {
    request: [
      { freq: 440.0, start: 0.0, duration: 0.18, gain: 0.18, type: 'sine', overtoneRatio: 3, overtoneGain: 0.03 },
      { freq: 554.37, start: 0.13, duration: 0.18, gain: 0.19, type: 'sine', overtoneRatio: 3, overtoneGain: 0.03 },
      { freq: 659.25, start: 0.26, duration: 0.32, gain: 0.19, type: 'sine', overtoneRatio: 3, overtoneGain: 0.025 },
    ],
    message: [
      { freq: 523.25, start: 0.0, duration: 0.16, gain: 0.17, type: 'sine', overtoneRatio: 3, overtoneGain: 0.025 },
      { freq: 659.25, start: 0.12, duration: 0.26, gain: 0.17, type: 'sine', overtoneRatio: 3, overtoneGain: 0.02 },
    ],
  },
};

const VIBRATE_PATTERNS: Record<AlertFeedbackKind, number[]> = {
  success: [60],
  info: [45, 40, 45],
  warning: [90, 60, 90],
  error: [140, 70, 140],
  incoming: [120, 60, 120, 60, 180],
  incoming_request: [140, 70, 140, 70, 200],
  incoming_message: [90, 50, 110],
};

function scheduleSteps(ctx: AudioContext, steps: ToneStep[], volumeScale: number, offsetSec = 0): void {
  const baseTime = ctx.currentTime + 0.015 + offsetSec;
  const master = ctx.createGain();
  master.gain.setValueAtTime(Math.min(1, Math.max(0.1, volumeScale)), baseTime);
  master.connect(ctx.destination);

  steps.forEach((step) => {
    const startAt = baseTime + step.start;
    const stopAt = startAt + step.duration;

    // Fundamental tone
    const osc = ctx.createOscillator();
    const gainNode = ctx.createGain();
    osc.type = step.type;
    osc.frequency.setValueAtTime(step.freq, startAt);

    gainNode.gain.setValueAtTime(0.0001, startAt);
    gainNode.gain.linearRampToValueAtTime(step.gain, startAt + Math.min(0.018, step.duration * 0.2));
    gainNode.gain.exponentialRampToValueAtTime(0.0001, stopAt);

    osc.connect(gainNode);
    gainNode.connect(master);
    osc.start(startAt);
    osc.stop(stopAt + 0.025);

    // Optional warm harmonic overtone
    if (step.overtoneRatio && step.overtoneGain) {
      const overOsc = ctx.createOscillator();
      const overGain = ctx.createGain();
      overOsc.type = 'sine';
      overOsc.frequency.setValueAtTime(step.freq * step.overtoneRatio, startAt);

      overGain.gain.setValueAtTime(0.0001, startAt);
      overGain.gain.linearRampToValueAtTime(
        step.overtoneGain,
        startAt + Math.min(0.012, step.duration * 0.15)
      );
      overGain.gain.exponentialRampToValueAtTime(0.0001, startAt + step.duration * 0.85);

      overOsc.connect(overGain);
      overGain.connect(master);
      overOsc.start(startAt);
      overOsc.stop(stopAt + 0.02);
    }
  });
}

function resolveSteps(kind: AlertFeedbackKind, preset: AlertSoundPreset): ToneStep[] {
  const bank = INCOMING_PRESETS[preset] || INCOMING_PRESETS.melody;
  if (kind === 'incoming_request' || kind === 'incoming') return bank.request;
  if (kind === 'incoming_message') return bank.message;
  return BASIC_TONE_PATTERNS[kind] || BASIC_TONE_PATTERNS.info;
}

export function playAlertSound(
  kind: AlertFeedbackKind,
  overrides?: {
    preset?: AlertSoundPreset;
    volume?: number;
    repeat?: boolean;
  }
): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const prefs = getAlertPreferences();
  const preset = overrides?.preset ?? prefs.soundPreset;
  const volume = overrides?.volume ?? prefs.volume;
  const shouldRepeat =
    overrides?.repeat ?? (kind === 'incoming_request' && prefs.repeatOnRequest);
  const steps = resolveSteps(kind, preset);

  const run = () => {
    try {
      scheduleSteps(ctx, steps, volume, 0);
      if (shouldRepeat) {
        const lastEnd = steps.reduce((mx, s) => Math.max(mx, s.start + s.duration), 0.5);
        scheduleSteps(ctx, steps, volume * 0.9, lastEnd + 0.32);
      }
    } catch {
      // Ignore Web Audio scheduling error
    }
  };

  try {
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(run)
        .catch(() => {
          // Autoplay blocked before first gesture
        });
    } else {
      run();
    }
  } catch {
    // Ignore autoplay restriction before first user gesture
  }
}

export function triggerDeviceVibration(kind: AlertFeedbackKind): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(VIBRATE_PATTERNS[kind] || VIBRATE_PATTERNS.info);
  } catch {
    // Ignore unsupported platform errors
  }
}

export function triggerNotificationFeedback(
  kind: AlertFeedbackKind = 'info',
  options?: { force?: boolean }
): void {
  const now = Date.now();
  // Prevent overlapping rapid audio spikes within 140ms unless forced
  if (!options?.force && now - lastFeedbackAt < 140) return;
  lastFeedbackAt = now;

  const { soundEnabled, vibrateEnabled } = getAlertPreferences();
  if (soundEnabled) playAlertSound(kind);
  if (vibrateEnabled) triggerDeviceVibration(kind);
}
