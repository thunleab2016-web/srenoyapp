import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  DownloadCloud,
  ExternalLink,
  FileText,
  Globe,
  Link2,
  Loader2,
  Search,
  Trash2,
} from 'lucide-react';
import type { LibraryDigitalItem } from '../types';
import { DIGITAL_LIBRARY_PORTALS, type DigitalLibraryPortal } from '../utils/digitalLibraryPortals';
import { toKhmerNum } from '../utils/khmer';
import { playLibraryFeedback } from '../utils/libraryFeedback';
import { trackDigitalLibraryVisit } from '../utils/libraryDigitalTracking';

export interface DigitalVisitorContext {
  visitorType: 'STUDENT' | 'STAFF' | 'GUEST' | 'PUBLIC_QR';
  visitorName?: string;
  className?: string;
  sourceView: 'QR_STEP1' | 'STUDENT_WORKSPACE' | 'STAFF_VIEW' | 'LIBRARIAN_VIEW';
}

interface DigitalLibrarySectionProps {
  schoolName: string;
  items: LibraryDigitalItem[];
  canManage?: boolean;
  importingPortalId?: string | null;
  onImportFromPortal?: (portal: DigitalLibraryPortal) => Promise<void>;
  onDeleteItem?: (item: LibraryDigitalItem) => void;
  visitorContext?: DigitalVisitorContext;
  visitCountsByTarget?: Record<string, number>;
  onVisitTracked?: () => void;
}

export function DigitalLibrarySection({
  schoolName,
  items,
  canManage = false,
  importingPortalId = null,
  onImportFromPortal,
  onDeleteItem,
  visitorContext,
  visitCountsByTarget,
  onVisitTracked,
}: DigitalLibrarySectionProps) {
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [formatFilter, setFormatFilter] = useState<'ALL' | 'PDF' | 'E-Book' | 'Link' | 'Video'>('ALL');

  const trackedOpenRef = useRef(false);
  const ctx: DigitalVisitorContext = visitorContext || {
    visitorType: 'PUBLIC_QR',
    sourceView: 'QR_STEP1',
  };

  // Every time someone enters/opens the Digital Library feature, count +1
  useEffect(() => {
    if (trackedOpenRef.current) return;
    trackedOpenRef.current = true;
    void trackDigitalLibraryVisit({
      kind: 'portal_open',
      targetId: 'digital_library_home',
      targetName: `បណ្ណាល័យឌីជីថល ${schoolName}`,
      visitorType: ctx.visitorType,
      visitorName: ctx.visitorName,
      className: ctx.className,
      source: ctx.sourceView,
    }).then(() => {
      onVisitTracked?.();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePortalClick = (portal: DigitalLibraryPortal) => {
    playLibraryFeedback('tap');
    void trackDigitalLibraryVisit({
      kind: 'portal_link',
      targetId: portal.id,
      targetName: portal.name,
      targetUrl: portal.url,
      visitorType: ctx.visitorType,
      visitorName: ctx.visitorName,
      className: ctx.className,
      source: ctx.sourceView,
    }).then(() => {
      onVisitTracked?.();
    });
  };

  const handleDigitalItemClick = (item: LibraryDigitalItem) => {
    playLibraryFeedback('tap');
    void trackDigitalLibraryVisit({
      kind: 'digital_item',
      targetId: item.id,
      targetName: item.title,
      targetUrl: item.url,
      visitorType: ctx.visitorType,
      visitorName: ctx.visitorName,
      className: ctx.className,
      source: ctx.sourceView,
    }).then(() => {
      onVisitTracked?.();
    });
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((d) => {
      const okSource =
        sourceFilter === 'ALL' ||
        d.sourceId === sourceFilter ||
        (sourceFilter === 'LOCAL' && !d.sourceId);
      const okFormat = formatFilter === 'ALL' || d.format === formatFilter;
      const okQ =
        !q ||
        d.title.toLowerCase().includes(q) ||
        (d.author || '').toLowerCase().includes(q) ||
        (d.category || '').toLowerCase().includes(q) ||
        (d.sourceName || '').toLowerCase().includes(q) ||
        (d.description || '').toLowerCase().includes(q);
      return okSource && okFormat && okQ;
    });
  }, [items, search, sourceFilter, formatFilter]);

  return (
    <div className="space-y-5">
      {/* 1. Partner External Digital Library Portals (7 Official Links) */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-teal-700 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                ច្រកចូលបណ្ណាល័យឌីជីថលដៃគូ ({toKhmerNum(DIGITAL_LIBRARY_PORTALS.length)} គេហទំព័រ)
              </h3>
              <p className="text-[11px] text-slate-500">
                ចុចចូលអានដោយផ្ទាល់ ឬទាញយកសៀវភៅ PDF / Link មកដាក់ក្នុងបណ្ណាល័យឌីជីថល {schoolName}
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {DIGITAL_LIBRARY_PORTALS.map((portal) => {
            const isImporting = importingPortalId === portal.id;
            const countInLib = items.filter((it) => it.sourceId === portal.id).length;
            const clicks = visitCountsByTarget?.[portal.id] || 0;
            return (
              <div
                key={portal.id}
                className={`rounded-xl border ${portal.accentBorder} ${portal.accentBg} p-3.5 flex flex-col justify-between gap-2.5`}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className={`text-[10px] font-bold uppercase tracking-wide ${portal.accentText}`}>
                      {portal.category}
                    </span>
                    <div className="flex items-center gap-1">
                      {clicks > 0 && (
                        <span className="text-[10px] font-bold text-teal-800 bg-white/90 px-1.5 py-0.5 rounded border border-teal-200 tabular-nums">
                          {toKhmerNum(clicks)} ដង
                        </span>
                      )}
                      {countInLib > 0 && (
                        <span className="text-[10px] font-bold text-slate-700 bg-white/80 px-1.5 py-0.5 rounded border border-slate-200 tabular-nums">
                          {toKhmerNum(countInLib)} ឯកសារ
                        </span>
                      )}
                    </div>
                  </div>
                  <h4 className="text-xs font-bold text-slate-900 leading-snug">{portal.name}</h4>
                  <p className="text-[11px] text-slate-600 leading-relaxed line-clamp-2">
                    {portal.description}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <a
                    href={portal.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => handlePortalClick(portal)}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-900 text-[11px] font-bold transition whitespace-nowrap"
                  >
                    <ExternalLink className="w-3 h-3 text-teal-700" />
                    ចូលបណ្ណាល័យ
                  </a>
                  {canManage && onImportFromPortal && (
                    <button
                      type="button"
                      disabled={Boolean(importingPortalId)}
                      onClick={() => {
                        playLibraryFeedback('tap');
                        void onImportFromPortal(portal);
                      }}
                      className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold transition disabled:opacity-50 whitespace-nowrap"
                      title={`ទាញសៀវភៅ PDF/Link ពី ${portal.shortName}`}
                    >
                      {isImporting ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <DownloadCloud className="w-3 h-3" />
                      )}
                      ទាញ PDF/Link
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Sre Noy High School Digital Library Catalog */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-teal-700 shrink-0" />
            <h3 className="text-sm font-bold text-slate-900">
              បណ្ណាល័យឌីជីថល {schoolName} ({toKhmerNum(filteredItems.length)} ឯកសារ)
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:flex-initial">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ស្វែងរកសៀវភៅ PDF / Link..."
                className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs w-full sm:w-52 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <select
              value={sourceFilter}
              onChange={(e) => {
                playLibraryFeedback('tap');
                setSourceFilter(e.target.value);
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700"
            >
              <option value="ALL">គ្រប់ប្រភពទាំងអស់</option>
              <option value="LOCAL">ឯកសារបញ្ចូលដោយសាលា</option>
              {DIGITAL_LIBRARY_PORTALS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.shortName}
                </option>
              ))}
            </select>
            <select
              value={formatFilter}
              onChange={(e) => {
                playLibraryFeedback('tap');
                setFormatFilter(e.target.value as 'ALL' | 'PDF' | 'E-Book' | 'Link' | 'Video');
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700"
            >
              <option value="ALL">គ្រប់ទម្រង់</option>
              <option value="PDF">PDF</option>
              <option value="E-Book">E-Book</option>
              <option value="Link">Link</option>
              <option value="Video">Video</option>
            </select>
          </div>
        </div>

        {filteredItems.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            មិនមានឯកសារឌីជីថលត្រូវនឹងការស្វែងរកទេ។
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {filteredItems.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-slate-200 bg-slate-50/50 hover:border-teal-300 p-3.5 flex flex-col justify-between gap-2.5 transition"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${
                        item.format === 'PDF'
                          ? 'bg-rose-100 text-rose-800'
                          : item.format === 'E-Book'
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-teal-100 text-teal-800'
                      }`}
                    >
                      {item.format === 'PDF' ? (
                        <FileText className="w-3 h-3" />
                      ) : (
                        <Link2 className="w-3 h-3" />
                      )}
                      {item.format}
                    </span>
                    <span className="text-[10px] font-semibold text-slate-500 truncate">
                      {item.sourceName || item.category}
                    </span>
                  </div>

                  <h4 className="text-xs font-bold text-slate-900 leading-snug">{item.title}</h4>
                  <p className="text-[11px] text-slate-600">
                    {item.author} · <span className="text-slate-500">{item.category}</span>
                  </p>
                  {item.description && (
                    <p className="text-[11px] text-slate-500 leading-relaxed line-clamp-2">
                      {item.description}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => handleDigitalItemClick(item)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-teal-700 hover:text-teal-900 hover:underline"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    បើកអាន / ទាញយក
                  </a>
                  {canManage && onDeleteItem && (
                    <button
                      type="button"
                      onClick={() => onDeleteItem(item)}
                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                      title="លុបឯកសារ"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
