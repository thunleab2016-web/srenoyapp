import React from 'react';
import { BellRing, Music2, Play, Repeat, Volume2, VolumeX } from 'lucide-react';
import { ALERT_SOUND_PRESETS, type AlertSoundPreset } from '../utils/alertFeedback';
import { toKhmerNum } from '../utils/khmer';
import { useUi } from './UiFeedback';

export function AudioAlertSettingsCard() {
  const {
    soundEnabled,
    setSoundEnabled,
    soundPreset,
    setSoundPreset,
    soundVolume,
    setSoundVolume,
    repeatOnRequest,
    setRepeatOnRequest,
    playTestAlert,
  } = useUi();

  const volumePercent = Math.round(soundVolume * 100);

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3 text-xs">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <div
            className={`p-1.5 rounded-lg shrink-0 mt-0.5 ${
              soundEnabled ? 'bg-blue-700 text-white' : 'bg-slate-300 text-slate-700'
            }`}
          >
            <Music2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
              <span>សំឡេងតន្ត្រី និងសញ្ញាសំឡេងជូនដំណឹង (Audio Alert)</span>
              <span aria-hidden="true" className="text-slate-400">
                ·
              </span>
              <span
                className={`font-bold ${
                  soundEnabled ? 'text-emerald-700' : 'text-slate-500'
                }`}
              >
                {soundEnabled ? 'កំពុងបើក' : 'បានបិទ'}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
              បន្លឺសំឡេងតន្ត្រីខ្លីដោយស្វ័យប្រវត្តិ នៅពេលមានពាក្យសុំច្បាប់ សំណើបណ្ណាល័យ សំណើសម្ភារៈ ឬសារជូនដំណឹងថ្មីចូលមកប្រព័ន្ធ។
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setSoundEnabled(!soundEnabled)}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold text-xs whitespace-nowrap shrink-0 transition-colors ${
            soundEnabled
              ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
              : 'bg-slate-700 hover:bg-slate-800 text-white'
          }`}
        >
          {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          <span>{soundEnabled ? 'បើកសំឡេង' : 'បិទសំឡេង'}</span>
        </button>
      </div>

      {/* Melody Preset Picker */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-bold text-slate-700">
          ជ្រើសរើសបទភ្លេង / សញ្ញាសំឡេង (ចុចដើម្បីស្ដាប់សាកល្បង)
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
          {ALERT_SOUND_PRESETS.map((preset) => {
            const active = soundPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => setSoundPreset(preset.id as AlertSoundPreset)}
                className={`text-left px-2.5 py-2 rounded-xl border transition-colors ${
                  active
                    ? 'bg-blue-700 border-blue-700 text-white shadow-xs'
                    : 'bg-white border-slate-200 text-slate-800 hover:border-blue-300 hover:bg-blue-50/60'
                }`}
              >
                <div className="font-bold text-[11px] truncate">{preset.label}</div>
                <div
                  className={`text-[10px] truncate mt-0.5 ${
                    active ? 'text-blue-100' : 'text-slate-500'
                  }`}
                >
                  {preset.subtitle}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Volume + Repeat + Test Action Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
        <div className="flex flex-wrap items-center gap-3 min-w-0 flex-1">
          <label className="flex items-center gap-2 min-w-[170px] flex-1 max-w-[230px]">
            <Volume2 className="w-3.5 h-3.5 text-slate-600 shrink-0" />
            <span className="text-[11px] font-semibold text-slate-700 whitespace-nowrap">កម្រិតសំឡេង</span>
            <input
              type="range"
              min={15}
              max={100}
              step={5}
              value={volumePercent}
              onChange={(e) => setSoundVolume(Number(e.target.value) / 100)}
              aria-label="កម្រិតសំឡេងជូនដំណឹង"
              className="w-full accent-blue-700 cursor-pointer"
            />
            <span className="text-[11px] font-bold text-slate-800 tabular-nums w-9 text-right shrink-0">
              {toKhmerNum(volumePercent)}%
            </span>
          </label>

          <button
            type="button"
            onClick={() => setRepeatOnRequest(!repeatOnRequest)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors ${
              repeatOnRequest
                ? 'bg-amber-50 border-amber-300 text-amber-900'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Repeat className="w-3.5 h-3.5 shrink-0" />
            <span>បន្លឺ ២ ដងពេលមានសំណើថ្មី៖ {repeatOnRequest ? 'បើក' : 'បិទ'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => playTestAlert('incoming_request')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-blue-300 bg-white hover:bg-blue-50 text-blue-800 font-bold text-[11px] whitespace-nowrap shrink-0 transition-colors"
          >
            <BellRing className="w-3.5 h-3.5 shrink-0" />
            <span>សាកសំឡេងសំណើថ្មី</span>
          </button>
          <button
            type="button"
            onClick={() => playTestAlert('incoming_message')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 font-bold text-[11px] whitespace-nowrap shrink-0 transition-colors"
          >
            <Play className="w-3 h-3 shrink-0" />
            <span>សាកសំឡេងសារថ្មី</span>
          </button>
        </div>
      </div>
    </div>
  );
}
