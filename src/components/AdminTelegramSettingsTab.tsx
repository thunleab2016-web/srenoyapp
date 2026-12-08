import React, { useState } from 'react';
import {
  BellRing,
  Check,
  Clock,
  Copy,
  FileCheck2,
  Send,
  Webhook,
} from 'lucide-react';
import type { AppSettings } from '../types';
import { apiPost } from '../utils/api';
import { useUi } from './UiFeedback';

interface AdminTelegramSettingsTabProps {
  form: AppSettings;
  setForm: React.Dispatch<React.SetStateAction<AppSettings>>;
}

const SAMPLE_PAYLOAD = `{
  "event": "LATE_ATTENDANCE | NEW_LEAVE_REQUEST",
  "orgName": "វិទ្យាល័យ ស្រែណូយ",
  "timestamp": "2026-11-21 07:22:15",
  "chat_id": "-1001234567890",
  "parse_mode": "HTML",
  "text": "🟠 ជូនដំណឹងចុះវត្តមានយឺត...",
  "data": {
    "employee": "ឈ្មោះបុគ្គលិក",
    "status": "មកយឺត ២២ នាទី"
  }
}`;

export function AdminTelegramSettingsTab({ form, setForm }: AdminTelegramSettingsTabProps) {
  const { notify } = useUi();
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedPayload, setCopiedPayload] = useState(false);
  const [showSample, setShowSample] = useState(false);

  const enabled = Boolean(form.telegramEnabled);
  const notifyLate = form.telegramNotifyLate !== false;
  const notifyLeave = form.telegramNotifyLeave !== false;

  const handleTestWebhook = async () => {
    const url = String(form.telegramWebhookUrl || '').trim();
    if (url && !/^https:\/\//i.test(url)) {
      notify('តំណ Webhook ត្រូវតែចាប់ផ្ដើមដោយ https:// ដើម្បីសុវត្ថិភាព!', 'warning');
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await apiPost<{
        success: boolean;
        message: string;
        sentAt?: string;
      }>('/api/settings/telegram-test', {
        webhookUrl: url,
        chatId: String(form.telegramChatId || '').trim(),
      });
      if (res.success) {
        setTestResult({ ok: true, text: res.message || 'បានផ្ញើសារសាកល្បងទៅ Telegram Webhook ជោគជ័យ!' });
        setForm((prev) => ({
          ...prev,
          telegramLastSentAt: res.sentAt || prev.telegramLastSentAt,
          telegramLastStatus: 'ជោគជ័យ (សាកល្បង)',
        }));
        notify(res.message || 'បានផ្ញើសារសាកល្បងជោគជ័យ!', 'success');
      } else {
        setTestResult({ ok: false, text: res.message || 'ការផ្ញើសារសាកល្បងបរាជ័យ!' });
        notify(res.message || 'ការផ្ញើសារសាកល្បងបរាជ័យ!', 'error');
      }
    } catch (err: any) {
      const msg = err?.message || 'មិនអាចតភ្ជាប់ទៅ Telegram Webhook បានទេ!';
      setTestResult({ ok: false, text: msg });
      notify(msg, 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleCopyPayload = async () => {
    try {
      await navigator.clipboard.writeText(SAMPLE_PAYLOAD);
      setCopiedPayload(true);
      setTimeout(() => setCopiedPayload(false), 1800);
    } catch {
      notify('មិនអាចចម្លងគំរូ JSON បានទេ!', 'warning');
    }
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Header & Master Toggle */}
      <div className="border border-slate-200 rounded-xl p-4 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Send className="w-4 h-4 text-sky-700 shrink-0" />
            <span>ជូនដំណឹងតាម Telegram សម្រាប់អ្នកគ្រប់គ្រង (Webhook)</span>
          </div>
          <p className="text-[11px] text-slate-500">
            ផ្ញើសារជូនដំណឹងដោយស្វ័យប្រវត្តិទៅកាន់ Telegram របស់អ្នកគ្រប់គ្រងតាមរយៈ HTTPS Webhook នៅពេលមានការចុះវត្តមានយឺត ឬមានសំណើពាក្យសុំច្បាប់ថ្មី។
          </p>
        </div>

        <label className="inline-flex items-center gap-2.5 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer shrink-0 select-none">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setForm((prev) => ({ ...prev, telegramEnabled: e.target.checked }))}
            className="w-4 h-4 rounded text-sky-700"
          />
          <span className="font-bold text-slate-800 whitespace-nowrap">
            {enabled ? 'កំពុងបើកដំណើរការ' : 'បានបិទ'}
          </span>
        </label>
      </div>

      {/* Main 2-column Configuration Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Webhook Destination Settings */}
        <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/70 space-y-3">
          <div className="flex items-center gap-1.5 font-bold text-slate-900">
            <Webhook className="w-4 h-4 text-slate-700 shrink-0" />
            <span>ការកំណត់តំណ Webhook និងគោលដៅ Telegram</span>
          </div>

          <div>
            <label
              htmlFor="telegram-webhook-url"
              className="block text-[11px] font-semibold text-slate-700 mb-1"
            >
              តំណ HTTPS Webhook URL (Make / n8n / Zapier / Apps Script / Custom)
            </label>
            <input
              id="telegram-webhook-url"
              type="url"
              value={form.telegramWebhookUrl || ''}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, telegramWebhookUrl: e.target.value }))
              }
              placeholder="https://hook.eu2.make.com/... ឬ https://script.google.com/macros/s/.../exec"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono-num text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-sky-600"
            />
            <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
              ត្រូវប្រើតែតំណ <span className="font-mono font-semibold text-slate-700">https://</span> ប៉ុណ្ណោះ។ ប្រព័ន្ធនឹងផ្ញើទិន្នន័យជា <span className="font-mono">POST JSON</span> (មានទាំង <span className="font-mono">text</span> ជាភាសាខ្មែរ និងទិន្នន័យលម្អិត)។
            </p>
          </div>

          <div>
            <label
              htmlFor="telegram-chat-id"
              className="block text-[11px] font-semibold text-slate-700 mb-1"
            >
              Telegram Chat ID / Group ID (ជាជម្រើស — ភ្ជាប់ក្នុង Payload)
            </label>
            <input
              id="telegram-chat-id"
              type="text"
              value={form.telegramChatId || ''}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, telegramChatId: e.target.value }))
              }
              placeholder="ឧ. -1001234567890 ឬ 123456789"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono-num text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-sky-600"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              បើ Webhook របស់អ្នកត្រូវការ <span className="font-mono">chat_id</span> ដើម្បីបញ្ជូនបន្តទៅកាន់ក្រុម Telegram អ្នកគ្រប់គ្រង សូមបំពេញលេខសម្គាល់ក្រុមនៅទីនេះ។
            </p>
          </div>

          <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={testing}
              onClick={handleTestWebhook}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-bold whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{testing ? 'កំពុងផ្ញើសារសាកល្បង...' : 'ផ្ញើសារសាកល្បង (Test Webhook)'}</span>
            </button>

            {form.telegramLastSentAt && (
              <div className="text-[11px] text-slate-500 font-mono-num tabular-nums">
                ផ្ញើចុងក្រោយ៖ {form.telegramLastSentAt}
                {form.telegramLastStatus ? ` (${form.telegramLastStatus})` : ''}
              </div>
            )}
          </div>

          {testResult && (
            <div
              className={`rounded-lg border px-3 py-2 text-[11px] font-semibold ${
                testResult.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {testResult.text}
            </div>
          )}
        </div>

        {/* Trigger Conditions & Payload Guide */}
        <div className="space-y-3">
          <div className="border border-slate-200 rounded-xl p-4 bg-white space-y-3">
            <div className="flex items-center gap-1.5 font-bold text-slate-900">
              <BellRing className="w-4 h-4 text-amber-600 shrink-0" />
              <span>ព្រឹត្តិការណ៍ដែលត្រូវផ្ញើសារជូនដំណឹង</span>
            </div>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
              <label className="flex items-start gap-3 p-3 bg-white hover:bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifyLate}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, telegramNotifyLate: e.target.checked }))
                  }
                  className="w-4 h-4 mt-0.5 rounded text-amber-600 shrink-0"
                />
                <div className="space-y-0.5 min-w-0">
                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>ជូនដំណឹងពេលមានការចុះវត្តមានយឺត</span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    ផ្ញើសារភ្លាមៗពេលបុគ្គលិកចុះវត្តមាន «ចូល» យឺតជាងម៉ោងកំណត់ រួមមានឈ្មោះបុគ្គលិក វេន ម៉ោងចូល ចំនួននាទីយឺត និងវិធីសាស្ត្រចុះវត្តមាន។
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 bg-white hover:bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifyLeave}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, telegramNotifyLeave: e.target.checked }))
                  }
                  className="w-4 h-4 mt-0.5 rounded text-blue-700 shrink-0"
                />
                <div className="space-y-0.5 min-w-0">
                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                    <FileCheck2 className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                    <span>ជូនដំណឹងពេលមានសំណើពាក្យសុំច្បាប់ថ្មី</span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    ផ្ញើសារភ្លាមៗពេលបុគ្គលិកដាក់ពាក្យសុំច្បាប់ថ្មី រួមមានឈ្មោះបុគ្គលិក ប្រភេទច្បាប់ កាលបរិច្ឆេទ ចំនួនថ្ងៃ និងមូលហេតុសុំច្បាប់។
                  </p>
                </div>
              </label>
            </div>
          </div>

          {/* Collapsible Webhook Payload Format Reference */}
          <div className="border border-slate-200 rounded-xl bg-slate-50/70 overflow-hidden">
            <div className="px-4 py-2.5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowSample((s) => !s)}
                className="font-bold text-slate-800 hover:text-slate-950 text-left"
              >
                {showSample ? '▼' : '▶'} គំរូទម្រង់ JSON Payload សម្រាប់ភ្ជាប់ Webhook
              </button>
              <button
                type="button"
                onClick={handleCopyPayload}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 whitespace-nowrap shrink-0"
              >
                {copiedPayload ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-700" />
                    <span>បានចម្លង</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>ចម្លង JSON</span>
                  </>
                )}
              </button>
            </div>
            {showSample && (
              <pre className="px-4 pb-3 pt-1 text-[11px] font-mono text-slate-700 overflow-x-auto border-t border-slate-200 bg-white">
                {SAMPLE_PAYLOAD}
              </pre>
            )}
          </div>
        </div>
      </div>

      <div className="text-[11px] text-slate-500">
        ចំណាំ៖ សូមចុចប៊ូតុង <b className="text-slate-800">«រក្សាទុកការកំណត់»</b> ខាងក្រោម បន្ទាប់ពីបញ្ចូលតំណ Webhook ឬប្ដូរជម្រើសជូនដំណឹង ដើម្បីឱ្យការកំណត់មានប្រសិទ្ធភាព។
      </div>
    </div>
  );
}
