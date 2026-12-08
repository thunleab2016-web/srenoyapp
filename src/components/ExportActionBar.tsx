import React, { useRef, useState } from 'react';
import {
  FileSpreadsheet,
  FileDown,
  Upload,
  Printer,
  Image as ImageIcon,
  Share2,
  X,
  Copy,
  Check,
  Send,
  Mail,
  MessageCircle,
  Loader2,
} from 'lucide-react';
import {
  exportElementAsJpg,
  exportElementAsPng,
  exportElementToJpgFile,
  exportElementToPdf,
  exportElementToPdfFile,
  printElementTarget,
} from '../utils/export';
import type { UserSession } from '../types';
import { confirmClearModuleAfterExport, type ClearAuthHints } from '../utils/exportClear';
import { withAutoLogoutSuspended } from '../utils/sessionGuard';
import { useUi } from './UiFeedback';

export interface SharePayload {
  title: string;
  text: string;
  fileName: string;
  printRef?: React.RefObject<HTMLElement | null>;
  orientation?: 'portrait' | 'landscape';
  onExportExcel?: () => void;
}

export const ShareModal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  text: string;
  fileName: string;
  printRef?: React.RefObject<HTMLElement | null>;
  orientation?: 'portrait' | 'landscape';
  onExportExcel?: () => void;
}> = ({ open, onClose, title, text, fileName, printRef, orientation = 'portrait', onExportExcel }) => {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [preparedFile, setPreparedFile] = useState<{ kind: 'jpg' | 'pdf'; file: File } | null>(null);

  if (!open) return null;

  const shareTextFull = `${title}\n${text}\n${typeof window !== 'undefined' ? window.location.href : ''}`.trim();
  const encodedText = encodeURIComponent(`${title}\n${text}`);
  const encodedUrl = encodeURIComponent(typeof window !== 'undefined' ? window.location.href : '');
  const encodedSubject = encodeURIComponent(title);

  const shareCachedFileImmediately = async (target: { kind: 'jpg' | 'pdf'; file: File }) => {
    try {
      await withAutoLogoutSuspended(
        () => navigator.share({ title, text, files: [target.file] }),
        60_000
      );
      setStatusMsg(`បានចែករំលែកឯកសារ ${target.kind.toUpperCase()} ជោគជ័យ!`);
      setPreparedFile(null);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setStatusMsg('ឧបករណ៍មិនអាចបើកផ្ទាំងចែករំលែកឯកសារបានទេ — សូមទាញយកឯកសារខាងក្រោមរួចផ្ញើតាម Telegram/WhatsApp!');
      }
    }
  };

  const handleNativeShare = async (kind: 'jpg' | 'pdf' | 'text') => {
    if (
      (kind === 'jpg' || kind === 'pdf') &&
      preparedFile &&
      preparedFile.kind === kind &&
      typeof navigator !== 'undefined' &&
      'share' in navigator &&
      navigator.canShare?.({ files: [preparedFile.file] })
    ) {
      await shareCachedFileImmediately(preparedFile);
      return;
    }

    setBusy(true);
    setStatusMsg('');
    try {
      if (typeof navigator !== 'undefined' && 'share' in navigator) {
        if (kind === 'jpg' && printRef?.current) {
          const jpgRes = await exportElementToJpgFile(printRef.current, fileName);
          if (jpgRes && navigator.canShare?.({ files: [jpgRes.file] })) {
            try {
              await withAutoLogoutSuspended(
                () => navigator.share({ title, text, files: [jpgRes.file] }),
                60_000
              );
              setStatusMsg('បានចែករំលែកឯកសារ JPG ជោគជ័យ!');
              setPreparedFile(null);
              return;
            } catch (shareErr: any) {
              if (shareErr?.name === 'NotAllowedError') {
                setPreparedFile({ kind: 'jpg', file: jpgRes.file });
                setStatusMsg('ឯកសារ JPG រួចរាល់! សូមចុចប៊ូតុងពណ៌បៃតងខាងក្រោមម្ដងទៀតដើម្បីបើកផ្ទាំងចែករំលែកនៅលើទូរស័ព្ទ។');
                return;
              }
              throw shareErr;
            }
          }
        }
        if (kind === 'pdf' && printRef?.current) {
          const pdfFile = await exportElementToPdfFile(printRef.current, fileName, orientation);
          if (pdfFile && navigator.canShare?.({ files: [pdfFile] })) {
            try {
              await withAutoLogoutSuspended(
                () => navigator.share({ title, text, files: [pdfFile] }),
                60_000
              );
              setStatusMsg('បានចែករំលែកឯកសារ PDF ជោគជ័យ!');
              setPreparedFile(null);
              return;
            } catch (shareErr: any) {
              if (shareErr?.name === 'NotAllowedError') {
                setPreparedFile({ kind: 'pdf', file: pdfFile });
                setStatusMsg('ឯកសារ PDF រួចរាល់! សូមចុចប៊ូតុងពណ៌បៃតងខាងក្រោមម្ដងទៀតដើម្បីបើកផ្ទាំងចែករំលែកនៅលើទូរស័ព្ទ។');
                return;
              }
              throw shareErr;
            }
          }
        }
        await withAutoLogoutSuspended(
          () =>
            navigator.share({
              title,
              text,
              url: typeof window !== 'undefined' ? window.location.href : undefined,
            }),
          60_000
        );
        setStatusMsg('បានចែករំលែកជោគជ័យ!');
      } else {
        setStatusMsg('កម្មវិធីរុករកនេះមិនគាំទ្រ Native Share ទេ — សូមជ្រើសកម្មវិធីខាងក្រោម ឬទាញយកឯកសារ!');
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setStatusMsg('សូមប្រើប៊ូតុង Telegram / WhatsApp / Email ឬទាញយកឯកសារខាងក្រោម!');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(shareTextFull);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setStatusMsg('មិនអាចចម្លងដោយស្វ័យប្រវត្តិបានទេ');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full max-h-[90vh] flex flex-col overflow-hidden pb-safe sm:pb-0">
        <div className="px-5 py-3.5 bg-gradient-to-r from-teal-700 to-emerald-600 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Share2 className="w-4 h-4" />
            ចែករំលែកទិន្នន័យទៅកម្មវិធីផ្សេងៗ
          </div>
          <button
            type="button"
            onClick={() => {
              setPreparedFile(null);
              onClose();
            }}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-white/20 text-white"
            aria-label="បិទ"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-700 space-y-1">
            <div className="font-bold text-slate-900">{title}</div>
            <div className="text-slate-600 whitespace-pre-line">{text}</div>
          </div>

          {statusMsg && (
            <div className="text-xs px-3 py-2 rounded-lg bg-teal-50 border border-teal-200 text-teal-800">
              {statusMsg}
            </div>
          )}

          {preparedFile && (
            <button
              type="button"
              onClick={() => void shareCachedFileImmediately(preparedFile)}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md animate-pulse"
            >
              <Share2 className="w-4 h-4" />
              ចែករំលែកឯកសារ {preparedFile.kind.toUpperCase()} ឥឡូវនេះ
            </button>
          )}

          <div className="space-y-2">
            <div className="text-[11px] font-bold text-slate-500 uppercase">ចែករំលែកដោយផ្ទាល់ (Web Share)</div>
            <div className="grid grid-cols-3 gap-2">
              {printRef && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleNativeShare('jpg')}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold disabled:opacity-60"
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImageIcon className="w-3.5 h-3.5" />}
                    JPG
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleNativeShare('pdf')}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-60"
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
                    PDF
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleNativeShare('text')}
                className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold disabled:opacity-60 ${
                  printRef ? '' : 'col-span-3'
                }`}
              >
                <Share2 className="w-3.5 h-3.5" />
                កម្មវិធីក្នុងឧបករណ៍
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-bold text-slate-500 uppercase">ផ្ញើតាមបណ្ដាញសង្គម / អ៊ីមែល</div>
            <div className="grid grid-cols-3 gap-2">
              <a
                href={`https://t.me/share/url?url=${encodedUrl}&text=${encodedText}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-bold"
              >
                <Send className="w-3.5 h-3.5" />
                Telegram
              </a>
              <a
                href={`https://wa.me/?text=${encodedText}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                WhatsApp
              </a>
              <a
                href={`mailto:?subject=${encodedSubject}&body=${encodedText}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
              >
                <Mail className="w-3.5 h-3.5" />
                Email
              </a>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-bold text-slate-500 uppercase">ទាញយកឯកសារ ឬចម្លងអត្ថបទ</div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleCopyText}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold border border-slate-200"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'បានចម្លង!' : 'ចម្លងខ្លឹមសារ'}
              </button>
              {printRef && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setStatusMsg('');
                      try {
                        await exportElementAsJpg(printRef.current, fileName);
                        setStatusMsg('បានទាញយករូបភាព JPG រួចរាល់!');
                      } catch (err: any) {
                        setStatusMsg(err?.message || 'មិនអាចទាញយក JPG បានទេ!');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold border border-amber-200 disabled:opacity-60"
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImageIcon className="w-3.5 h-3.5" />}
                    ទាញយក JPG
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setStatusMsg('');
                      try {
                        await exportElementAsPng(printRef.current, fileName, orientation);
                        setStatusMsg('បានទាញយករូបភាព PNG រួចរាល់!');
                      } catch (err: any) {
                        setStatusMsg(err?.message || 'មិនអាចទាញយក PNG បានទេ!');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs font-bold border border-teal-200 disabled:opacity-60"
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImageIcon className="w-3.5 h-3.5" />}
                    ទាញយក PNG
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setStatusMsg('');
                      try {
                        await exportElementToPdf(printRef.current, fileName, orientation);
                        setStatusMsg('បានទាញយកឯកសារ PDF រួចរាល់!');
                      } catch (err: any) {
                        setStatusMsg(err?.message || 'មិនអាចទាញយក PDF បានទេ!');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-bold border border-rose-200 disabled:opacity-60"
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
                    ទាញយក PDF
                  </button>
                </>
              )}
              {onExportExcel && (
                <button
                  type="button"
                  onClick={onExportExcel}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold border border-emerald-200"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  ទាញយក Excel
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

interface ExportActionBarProps {
  onExportExcel?: () => void | Promise<void>;
  onImportExcelFile?: (file: File) => void | Promise<void>;
  importLabel?: string;
  showImport?: boolean;
  onExportPdf?: () => void | Promise<void>;
  pdfLabel?: string;
  onExportJpg?: () => void | Promise<void>;
  showJpg?: boolean;
  onExportPng?: () => void | Promise<void>;
  showPng?: boolean;
  onPrint?: () => void;
  showPrint?: boolean;
  printRef?: React.RefObject<HTMLElement | null>;
  fileName?: string;
  orientation?: 'portrait' | 'landscape';
  shareTitle?: string;
  shareText?: string;
  compact?: boolean;
  clearModuleKey?: string;
  clearModuleLabel?: string;
  userForClear?: UserSession | null;
  clearAuth?: ClearAuthHints;
  canClearOnExport?: boolean;
  onAfterClear?: () => void;
}

export const ExportActionBar: React.FC<ExportActionBarProps> = ({
  onExportExcel,
  onImportExcelFile,
  importLabel = 'នាំចូល Excel',
  showImport = true,
  onExportPdf,
  pdfLabel = 'ទាញយក PDF',
  onExportJpg,
  showJpg = true,
  onExportPng,
  showPng = false,
  onPrint,
  showPrint = false,
  printRef,
  fileName = 'report',
  orientation = 'portrait',
  shareTitle = 'របាយការណ៍ប្រព័ន្ធវិទ្យាល័យ ស្រែណូយ',
  shareText = 'សូមពិនិត្យឯកសារភ្ជាប់ពីប្រព័ន្ធគ្រប់គ្រងវិទ្យាល័យ ស្រែណូយ។',
  compact = false,
  clearModuleKey,
  clearModuleLabel,
  userForClear,
  clearAuth,
  canClearOnExport = true,
  onAfterClear,
}) => {
  const { notify, confirmAction } = useUi();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exportingType, setExportingType] = useState<'pdf' | 'jpg' | 'png' | null>(null);

  const btnPad = compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-1.5 text-xs';

  const handleExcel = async () => {
    if (!onExportExcel) return;
    await onExportExcel();
    if (clearModuleKey && canClearOnExport !== false) {
      await confirmClearModuleAfterExport({
        moduleKey: clearModuleKey,
        moduleLabel: clearModuleLabel || shareTitle || fileName || clearModuleKey,
        user: userForClear,
        auth: clearAuth ?? { isAdmin: true, canManage: true },
        confirmAction,
        notify,
        onCleared: onAfterClear,
      });
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportExcelFile) return;
    setImporting(true);
    try {
      await onImportExcelFile(file);
    } finally {
      setImporting(false);
    }
  };

  const handlePdf = async () => {
    if (exportingType) return;
    setExportingType('pdf');
    try {
      if (onExportPdf) {
        await onExportPdf();
      } else if (printRef?.current) {
        await exportElementToPdf(printRef.current, fileName, orientation);
        notify('បានទាញយកឯកសារ PDF រួចរាល់!', 'success');
      } else {
        notify('មិនមានទិន្នន័យសម្រាប់ទាញយក PDF ទេ!', 'warning');
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចទាញយកឯកសារ PDF បានទេ!', 'error');
    } finally {
      setExportingType(null);
    }
  };

  const handleJpg = async () => {
    if (exportingType) return;
    setExportingType('jpg');
    try {
      if (onExportJpg) {
        await onExportJpg();
      } else if (printRef?.current) {
        await exportElementAsJpg(printRef.current, fileName);
        notify('បានទាញយករូបភាព JPG រួចរាល់!', 'success');
      } else {
        notify('មិនមានទិន្នន័យសម្រាប់ទាញយក JPG ទេ!', 'warning');
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចទាញយករូបភាព JPG បានទេ!', 'error');
    } finally {
      setExportingType(null);
    }
  };

  const handlePng = async () => {
    if (exportingType) return;
    setExportingType('png');
    try {
      if (onExportPng) {
        await onExportPng();
      } else if (printRef?.current) {
        await exportElementAsPng(printRef.current, fileName, orientation);
        notify('បានទាញយករូបភាព PNG រួចរាល់!', 'success');
      } else {
        notify('មិនមានទិន្នន័យសម្រាប់ទាញយក PNG ទេ!', 'warning');
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចទាញយករូបភាព PNG បានទេ!', 'error');
    } finally {
      setExportingType(null);
    }
  };

  const handlePrint = () => {
    if (onPrint) {
      onPrint();
      return;
    }
    printElementTarget(printRef?.current || null);
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5 print:hidden">
        {onExportExcel && (
          <button
            type="button"
            onClick={handleExcel}
            className={`${btnPad} rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center gap-1 shadow-sm`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel
          </button>
        )}

        {showImport && onImportExcelFile && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={handleFileChange}
            />
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className={`${btnPad} rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold flex items-center gap-1 shadow-sm disabled:opacity-60`}
            >
              {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              {importLabel}
            </button>
          </>
        )}

        {(showPrint || onPrint) && (
          <button
            type="button"
            onClick={handlePrint}
            className={`${btnPad} rounded-xl bg-slate-700 hover:bg-slate-800 text-white font-bold inline-flex items-center gap-1 shadow-sm whitespace-nowrap shrink-0`}
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>
        )}

        {(onExportPdf || printRef) && (
          <button
            type="button"
            disabled={exportingType !== null}
            onClick={handlePdf}
            className={`${btnPad} rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold inline-flex items-center gap-1.5 shadow-sm whitespace-nowrap shrink-0 disabled:opacity-60`}
          >
            {exportingType === 'pdf' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileDown className="w-3.5 h-3.5" />
            )}
            <span>{exportingType === 'pdf' ? 'កំពុងបង្កើត PDF...' : pdfLabel}</span>
          </button>
        )}

        {(showPng || onExportPng) && (onExportPng || printRef) && (
          <button
            type="button"
            disabled={exportingType !== null}
            onClick={handlePng}
            className={`${btnPad} rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold flex items-center gap-1 shadow-sm disabled:opacity-60`}
          >
            {exportingType === 'png' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ImageIcon className="w-3.5 h-3.5" />
            )}
            PNG
          </button>
        )}

        {showJpg && (onExportJpg || printRef) && (
          <button
            type="button"
            disabled={exportingType !== null}
            onClick={handleJpg}
            className={`${btnPad} rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold flex items-center gap-1 shadow-sm disabled:opacity-60`}
          >
            {exportingType === 'jpg' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ImageIcon className="w-3.5 h-3.5" />
            )}
            JPG
          </button>
        )}

        <button
          type="button"
          onClick={() => setShareOpen(true)}
          className={`${btnPad} rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold flex items-center gap-1 shadow-sm`}
        >
          <Share2 className="w-3.5 h-3.5" />
          ចែករំលែក
        </button>
      </div>

      <ShareModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title={shareTitle}
        text={shareText}
        fileName={fileName}
        printRef={printRef}
        orientation={orientation}
        onExportExcel={onExportExcel ? handleExcel : undefined}
      />
    </>
  );
};
