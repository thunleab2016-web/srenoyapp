import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Loader2,
  PenTool,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { UserSession } from '../types';
import { apiPost } from '../utils/api';
import { useUi } from './UiFeedback';

interface AccountProfileSecurityModalProps {
  open: boolean;
  onClose: () => void;
  user: UserSession;
  initialTab?: 'password' | 'signature';
  onSessionUpdated: (updatedUser: UserSession, freshAuthToken?: string) => void;
}

export const AccountProfileSecurityModal: React.FC<AccountProfileSecurityModalProps> = ({
  open,
  onClose,
  user,
  initialTab = 'password',
  onSessionUpdated,
}) => {
  const { notify, confirmAction } = useUi();
  const [tab, setTab] = useState<'password' | 'signature'>(initialTab);

  // Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  // Signature state
  const [signaturePreview, setSignaturePreview] = useState(user.signatureUrl || '');
  const [signatureLink, setSignatureLink] = useState('');
  const [fetchingLink, setFetchingLink] = useState(false);
  const [savingSignature, setSavingSignature] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setSignaturePreview(user.signatureUrl || '');
    setSignatureLink('');
  }, [open, initialTab, user.signatureUrl]);

  if (!open) return null;

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword.trim()) {
      notify('សូមបញ្ចូលលេខសម្ងាត់បច្ចុប្បន្ន!', 'warning');
      return;
    }
    if (newPassword.trim().length < 4 || newPassword.trim().length > 64) {
      notify('លេខសម្ងាត់ថ្មីត្រូវមានប្រវែងចាប់ពី ៤ ដល់ ៦៤ តួអក្សរ!', 'warning');
      return;
    }
    if (newPassword.trim() !== confirmPassword.trim()) {
      notify('ការបញ្ជាក់លេខសម្ងាត់ថ្មីមិនត្រូវគ្នាទេ!', 'warning');
      return;
    }
    if (newPassword.trim() === currentPassword.trim()) {
      notify('លេខសម្ងាត់ថ្មីត្រូវតែខុសពីលេខសម្ងាត់បច្ចុប្បន្ន!', 'warning');
      return;
    }

    setSavingPassword(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message?: string;
        authToken?: string;
        user?: UserSession;
      }>('/api/auth/change-password', {
        currentPassword: currentPassword.trim(),
        newPassword: newPassword.trim(),
      });
      if (res?.success) {
        if (res.user) {
          onSessionUpdated(res.user, res.authToken);
        }
        notify(res.message || 'បានប្ដូរលេខសម្ងាត់ផ្ទាល់ខ្លួនជោគជ័យ!', 'success');
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
      } else {
        notify(res?.message || 'មិនអាចប្ដូរលេខសម្ងាត់បានទេ!', 'error');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'មានបញ្ហាក្នុងការប្ដូរលេខសម្ងាត់!', 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleFetchFromLink = async (saveImmediately = false) => {
    const cleanUrl = signatureLink.trim();
    if (!cleanUrl) {
      notify('សូមបិទភ្ជាប់ Link រូបភាពហត្ថលេខា (Google Drive ឬ URL រូបភាព) ជាមុនសិន!', 'warning');
      return;
    }
    setFetchingLink(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message?: string;
        dataUrl?: string;
        user?: UserSession;
      }>('/api/auth/profile/fetch-signature-link', {
        url: cleanUrl,
        saveToProfile: saveImmediately,
      });
      if (res?.success && res.dataUrl) {
        setSignaturePreview(res.dataUrl);
        if (saveImmediately && res.user) {
          onSessionUpdated(res.user);
        }
        notify(res.message || 'បានទាញយករូបភាពហត្ថលេខាពី Link ជោគជ័យ!', 'success');
      } else {
        notify(res?.message || 'មិនអាចទាញយកហត្ថលេខាពី Link នេះបានទេ!', 'error');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'មានបញ្ហាក្នុងការទាញយកពី Link!', 'error');
    } finally {
      setFetchingLink(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      notify('សូមជ្រើសរើសរូបភាពហត្ថលេខាទំហំតូចជាង 2MB!', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSignaturePreview(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveSignature = async (valueToSave: string) => {
    setSavingSignature(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message?: string;
        signatureUrl?: string;
        user?: UserSession;
      }>('/api/auth/profile/signature', {
        signatureUrl: valueToSave,
      });
      if (res?.success) {
        setSignaturePreview(res.signatureUrl || '');
        if (res.user) {
          onSessionUpdated(res.user);
        } else {
          onSessionUpdated({ ...user, signatureUrl: res.signatureUrl || '' });
        }
        notify(res.message || 'បានរក្សាទុកហត្ថលេខាផ្ទាល់ខ្លួនជោគជ័យ!', 'success');
      } else {
        notify(res?.message || 'មិនអាចរក្សាទុកហត្ថលេខាបានទេ!', 'error');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'មានបញ្ហាក្នុងការរក្សាទុកហត្ថលេខា!', 'error');
    } finally {
      setSavingSignature(false);
    }
  };

  const handleClearSignature = async () => {
    const ok = await confirmAction('តើអ្នកពិតជាចង់លុបហត្ថលេខាឌីជីថលផ្ទាល់ខ្លួនចេញពីគណនីមែនទេ?');
    if (!ok) return;
    await handleSaveSignature('');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden pb-safe sm:pb-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-slate-900 text-white px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-600/80 flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-sm truncate">
                គណនីផ្ទាល់ខ្លួន · ប្ដូរលេខសម្ងាត់ & ហត្ថលេខា
              </div>
              <div className="text-[11px] text-slate-300 truncate">
                {user.nameKh} {user.duty ? `· ${user.duty}` : ''}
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

        {/* Tab Switcher */}
        <div className="px-4 sm:px-5 pt-3 pb-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTab('password')}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
              tab === 'password'
                ? 'bg-teal-700 text-white'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>ប្ដូរលេខសម្ងាត់ផ្ទាល់ខ្លួន</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('signature')}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
              tab === 'signature'
                ? 'bg-teal-700 text-white'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            <span>ហត្ថលេខាផ្ទាល់ខ្លួន (ពី Link)</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 text-xs space-y-4">
          {tab === 'password' ? (
            <form onSubmit={handleChangePassword} className="space-y-3.5">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-[11.5px] text-slate-700">
                បុគ្គលិកគ្រប់រូបអាចប្ដូរលេខសម្ងាត់ផ្ទាល់ខ្លួនបានគ្រប់ពេល ដោយផ្ទៀងផ្ទាត់លេខសម្ងាត់បច្ចុប្បន្នជាមុនសិន (ប្រវែង ៤–៦៤ តួអក្សរ)។
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                  លេខសម្ងាត់បច្ចុប្បន្ន *
                </label>
                <div className="relative">
                  <input
                    type={showCurrent ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="បញ្ចូលលេខសម្ងាត់បច្ចុប្បន្ន..."
                    autoComplete="current-password"
                    className="w-full pl-3 pr-10 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 font-mono-num"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrent((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
                    aria-label="បង្ហាញ ឬលាក់"
                  >
                    {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                  លេខសម្ងាត់ថ្មី *
                </label>
                <div className="relative">
                  <input
                    type={showNew ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="យ៉ាងតិច ៤ តួអក្សរ..."
                    autoComplete="new-password"
                    className="w-full pl-3 pr-10 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 font-mono-num"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
                    aria-label="បង្ហាញ ឬលាក់"
                  >
                    {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                  បញ្ជាក់លេខសម្ងាត់ថ្មី *
                </label>
                <input
                  type={showNew ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="បញ្ចូលលេខសម្ងាត់ថ្មីម្ដងទៀត..."
                  autoComplete="new-password"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 font-mono-num"
                />
              </div>

              <div className="pt-1 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold"
                >
                  បិទ
                </button>
                <button
                  type="submit"
                  disabled={savingPassword}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-bold"
                >
                  {savingPassword ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  <span>{savingPassword ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកលេខសម្ងាត់ថ្មី'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-[11.5px] text-slate-700">
                អ្នកអាចបិទភ្ជាប់តំណភ្ជាប់ Link (ឧ. Google Drive ឬ URL រូបភាព PNG/JPG) ដើម្បីទាញយកហត្ថលេខាឌីជីថលមកប្រើលើទម្រង់ឯកសារ ឬបញ្ចូលរូបភាពដោយផ្ទាល់។
              </div>

              {/* Preview Box */}
              <div className="border border-slate-200 rounded-xl p-3 bg-white flex flex-col items-center justify-center min-h-[110px] gap-2">
                {signaturePreview ? (
                  <>
                    <img
                      src={signaturePreview}
                      alt={`ហត្ថលេខា ${user.nameKh}`}
                      referrerPolicy="no-referrer"
                      className="max-h-20 max-w-[220px] object-contain"
                    />
                    <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>មានរូបភាពហត្ថលេខាត្រៀមប្រើប្រាស់</span>
                    </div>
                  </>
                ) : (
                  <div className="text-slate-400 text-center">
                    មិនទាន់មានរូបភាពហត្ថលេខាផ្ទាល់ខ្លួននៅឡើយទេ
                  </div>
                )}
              </div>

              {/* Fetch from Link */}
              <div className="space-y-2 border border-slate-200 rounded-xl p-3 bg-slate-50/70">
                <label className="block font-bold text-slate-800">
                  ទាញយកហត្ថលេខាពី Link (Google Drive / URL រូបភាព)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="url"
                      value={signatureLink}
                      onChange={(e) => setSignatureLink(e.target.value)}
                      placeholder="https://drive.google.com/file/d/... ឬ https://..."
                      className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={fetchingLink || savingSignature}
                    onClick={() => handleFetchFromLink(false)}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white font-bold whitespace-nowrap shrink-0"
                  >
                    {fetchingLink ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Link2 className="w-3.5 h-3.5" />
                    )}
                    <span>{fetchingLink ? 'កំពុងទាញ...' : 'ទាញយកមើល'}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  សម្គាល់៖ សម្រាប់ Google Drive សូមបើកសិទ្ធិ «Anyone with the link can view» មុននឹងទាញយក។
                </p>
              </div>

              {/* Direct Upload + Save/Clear */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer font-semibold text-slate-700">
                    <Upload className="w-3.5 h-3.5" />
                    <span>បញ្ចូលពីឧបករណ៍</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                  {signaturePreview && (
                    <button
                      type="button"
                      disabled={savingSignature}
                      onClick={handleClearSignature}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>លុបហត្ថលេខា</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={savingSignature || !signaturePreview}
                  onClick={() => handleSaveSignature(signaturePreview)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white font-bold"
                >
                  {savingSignature ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  <span>{savingSignature ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកហត្ថលេខា'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
