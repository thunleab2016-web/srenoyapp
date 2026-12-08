import React from 'react';
import { Calendar, RefreshCw } from 'lucide-react';
import { getKhmerFormattedDates } from '../utils/khmer.ts';

interface KhmerDateInputProps {
  dateValue: string; // YYYY-MM-DD
  lunarValue?: string;
  solarValue?: string;
  placeShort?: string;
  dateLabel?: string;
  lunarLabel?: string;
  solarLabel?: string;
  compact?: boolean;
  showLunarAndSolarInputs?: boolean;
  onChange: (next: { date: string; lunarDate: string; solarDate: string }) => void;
}

export const KhmerDateInput: React.FC<KhmerDateInputProps> = ({
  dateValue,
  lunarValue = '',
  solarValue = '',
  placeShort = 'ស្រែណូយ',
  dateLabel = 'ថ្ងៃខែឆ្នាំសូរិយគតិ (រើសប្រតិទិន)',
  lunarLabel = 'កាលបរិច្ឆេទចន្ទគតិ (ស្វ័យប្រវត្តិ)',
  solarLabel = 'កាលបរិច្ឆេទសូរិយគតិផ្លូវការ',
  compact = false,
  showLunarAndSolarInputs = true,
  onChange,
}) => {
  const handlePickDate = (nextYmd: string) => {
    const clean = nextYmd.trim();
    if (!clean) {
      onChange({ date: '', lunarDate: lunarValue, solarDate: solarValue });
      return;
    }
    const { lunarLine, solarLine } = getKhmerFormattedDates(clean, placeShort);
    onChange({
      date: clean,
      lunarDate: lunarLine,
      solarDate: solarLine,
    });
  };

  const handleSyncNow = () => {
    const base = dateValue && /^\d{4}-\d{2}-\d{2}/.test(dateValue) ? dateValue : new Date();
    const { lunarLine, solarLine } = getKhmerFormattedDates(base, placeShort);
    const fallbackYmd =
      typeof base === 'string'
        ? base.slice(0, 10)
        : new Date().toISOString().slice(0, 10);
    onChange({
      date: fallbackYmd,
      lunarDate: lunarLine,
      solarDate: solarLine,
    });
  };

  const previewDates =
    dateValue && /^\d{4}-\d{2}-\d{2}/.test(dateValue)
      ? getKhmerFormattedDates(dateValue, placeShort)
      : null;

  return (
    <div className={compact ? 'space-y-1.5' : 'space-y-2'}>
      <div>
        <div className="flex items-center justify-between gap-2 mb-1">
          <label className="text-[11px] font-bold text-slate-600 flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5 text-teal-600 shrink-0" />
            <span>{dateLabel}</span>
          </label>
          <button
            type="button"
            onClick={handleSyncNow}
            className="text-[10px] font-bold text-teal-700 hover:text-teal-800 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-teal-50 border border-teal-200 transition-transform active:scale-95"
            title="បំប្លែងថ្ងៃសូរិយគតិទៅជាចន្ទគតិស្វ័យប្រវត្តិ"
          >
            <RefreshCw className="w-2.5 h-2.5" />
            បំប្លែងចន្ទគតិ
          </button>
        </div>
        <input
          type="date"
          value={dateValue ? dateValue.slice(0, 10) : ''}
          onChange={(e) => handlePickDate(e.target.value)}
          className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-teal-500 outline-none"
        />
        {!showLunarAndSolarInputs && (lunarValue || previewDates) && (
          <div className="mt-1 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-700 space-y-0.5">
            <div className="font-semibold text-teal-800">
              🌙 {lunarValue || previewDates?.lunarLine}
            </div>
            {(solarValue || previewDates?.solarLine) && (
              <div className="text-[10px] text-slate-500">
                ☀️ {solarValue || previewDates?.solarLine}
              </div>
            )}
          </div>
        )}
      </div>

      {showLunarAndSolarInputs && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              {lunarLabel}
            </label>
            <input
              type="text"
              value={lunarValue}
              onChange={(e) =>
                onChange({
                  date: dateValue,
                  lunarDate: e.target.value,
                  solarDate: solarValue,
                })
              }
              placeholder="ថ្ងៃ... ខែ... ព.ស...."
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:ring-2 focus:ring-teal-500 outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              {solarLabel}
            </label>
            <input
              type="text"
              value={solarValue}
              onChange={(e) =>
                onChange({
                  date: dateValue,
                  lunarDate: lunarValue,
                  solarDate: e.target.value,
                })
              }
              placeholder={`${placeShort}, ថ្ងៃទី... ខែ... ឆ្នាំ...`}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:ring-2 focus:ring-teal-500 outline-none"
            />
          </div>
        </div>
      )}
    </div>
  );
};
