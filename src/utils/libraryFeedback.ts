// Audio + Haptic Vibration Feedback utility for Library interactions

const STORAGE_KEY = 'sraenoy_library_feedback_enabled';

let sharedAudioCtx: AudioContext | null = null;

function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function isLibraryFeedbackEnabled(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return true;
    return raw === '1';
  } catch {
    return true;
  }
}

export function setLibraryFeedbackEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage failures
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  volume = 0.08,
  type: OscillatorType = 'sine'
) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export type LibraryFeedbackKind = 'tap' | 'scan' | 'success' | 'error' | 'welcome';

export function playLibraryFeedback(kind: LibraryFeedbackKind = 'tap'): void {
  if (!isLibraryFeedbackEnabled()) return;

  // 1. Haptic Vibration
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      if (kind === 'tap') navigator.vibrate(18);
      else if (kind === 'scan') navigator.vibrate([35, 25, 35]);
      else if (kind === 'success') navigator.vibrate([45, 35, 70]);
      else if (kind === 'error') navigator.vibrate([90, 45, 90]);
      else if (kind === 'welcome') navigator.vibrate([40, 30, 40, 30, 90]);
    }
  } catch {
    // ignore vibration errors on unsupported browsers
  }

  // 2. Web Audio Tone
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;

    if (kind === 'tap') {
      playTone(ctx, 640, 0, 0.045, 0.05, 'triangle');
    } else if (kind === 'scan') {
      playTone(ctx, 1180, 0, 0.07, 0.08, 'sine');
      playTone(ctx, 1580, 0.075, 0.09, 0.08, 'sine');
    } else if (kind === 'success') {
      playTone(ctx, 523.25, 0, 0.11, 0.08, 'sine');
      playTone(ctx, 659.25, 0.09, 0.11, 0.08, 'sine');
      playTone(ctx, 783.99, 0.18, 0.18, 0.09, 'sine');
    } else if (kind === 'error') {
      playTone(ctx, 260, 0, 0.12, 0.08, 'sawtooth');
      playTone(ctx, 195, 0.13, 0.16, 0.08, 'sawtooth');
    } else if (kind === 'welcome') {
      // Celebratory Khmer pentatonic arpeggio
      const notes = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
      notes.forEach((n, idx) => {
        playTone(ctx, n, idx * 0.09, 0.22, 0.08, 'triangle');
      });
    }
  } catch {
    // ignore audio playback restrictions
  }
}
