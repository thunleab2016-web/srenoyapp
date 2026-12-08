import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Edit2,
  Loader2,
  Megaphone,
  Pin,
  Plus,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { OrgInfo, SchoolCalendarEvent, UserSession } from '../types';
import { apiDelete, apiGet, apiPost } from '../utils/api';
import { KH_MONTHS, getTodayYMDLocal, toKhmerNum } from '../utils/khmer';
import { hasGrantedTab } from '../utils/rolePermissions';
import { useUi } from './UiFeedback';

interface Props {
  user: UserSession;
  orgInfo: OrgInfo;
  onEventsChanged?: (events: SchoolCalendarEvent[]) => void;
}

const EVENT_TYPE_META: Record<
  SchoolCalendarEvent['type'],
  { label: string; badgeClass: string; dotClass: string }
> = {
  ANNOUNCEMENT: {
    label: 'សេចក្ដីជូនដំណឹង',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    dotClass: 'bg-blue-600',
  },
  EXAM: {
    label: 'កាលបរិច្ឆេទប្រឡង',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    dotClass: 'bg-rose-600',
  },
  HOLIDAY: {
    label: 'ថ្ងៃឈប់សម្រាក',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dotClass: 'bg-emerald-600',
  },
  MEETING: {
    label: 'ការប្រជុំបុគ្គលិក',
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
    dotClass: 'bg-purple-600',
  },
  EVENT: {
    label: 'ព្រឹត្តិការណ៍សាលា',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
  },
};

export function SchoolAnnouncementsCalendarView({ user, orgInfo, onEventsChanged }: Props) {
  const { notify, confirmAction } = useUi();
  const canManageAnnouncements = Boolean(user.isAdmin || hasGrantedTab(user, 'announcements'));
  const [events, setEvents] = useState<SchoolCalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState<'ALL' | SchoolCalendarEvent['type']>('ALL');
  const [calMonth, setCalMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  // Create/Edit Modal state
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [type, setType] = useState<SchoolCalendarEvent['type']>('ANNOUNCEMENT');
  const [startDate, setStartDate] = useState(getTodayYMDLocal());
  const [endDate, setEndDate] = useState('');
  const [description, setDescription] = useState('');
  const [audience, setAudience] = useState<'ALL' | 'STAFF' | 'STUDENTS'>('ALL');
  const [pinned, setPinned] = useState(false);
  const [sendTelegram, setSendTelegram] = useState(true);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<{ success: boolean; events?: SchoolCalendarEvent[] }>('/api/school-events');
      if (res.success && Array.isArray(res.events)) {
        setEvents(res.events);
        onEventsChanged?.(res.events);
      }
    } finally {
      setLoading(false);
    }
  }, [onEventsChanged]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  const openNewForm = () => {
    setEditingId(null);
    setTitle('');
    setType('ANNOUNCEMENT');
    setStartDate(getTodayYMDLocal());
    setEndDate('');
    setDescription('');
    setAudience('ALL');
    setPinned(false);
    setSendTelegram(true);
    setFormOpen(true);
  };

  const openEditForm = (ev: SchoolCalendarEvent) => {
    setEditingId(ev.id);
    setTitle(ev.title);
    setType(ev.type);
    setStartDate(ev.startDate);
    setEndDate(ev.endDate || '');
    setDescription(ev.description || '');
    setAudience(ev.audience || 'ALL');
    setPinned(Boolean(ev.pinned));
    setSendTelegram(false);
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      notify('សូមបញ្ចូលចំណងជើងសេចក្ដីប្រកាស!', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await apiPost<{ success: boolean; events?: SchoolCalendarEvent[]; message?: string }>(
        '/api/school-events',
        {
          id: editingId || undefined,
          isAdmin: canManageAnnouncements,
          title: title.trim(),
          type,
          startDate,
          endDate: endDate || undefined,
          description: description.trim(),
          audience,
          pinned,
          createdBy: user.nameKh,
          sendTelegram,
        }
      );
      if (res.success) {
        if (Array.isArray(res.events)) {
          setEvents(res.events);
          onEventsChanged?.(res.events);
        }
        setFormOpen(false);
        notify(res.message || 'បានរក្សាទុកជោគជ័យ!', 'success');
      } else {
        notify(res.message || 'មិនអាចរក្សាទុកបានទេ!', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (ev: SchoolCalendarEvent) => {
    const ok = await confirmAction(
      `តើអ្នកពិតជាចង់លុប «${ev.title}» មែនទេ?`,
      'លុបសេចក្ដីប្រកាស',
      true
    );
    if (!ok) return;
    const res = await apiDelete<{ success: boolean; events?: SchoolCalendarEvent[]; message?: string }>(
      `/api/school-events/${encodeURIComponent(ev.id)}?isAdmin=${canManageAnnouncements}`
    );
    if (res.success) {
      if (Array.isArray(res.events)) {
        setEvents(res.events);
        onEventsChanged?.(res.events);
      }
      notify(res.message || 'បានលុបជោគជ័យ!', 'success');
    } else {
      notify(res.message || 'មិនអាចលុបបានទេ!', 'error');
    }
  };

  const filteredEvents = useMemo(() => {
    if (filterType === 'ALL') return events;
    return events.filter((e) => e.type === filterType);
  }, [events, filterType]);

  const calendarDays = useMemo(() => {
    const first = new Date(calMonth.year, calMonth.month, 1);
    const startDow = first.getDay();
    const totalDays = new Date(calMonth.year, calMonth.month + 1, 0).getDate();
    const cells: Array<{ day: number | null; ymd?: string; items: SchoolCalendarEvent[] }> = [];
    for (let i = 0; i < startDow; i++) cells.push({ day: null, items: [] });
    for (let d = 1; d <= totalDays; d++) {
      const ymd = `${calMonth.year}-${String(calMonth.month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const matched = events.filter((e) => {
        const s = String(e.startDate || '').slice(0, 10);
        const en = String(e.endDate || e.startDate || '').slice(0, 10);
        return ymd >= s && ymd <= en;
      });
      cells.push({ day: d, ymd, items: matched });
    }
    return cells;
  }, [calMonth, events]);

  const todayYmd = getTodayYMDLocal();

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 md:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base md:text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <Megaphone className="w-5 h-5 text-blue-700" />
            <span>ផ្ទាំងប្រកាសព័ត៌មានសាលា & ប្រតិទិនសិក្សា</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {orgInfo.orgName} — កាលបរិច្ឆេទប្រឡង ថ្ងៃឈប់សម្រាក ការប្រជុំបុគ្គលិក និងសេចក្ដីជូនដំណឹងផ្លូវការ
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageAnnouncements && (
            <button
              type="button"
              onClick={openNewForm}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>បង្កើតប្រកាស / ព្រឹត្តិការណ៍ថ្មី</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: 'ALL', label: `ទាំងអស់ (${toKhmerNum(events.length)})` },
            { id: 'ANNOUNCEMENT', label: 'សេចក្ដីជូនដំណឹង' },
            { id: 'EXAM', label: 'ប្រឡង' },
            { id: 'HOLIDAY', label: 'ថ្ងៃឈប់សម្រាក' },
            { id: 'MEETING', label: 'ប្រជុំបុគ្គលិក' },
            { id: 'EVENT', label: 'ព្រឹត្តិការណ៍' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilterType(tab.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
              filterType === tab.id
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Announcements & Upcoming List */}
        <div className="lg:col-span-7 space-y-3">
          {loading ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" />
              កំពុងផ្ទុកប្រកាសព័ត៌មាន...
            </div>
          ) : filteredEvents.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
              <Bell className="w-8 h-8 text-slate-300 mx-auto" />
              <div className="text-sm font-bold text-slate-700">មិនទាន់មានសេចក្ដីប្រកាស ឬព្រឹត្តិការណ៍ទេ</div>
              <p className="text-xs text-slate-400">
                គណៈគ្រប់គ្រងអាចបង្កើតកាលបរិច្ឆេទប្រឡង ថ្ងៃឈប់សម្រាក ឬប្រកាសដំណឹងសាលានៅទីនេះ។
              </p>
            </div>
          ) : (
            filteredEvents.map((ev) => {
              const meta = EVENT_TYPE_META[ev.type] || EVENT_TYPE_META.ANNOUNCEMENT;
              const dateRange =
                ev.endDate && ev.endDate !== ev.startDate
                  ? `${ev.startDate} ដល់ ${ev.endDate}`
                  : ev.startDate;
              return (
                <div
                  key={ev.id}
                  className={`bg-white rounded-2xl border p-4 transition-all ${
                    ev.pinned ? 'border-blue-300 ring-1 ring-blue-100' : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {ev.pinned && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                            <Pin className="w-3 h-3" /> សំខាន់
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded border text-[10px] font-bold ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500 flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          {dateRange}
                        </span>
                        {ev.telegramSent && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-50 text-sky-700 text-[10px] font-semibold">
                            <Send className="w-2.5 h-2.5" /> Telegram
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-extrabold text-slate-900">{ev.title}</h3>
                      {ev.description && (
                        <p className="text-xs text-slate-600 whitespace-pre-wrap leading-relaxed">
                          {ev.description}
                        </p>
                      )}
                      <div className="pt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3 h-3" />
                          {ev.audience === 'STAFF'
                            ? 'បុគ្គលិក/គ្រូ'
                            : ev.audience === 'STUDENTS'
                            ? 'សិស្ស/អាណាព្យាបាល'
                            : 'ទាំងអស់ (បុគ្គលិក & សិស្ស)'}
                        </span>
                        <span>ប្រកាសដោយ៖ {ev.createdBy}</span>
                      </div>
                    </div>

                    {canManageAnnouncements && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditForm(ev)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50"
                          title="កែប្រែ"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(ev)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50"
                          title="លុប"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Right: Monthly Academic Calendar */}
        <div className="lg:col-span-5">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sticky top-20">
            <div className="flex items-center justify-between mb-3">
              <button
                type="button"
                onClick={() =>
                  setCalMonth((prev) =>
                    prev.month === 0
                      ? { year: prev.year - 1, month: 11 }
                      : { year: prev.year, month: prev.month - 1 }
                  )
                }
                className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="text-sm font-extrabold text-slate-900">
                ខែ{KH_MONTHS[calMonth.month]} {toKhmerNum(calMonth.year)}
              </div>
              <button
                type="button"
                onClick={() =>
                  setCalMonth((prev) =>
                    prev.month === 11
                      ? { year: prev.year + 1, month: 0 }
                      : { year: prev.year, month: prev.month + 1 }
                  )
                }
                className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-slate-500 mb-1.5">
              {['អា', 'ច', 'អ', 'ព', 'ព្រ', 'សុ', 'ស'].map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {calendarDays.map((cell, idx) => {
                const isToday = cell.ymd === todayYmd;
                return (
                  <div
                    key={idx}
                    className={`min-h-[54px] rounded-lg border p-1 flex flex-col ${
                      cell.day === null
                        ? 'bg-slate-50/50 border-transparent'
                        : isToday
                        ? 'bg-blue-50 border-blue-400'
                        : 'bg-white border-slate-100'
                    }`}
                  >
                    {cell.day !== null && (
                      <>
                        <span
                          className={`text-[11px] font-bold leading-none ${
                            isToday ? 'text-blue-700' : 'text-slate-700'
                          }`}
                        >
                          {toKhmerNum(cell.day)}
                        </span>
                        <div className="mt-1 space-y-0.5 overflow-hidden">
                          {cell.items.slice(0, 2).map((item) => {
                            const meta = EVENT_TYPE_META[item.type] || EVENT_TYPE_META.ANNOUNCEMENT;
                            return (
                              <div
                                key={item.id}
                                title={item.title}
                                className="flex items-center gap-1 text-[9px] truncate text-slate-700 font-medium"
                              >
                                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dotClass}`} />
                                <span className="truncate">{item.title}</span>
                              </div>
                            );
                          })}
                          {cell.items.length > 2 && (
                            <div className="text-[8px] text-slate-400 font-bold">
                              +{toKhmerNum(cell.items.length - 2)}
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap gap-2.5 text-[10px] text-slate-600">
              {Object.entries(EVENT_TYPE_META).map(([k, v]) => (
                <span key={k} className="inline-flex items-center gap-1">
                  <span className={`w-2 h-2 rounded-full ${v.dotClass}`} />
                  {v.label}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Create/Edit Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h3 className="font-bold text-sm text-slate-900">
                {editingId ? 'កែប្រែសេចក្ដីប្រកាស / ព្រឹត្តិការណ៍' : 'បង្កើតសេចក្ដីប្រកាស / ប្រតិទិនសិក្សាថ្មី'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">ចំណងជើង *</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="ឧ. ការប្រឡងប្រចាំខែ, ប្រជុំបុគ្គលិកប្រចាំខែ..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">ប្រភេទ</label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as SchoolCalendarEvent['type'])}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    <option value="ANNOUNCEMENT">សេចក្ដីជូនដំណឹង</option>
                    <option value="EXAM">កាលបរិច្ឆេទប្រឡង</option>
                    <option value="HOLIDAY">ថ្ងៃឈប់សម្រាក</option>
                    <option value="MEETING">ការប្រជុំបុគ្គលិក</option>
                    <option value="EVENT">ព្រឹត្តិការណ៍សាលា</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">ក្រុមគោលដៅ</label>
                  <select
                    value={audience}
                    onChange={(e) => setAudience(e.target.value as 'ALL' | 'STAFF' | 'STUDENTS')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    <option value="ALL">ទាំងអស់ (បុគ្គលិក & សិស្ស)</option>
                    <option value="STAFF">បុគ្គលិក / គ្រូបង្រៀន</option>
                    <option value="STUDENTS">សិស្សានុសិស្ស / អាណាព្យាបាល</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">ថ្ងៃចាប់ផ្ដើម *</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">ថ្ងៃបញ្ចប់ (ស្រេចចិត្ត)</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">ខ្លឹមសារលម្អិត</label>
                <textarea
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="បញ្ចូលព័ត៌មានលម្អិត កាលវិភាគ ឬទីកន្លែង..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pinned}
                    onChange={(e) => setPinned(e.target.checked)}
                    className="w-4 h-4 accent-amber-600"
                  />
                  <span>ខ្ទាស់បង្ហាញលើគេ (Pinned)</span>
                </label>

                <label className="inline-flex items-center gap-2 text-xs font-semibold text-sky-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sendTelegram}
                    onChange={(e) => setSendTelegram(e.target.checked)}
                    className="w-4 h-4 accent-sky-600"
                  />
                  <span>ផ្ញើជូនដំណឹងតាម Telegram ព្រមគ្នា</span>
                </label>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-white"
              >
                បោះបង់
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold disabled:opacity-50"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>រក្សាទុក & ផ្សព្វផ្សាយ</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
