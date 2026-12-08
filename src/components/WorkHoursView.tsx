import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Calendar,
  Clock,
  FileSpreadsheet,
  FileText,
  Plus,
  Radio,
  Trash2,
} from 'lucide-react';
import type { Employee, OrgInfo, TimetableEntry, UserSession } from '../types';
import { apiDelete, apiGet, apiPost } from '../utils/api';
import { exportElementToPdf, exportObjectsToExcel, readExcelFileToObjects } from '../utils/export';
import {
  HOUR_SLOTS,
  WORK_DAYS,
  getDayNameFromYMD,
  getKhmerFormattedDates,
  getTodayYMDLocal,
  toKhmerNum,
} from '../utils/khmer';
import { useUi } from './UiFeedback';
import { ExportActionBar } from './ExportActionBar';
import { confirmReplaceOnImport } from '../utils/exportClear';
import { ModuleBackBar, ModuleLauncherGrid, type LauncherItem } from './ModuleLauncher';

interface WorkHoursViewProps {
  user: UserSession;
  orgInfo?: OrgInfo;
  staffList: Employee[];
  externalSubTab?: string;
  externalSubTabSignal?: number;
  onSubTabChange?: (subTabId: string) => void;
}

interface EnrichedWorkEntry extends TimetableEntry {
  duty: string;
  phone: string;
  liveStatus: string;
}

interface AdminDutyStaffItem {
  id: string;
  nameKh: string;
  duty: string;
  phone: string;
  liveStatus: string;
}

interface WorkHoursSummaryRow {
  no: number;
  employee: string;
  duty: string;
  workedDays: number;
  morningHours: number;
  afternoonHours: number;
  totalHours: number;
}

interface WorkHoursDailyLog {
  date: string;
  employee: string;
  duty: string;
  mIn: string;
  mOut: string;
  mHours: number;
  aIn: string;
  aOut: string;
  aHours: number;
  totalHours: number;
}

export function WorkHoursView({
  user,
  orgInfo,
  staffList,
  externalSubTab,
  externalSubTabSignal,
  onSubTabChange,
}: WorkHoursViewProps) {
  const { notify, confirmAction } = useUi();
  const [subTab, setSubTab] = useState<'hourly' | 'report'>(() =>
    externalSubTab === 'report' ? 'report' : 'hourly'
  );
  const [showLauncher, setShowLauncher] = useState<boolean>(
    () => !(externalSubTabSignal && externalSubTabSignal > 0)
  );
  const prevExtSignalRef = useRef<number>(externalSubTabSignal || 0);

  useEffect(() => {
    const cur = externalSubTabSignal || 0;
    if (cur === prevExtSignalRef.current) return;
    prevExtSignalRef.current = cur;
    if (cur === 0) {
      setShowLauncher(true);
      return;
    }
    if (externalSubTab === 'hourly' || externalSubTab === 'report') {
      setSubTab(externalSubTab);
      setShowLauncher(false);
    }
  }, [externalSubTabSignal, externalSubTab]);

  useEffect(() => {
    onSubTabChange?.(subTab);
  }, [subTab, onSubTabChange]);

  // Hourly Presence state
  const [selectedDate, setSelectedDate] = useState(getTodayYMDLocal);
  const [selectedDay, setSelectedDay] = useState(() => getDayNameFromYMD(getTodayYMDLocal()));
  const [selectedHour, setSelectedHour] = useState<string>('AUTO');
  const [currentSlot, setCurrentSlot] = useState<string>('');
  const [entries, setEntries] = useState<EnrichedWorkEntry[]>([]);
  const [adminDutyStaff, setAdminDutyStaff] = useState<AdminDutyStaffItem[]>([]);
  const [allTimetable, setAllTimetable] = useState<TimetableEntry[]>([]);
  const [loading, setLoading] = useState(false);

  // Admin add timetable state
  const [newEmp, setNewEmp] = useState(staffList[0]?.nameKh || '');
  const [newDay, setNewDay] = useState(WORK_DAYS[0]);
  const [newHour, setNewHour] = useState('7-8');
  const [newSubject, setNewSubject] = useState('');
  const [newClass, setNewClass] = useState('');
  const [newRoom, setNewRoom] = useState('');

  // Worked Hours Report state
  const [reportMode, setReportMode] = useState<'today' | 'daily' | 'monthly' | 'yearly'>('monthly');
  const [reportDate, setReportDate] = useState(getTodayYMDLocal);
  const [reportMonth, setReportMonth] = useState(() => getTodayYMDLocal().slice(0, 7));
  const [reportYear, setReportYear] = useState(() => getTodayYMDLocal().slice(0, 4));
  const [reportEmp, setReportEmp] = useState(() => (user.isAdmin ? 'ALL' : user.nameKh));
  const [reportSummary, setReportSummary] = useState<WorkHoursSummaryRow[]>([]);
  const [reportDailyLogs, setReportDailyLogs] = useState<WorkHoursDailyLog[]>([]);
  const [reportLoading, setReportLoading] = useState(false);

  const hourlyPrintRef = useRef<HTMLDivElement>(null);
  const reportPrintRef = useRef<HTMLDivElement>(null);

  const getRealTimeSlot = () => {
    const h = new Date().getHours();
    return h >= 7 && h < 17 ? `${h}-${h + 1}` : 'ALL';
  };

  const fetchWorkHours = useCallback(async () => {
    setLoading(true);
    try {
      const hourQuery = selectedHour === 'AUTO' ? getRealTimeSlot() : selectedHour;
      const res = await apiGet<{
        success: boolean;
        currentSlot: string;
        entries: EnrichedWorkEntry[];
        adminDutyStaff?: AdminDutyStaffItem[];
        allTimetable: TimetableEntry[];
      }>(
        `/api/work-hours?date=${encodeURIComponent(selectedDate)}&day=${encodeURIComponent(
          selectedDay
        )}&hour=${encodeURIComponent(hourQuery)}`
      );
      if (res.success) {
        setCurrentSlot(res.currentSlot);
        setEntries(res.entries || []);
        setAdminDutyStaff(res.adminDutyStaff || []);
        setAllTimetable(res.allTimetable || []);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedDate, selectedDay, selectedHour]);

  const fetchWorkReport = useCallback(async () => {
    setReportLoading(true);
    try {
      const empQuery = user.isAdmin ? reportEmp : user.nameKh;
      const res = await apiGet<{
        success: boolean;
        summary: WorkHoursSummaryRow[];
        dailyLogs: WorkHoursDailyLog[];
      }>(
        `/api/work-hours/report?mode=${encodeURIComponent(reportMode)}&date=${encodeURIComponent(
          reportDate
        )}&month=${encodeURIComponent(reportMonth)}&year=${encodeURIComponent(
          reportYear
        )}&employee=${encodeURIComponent(empQuery)}`
      );
      if (res.success) {
        setReportSummary(res.summary || []);
        setReportDailyLogs(res.dailyLogs || []);
      }
    } finally {
      setReportLoading(false);
    }
  }, [user.isAdmin, user.nameKh, reportMode, reportDate, reportMonth, reportYear, reportEmp]);

  useEffect(() => {
    fetchWorkHours();
    const id = setInterval(fetchWorkHours, 5000);
    return () => clearInterval(id);
  }, [fetchWorkHours]);

  useEffect(() => {
    if (subTab === 'report') {
      fetchWorkReport();
    }
  }, [subTab, fetchWorkReport]);

  const handleDateChange = (newDate: string) => {
    setSelectedDate(newDate);
    setSelectedDay(getDayNameFromYMD(newDate));
  };

  const handleAddTimetable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmp || !newDay || !newHour) return;
    const res = await apiPost<{ success: boolean; message: string }>('/api/timetable', {
      employee: newEmp,
      day: newDay,
      hourSlot: newHour,
      subject: newSubject.trim(),
      gradeClass: newClass.trim(),
      room: newRoom.trim(),
    });
    if (res.success) {
      setNewSubject('');
      setNewClass('');
      setNewRoom('');
      notify(res.message, 'success');
      fetchWorkHours();
    }
  };

  const handleDeleteTimetable = async (id: string) => {
    const ok = await confirmAction('តើអ្នកពិតជាចង់លុបម៉ោងកាលវិភាគនេះមែនទេ?');
    if (!ok) return;
    await apiDelete(`/api/timetable/${id}`);
    notify('បានលុបកាលវិភាគរួចរាល់!', 'success');
    fetchWorkHours();
  };

  const handleExportHourlyExcel = () => {
    if (!entries.length && !adminDutyStaff.length) {
      notify('គ្មានទិន្នន័យសម្រាប់ទាញចេញទេ!', 'warning');
      return;
    }
    const rows: Record<string, string | number>[] = entries.map((item, idx) => ({
      'ល.រ': idx + 1,
      ប្រភេទ: 'បង្រៀនតាមកាលវិភាគ',
      ម៉ោង: item.hourSlot,
      ថ្ងៃ: `ថ្ងៃ${item.day}`,
      'បុគ្គលិក / គ្រូបង្រៀន': item.employee,
      តួនាទី: item.duty || '-',
      'មុខវិជ្ជា / ការងារ': item.subject || '-',
      'ថ្នាក់ / បន្ទប់': `${item.gradeClass || '-'} ${item.room ? `(${item.room})` : ''}`.trim(),
      ស្ថានភាពជាក់ស្ដែង: item.liveStatus,
    }));
    adminDutyStaff.forEach((st) => {
      rows.push({
        'ល.រ': rows.length + 1,
        ប្រភេទ: 'ការិយាល័យ / រដ្ឋបាលប្រចាំការ',
        ម៉ោង: '០៧:០០ - ១៧:០០',
        ថ្ងៃ: `ថ្ងៃ${selectedDay}`,
        'បុគ្គលិក / គ្រូបង្រៀន': st.nameKh,
        តួនាទី: st.duty || 'រដ្ឋបាល',
        'មុខវិជ្ជា / ការងារ': 'បំពេញការងាររដ្ឋបាល',
        'ថ្នាក់ / បន្ទប់': 'ការិយាល័យ',
        ស្ថានភាពជាក់ស្ដែង: st.liveStatus,
      });
    });
    exportObjectsToExcel(rows, 'HourlyPresence', `ម៉ោងធ្វើការ_${selectedDate}.xlsx`);
    notify('បានទាញយកឯកសារ Excel រួចរាល់!', 'success');
  };

  const handleExportHourlyPdf = async () => {
    if (!hourlyPrintRef.current) return;
    notify('កំពុងរៀបចំឯកសារ PDF...', 'info');
    await exportElementToPdf(
      hourlyPrintRef.current,
      `បុគ្គលិកនៅតាមម៉ោង_${selectedDate}.pdf`,
      'landscape'
    );
    notify('បានទាញយកឯកសារ PDF រួចរាល់!', 'success');
  };

  const handleExportReportExcel = () => {
    if (!reportSummary.length) {
      notify('គ្មានទិន្នន័យរបាយការណ៍សម្រាប់ទាញចេញទេ!', 'warning');
      return;
    }
    const rows = reportSummary.map((r) => ({
      'ល.រ': r.no,
      គោត្តនាមនិងនាម: r.employee,
      តួនាទី: r.duty,
      ថ្ងៃបំពេញការងារ: r.workedDays,
      'ម៉ោងវេនព្រឹក (h)': r.morningHours,
      'ម៉ោងវេនរសៀល (h)': r.afternoonHours,
      'ម៉ោងសរុប (h)': r.totalHours,
    }));
    exportObjectsToExcel(rows, 'WorkHoursSummary', `សរុបម៉ោងធ្វើការ_${getTodayYMDLocal()}.xlsx`);
    notify('បានទាញយករបាយការណ៍ម៉ោងធ្វើការ Excel រួចរាល់!', 'success');
  };

  const handleExportReportPdf = async () => {
    if (!reportPrintRef.current) return;
    notify('កំពុងរៀបចំឯកសារ PDF...', 'info');
    await exportElementToPdf(
      reportPrintRef.current,
      `របាយការណ៍ម៉ោងធ្វើការ_${getTodayYMDLocal()}.pdf`,
      'landscape'
    );
    notify('បានទាញយករបាយការណ៍ម៉ោងធ្វើការ PDF រួចរាល់!', 'success');
  };

  const effectiveSlotDisplay = selectedHour === 'AUTO' ? getRealTimeSlot() : selectedHour;

  const launcherItems: LauncherItem[] = [
    {
      id: 'hourly',
      label: 'បុគ្គលិកនៅតាមម៉ោង (៧:០០ - ១៧:០០)',
      desc: 'ទាញយកពីកាលវិភាគបង្រៀន/ការងារ និងបង្ហាញស្ថានភាពជាក់ស្ដែងតាមម៉ោង',
      icon: Clock,
      colorKey: 'cyan',
      badge: currentSlot ? toKhmerNum(currentSlot) : undefined,
    },
    {
      id: 'report',
      label: 'របាយការណ៍ម៉ោងធ្វើការសរុប',
      desc: 'គណនាម៉ោងធ្វើការជាក់ស្ដែង (វេនព្រឹក + វេនរសៀល) តាមថ្ងៃ ខែ ឆ្នាំ ឬបុគ្គលិក',
      icon: BarChart3,
      colorKey: 'indigo',
    },
  ];

  const activeLauncherLabel =
    launcherItems.find((item) => item.id === subTab)?.label || launcherItems[0].label;

  return (
    <div className="space-y-4">
      {showLauncher ? (
        <ModuleLauncherGrid
          title="ម៉ោងធ្វើការ និងវត្តមានតាមម៉ោង"
          subtitle="តាមដានបុគ្គលិកនៅតាមម៉ោង (៧:០០ - ១៧:០០) និងរបាយការណ៍ម៉ោងធ្វើការសរុប"
          headerIcon={<Clock className="w-6 h-6" />}
          headerColorKey="cyan"
          columns={2}
          items={launcherItems}
          onSelect={(id) => {
            setSubTab(id === 'report' ? 'report' : 'hourly');
            setShowLauncher(false);
          }}
        />
      ) : (
        <>
          <ModuleBackBar
            onBack={() => setShowLauncher(true)}
            activeLabel={activeLauncherLabel}
            moduleTitle="ម៉ោងធ្វើការ"
          />

      {subTab === 'hourly' && (
        <>
          {/* v6 #2: Hourly Presence 7:00 - 17:00 with Hour, Day, Date & Real-time Auto */}
          <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-muol text-sm md:text-base text-slate-900">
                  🕒 បុគ្គលិកនៅតាមម៉ោង (៧:០០ - ១៧:០០)
                </h2>
                <p className="text-xs text-slate-500">
                  ទាញយកពីកាលវិភាគបង្រៀន/ការងារ និងបង្ហាញស្វ័យប្រវត្តិតាមម៉ោងជាក់ស្ដែង
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {currentSlot ? (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
                    <Radio className="w-3.5 h-3.5" />
                    <span>ម៉ោងជាក់ស្ដែងបច្ចុប្បន្ន៖ {toKhmerNum(currentSlot)}</span>
                  </div>
                ) : (
                  <div className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-600 text-xs font-semibold">
                    ក្រៅម៉ោង ៧:០០ - ១៧:០០
                  </div>
                )}
                <ExportActionBar
                  onExportExcel={handleExportHourlyExcel}
                  onImportExcelFile={
                    user.isAdmin
                      ? async (file) => {
                          const rows = await readExcelFileToObjects(file);
                          if (!rows.length) {
                            notify('មិនមានទិន្នន័យក្នុងឯកសារ Excel ទេ!', 'warning');
                            return;
                          }
                          const confirmed = await confirmReplaceOnImport(confirmAction, 'កាលវិភាគម៉ោងធ្វើការ');
                          if (!confirmed) return;
                          const res = await apiPost<{ success: boolean; message: string }>('/api/timetable/import', {
                            isAdmin: true,
                            rows,
                            mode: 'replace',
                          });
                          notify(res.message, res.success ? 'success' : 'error');
                          if (res.success) fetchWorkHours();
                        }
                      : undefined
                  }
                  showImport={user.isAdmin}
                  onExportPdf={handleExportHourlyPdf}
                  printRef={hourlyPrintRef}
                  fileName={`ម៉ោងធ្វើការ_${selectedDate}`}
                  orientation="landscape"
                  shareTitle="បុគ្គលិកនៅតាមម៉ោង — វិទ្យាល័យ ស្រែណូយ"
                  shareText={`ថ្ងៃ${selectedDay} (${selectedDate}) • ម៉ោង ${effectiveSlotDisplay}`}
                  clearModuleKey="timetable"
                  clearModuleLabel="ទិន្នន័យកាលវិភាគម៉ោងធ្វើការ"
                  userForClear={user}
                  canClearOnExport={user.isAdmin}
                  onAfterClear={fetchWorkHours}
                  compact
                />
              </div>
            </div>

            {/* Filters: Hour, Day, Date */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">១. ជ្រើសរើសម៉ោង</label>
                <select
                  value={selectedHour}
                  onChange={(e) => setSelectedHour(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
                >
                  <option value="AUTO">
                    ⚡ ស្វ័យប្រវត្តិតាមម៉ោងជាក់ស្ដែង ({currentSlot ? toKhmerNum(currentSlot) : 'ទាំងអស់'})
                  </option>
                  <option value="ALL">ទាំងអស់ (០៧:០០ - ១៧:០០)</option>
                  {HOUR_SLOTS.map((slot) => (
                    <option key={slot} value={slot}>
                      ម៉ោង {toKhmerNum(slot)} {slot === currentSlot ? '(កំពុងដំណើរការ)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">២. ជ្រើសរើសថ្ងៃ</label>
                <select
                  value={selectedDay}
                  onChange={(e) => setSelectedDay(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
                >
                  <option value="ALL">គ្រប់ថ្ងៃ</option>
                  {WORK_DAYS.map((d) => (
                    <option key={d} value={d}>
                      ថ្ងៃ{d}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">៣. ថ្ងៃទីខែឆ្នាំ</label>
                <div className="relative flex items-center">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => handleDateChange(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono-num"
                  />
                </div>
              </div>
            </div>

            {/* Quick Hour Strip */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                onClick={() => setSelectedHour('AUTO')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap border ${
                  selectedHour === 'AUTO'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                ស្វ័យប្រវត្តិ
              </button>
              <button
                type="button"
                onClick={() => setSelectedHour('ALL')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap border ${
                  selectedHour === 'ALL'
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                គ្រប់ម៉ោង
              </button>
              {HOUR_SLOTS.map((slot) => {
                const isNow = slot === currentSlot;
                const isActive = effectiveSlotDisplay === slot;
                return (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => setSelectedHour(slot)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap border font-mono-num ${
                      isActive
                        ? 'bg-blue-700 text-white border-blue-700'
                        : isNow
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {slot}
                  </button>
                );
              })}
            </div>

            {/* Print/Table Wrapper */}
            <div ref={hourlyPrintRef} className="space-y-4 bg-white p-1">
              <div className="text-center font-muol text-xs text-slate-900 hidden print:block">
                {orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ'} — បុគ្គលិកនៅតាមម៉ោង ({selectedDate})
              </div>

              {/* Timetable Entries */}
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="official-table">
                  <thead>
                    <tr>
                      <th className="w-10">ល.រ</th>
                      <th>ម៉ោង</th>
                      <th>ថ្ងៃ</th>
                      <th>បុគ្គលិក / គ្រូបង្រៀន</th>
                      <th>តួនាទី</th>
                      <th>មុខវិជ្ជា / ការងារ</th>
                      <th>ថ្នាក់ / បន្ទប់</th>
                      <th>ស្ថានភាពជាក់ស្ដែង</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading && entries.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="text-center py-6 text-slate-400">
                          កំពុងទាញទិន្នន័យកាលវិភាគ...
                        </td>
                      </tr>
                    ) : entries.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="text-center py-6 text-slate-400">
                          មិនមានបុគ្គលិកជាប់កាលវិភាគក្នុងម៉ោង/ថ្ងៃដែលបានជ្រើសរើសទេ
                        </td>
                      </tr>
                    ) : (
                      entries.map((item, idx) => {
                        const isNowRow = item.hourSlot === currentSlot;
                        return (
                          <tr key={item.id} className={isNowRow ? 'bg-emerald-50/50' : ''}>
                            <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                            <td className="text-center font-mono-num font-bold whitespace-nowrap">
                              {item.hourSlot}
                            </td>
                            <td className="text-center whitespace-nowrap">ថ្ងៃ{item.day}</td>
                            <td className="font-bold text-slate-900 whitespace-nowrap">{item.employee}</td>
                            <td className="text-center text-slate-600">{item.duty || '-'}</td>
                            <td className="font-semibold text-blue-900">{item.subject || '-'}</td>
                            <td className="text-center whitespace-nowrap">
                              {item.gradeClass || '-'} {item.room ? `(${item.room})` : ''}
                            </td>
                            <td className="text-center whitespace-nowrap">
                              <span
                                className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                                  item.liveStatus === 'មានវត្តមាន'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : item.liveStatus === 'សុំច្បាប់'
                                    ? 'bg-purple-100 text-purple-800'
                                    : item.liveStatus === 'បេសកកម្ម'
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {item.liveStatus}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Admin / Office Duty Staff */}
              {adminDutyStaff.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-800">
                    🧑‍💼 គណៈគ្រប់គ្រង និងបុគ្គលិកការិយាល័យប្រចាំការ ({toKhmerNum(adminDutyStaff.length)} នាក់)
                  </div>
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="official-table">
                      <thead>
                        <tr>
                          <th className="w-10">ល.រ</th>
                          <th>គោត្តនាម-នាម</th>
                          <th>តួនាទី</th>
                          <th>ទូរសព្ទ</th>
                          <th>ស្ថានភាពជាក់ស្ដែង</th>
                        </tr>
                      </thead>
                      <tbody>
                        {adminDutyStaff.map((st, idx) => (
                          <tr key={st.id}>
                            <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                            <td className="font-bold text-slate-900">{st.nameKh}</td>
                            <td className="text-center">{st.duty}</td>
                            <td className="text-center font-mono-num">{st.phone || '-'}</td>
                            <td className="text-center">
                              <span
                                className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                                  st.liveStatus === 'មានវត្តមាន'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : st.liveStatus === 'សុំច្បាប់'
                                    ? 'bg-purple-100 text-purple-800'
                                    : st.liveStatus === 'បេសកកម្ម'
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-blue-50 text-blue-800'
                                }`}
                              >
                                {st.liveStatus}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {(() => {
                const dt = getKhmerFormattedDates(selectedDate || undefined, orgInfo?.placeShort);
                return (
                  <div className="hidden print:flex justify-end pt-4 pr-4 text-[11px] leading-relaxed text-slate-900">
                    <div className="text-center min-w-[240px] space-y-0.5">
                      <div>{dt.lunarLine}</div>
                      <div>{dt.solarLine}</div>
                      <div className="font-bold mt-1">នាយកសាលា</div>
                    </div>
                  </div>
                );
              })()}
            </div>
          </section>

          {/* Admin Timetable Management */}
          {user.isAdmin && (
            <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-xs space-y-3">
              <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
                <Clock className="w-4 h-4 text-blue-700" />
                <span>គ្រប់គ្រងកាលវិភាគបង្រៀន / ម៉ោងធ្វើការ (Admin)</span>
              </div>

              <form onSubmit={handleAddTimetable} className="grid grid-cols-2 md:grid-cols-6 gap-2 text-xs">
                <select
                  value={newEmp}
                  onChange={(e) => setNewEmp(e.target.value)}
                  className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                >
                  {staffList.map((e) => (
                    <option key={e.id} value={e.nameKh}>
                      {e.nameKh}
                    </option>
                  ))}
                </select>
                <select
                  value={newDay}
                  onChange={(e) => setNewDay(e.target.value)}
                  className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white"
                >
                  {WORK_DAYS.map((d) => (
                    <option key={d} value={d}>
                      ថ្ងៃ{d}
                    </option>
                  ))}
                </select>
                <select
                  value={newHour}
                  onChange={(e) => setNewHour(e.target.value)}
                  className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-mono-num"
                >
                  {HOUR_SLOTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newSubject}
                  onChange={(e) => setNewSubject(e.target.value)}
                  placeholder="មុខវិជ្ជា/ការងារ..."
                  className="px-2.5 py-2 rounded-xl border border-slate-300"
                />
                <input
                  type="text"
                  value={newClass}
                  onChange={(e) => setNewClass(e.target.value)}
                  placeholder="ថ្នាក់ (ឧ. 10A)..."
                  className="px-2.5 py-2 rounded-xl border border-slate-300"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>បន្ថែម</span>
                </button>
              </form>

              <div className="max-h-60 overflow-y-auto border border-slate-200 rounded-xl">
                <table className="official-table">
                  <thead>
                    <tr>
                      <th>ថ្ងៃ</th>
                      <th>ម៉ោង</th>
                      <th>ឈ្មោះបុគ្គលិក</th>
                      <th>មុខវិជ្ជា</th>
                      <th>ថ្នាក់ / បន្ទប់</th>
                      <th className="w-16">លុប</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allTimetable.slice(0, 40).map((t) => (
                      <tr key={t.id}>
                        <td className="text-center">ថ្ងៃ{t.day}</td>
                        <td className="text-center font-mono-num">{t.hourSlot}</td>
                        <td className="font-semibold">{t.employee}</td>
                        <td>{t.subject}</td>
                        <td className="text-center">{t.gradeClass}</td>
                        <td className="text-center">
                          <button
                            type="button"
                            onClick={() => handleDeleteTimetable(t.id)}
                            className="p-1 text-red-600 hover:bg-red-50 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}

      {subTab === 'report' && (
        <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-muol text-sm md:text-base text-slate-900">
                📊 របាយការណ៍ម៉ោងធ្វើការសរុប និងប្រចាំថ្ងៃ
              </h2>
              <p className="text-xs text-slate-500">
                គណនាម៉ោងធ្វើការជាក់ស្ដែង (វេនព្រឹក + វេនរសៀល) តាមថ្ងៃ ខែ ឆ្នាំ ឬបុគ្គលិក
              </p>
            </div>
            <ExportActionBar
              onExportExcel={handleExportReportExcel}
              onExportPdf={handleExportReportPdf}
              printRef={reportPrintRef}
              fileName={`របាយការណ៍ម៉ោងធ្វើការ_${getTodayYMDLocal()}`}
              orientation="landscape"
              shareTitle="របាយការណ៍ម៉ោងធ្វើការសរុប — វិទ្យាល័យ ស្រែណូយ"
              shareText={`បុគ្គលិកសរុប ${reportSummary.length} នាក់`}
              clearModuleKey="timetable"
              clearModuleLabel="ទិន្នន័យកាលវិភាគម៉ោងធ្វើការ"
              userForClear={user}
              canClearOnExport={user.isAdmin}
              onAfterClear={fetchWorkHours}
              compact
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">ប្រភេទរបាយការណ៍</label>
              <select
                value={reportMode}
                onChange={(e) => setReportMode(e.target.value as any)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
              >
                <option value="today">ថ្ងៃនេះ</option>
                <option value="daily">ជ្រើសរើសតាមថ្ងៃ</option>
                <option value="monthly">ប្រចាំខែ</option>
                <option value="yearly">ប្រចាំឆ្នាំ</option>
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">កាលបរិច្ឆេទ / ខែ / ឆ្នាំ</label>
              {reportMode === 'daily' || reportMode === 'today' ? (
                <input
                  type="date"
                  value={reportMode === 'today' ? getTodayYMDLocal() : reportDate}
                  disabled={reportMode === 'today'}
                  onChange={(e) => setReportDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono-num"
                />
              ) : reportMode === 'monthly' ? (
                <input
                  type="month"
                  value={reportMonth}
                  onChange={(e) => setReportMonth(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono-num"
                />
              ) : (
                <input
                  type="number"
                  value={reportYear}
                  onChange={(e) => setReportYear(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono-num"
                />
              )}
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">បុគ្គលិក</label>
              {user.isAdmin ? (
                <select
                  value={reportEmp}
                  onChange={(e) => setReportEmp(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                >
                  <option value="ALL">បុគ្គលិកទាំងអស់</option>
                  {staffList.map((s) => (
                    <option key={s.id} value={s.nameKh}>
                      {s.nameKh}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold">
                  {user.nameKh}
                </div>
              )}
            </div>
          </div>

          <div ref={reportPrintRef} className="space-y-4 bg-white p-1">
            <div className="text-center font-muol text-xs text-slate-900 hidden print:block">
              {orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ'} — របាយការណ៍ម៉ោងធ្វើការបុគ្គលិក
            </div>

            {/* Summary Table */}
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="official-table">
                <thead>
                  <tr>
                    <th className="w-10">ល.រ</th>
                    <th>គោត្តនាម-នាម</th>
                    <th>តួនាទី</th>
                    <th>ថ្ងៃបំពេញការងារ</th>
                    <th>ម៉ោងព្រឹក (ម៉ោង)</th>
                    <th>ម៉ោងរសៀល (ម៉ោង)</th>
                    <th>ម៉ោងសរុប</th>
                  </tr>
                </thead>
                <tbody>
                  {reportLoading && reportSummary.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="text-center py-6 text-slate-400">
                        កំពុងគណនាម៉ោងធ្វើការ...
                      </td>
                    </tr>
                  ) : reportSummary.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="text-center py-6 text-slate-400">
                        មិនមានទិន្នន័យម៉ោងធ្វើការទេ
                      </td>
                    </tr>
                  ) : (
                    reportSummary.map((r) => (
                      <tr key={r.employee}>
                        <td className="text-center tabular-nums">{toKhmerNum(r.no)}</td>
                        <td className="font-bold text-slate-900">{r.employee}</td>
                        <td className="text-center">{r.duty}</td>
                        <td className="text-center tabular-nums font-semibold">
                          {toKhmerNum(r.workedDays)} ថ្ងៃ
                        </td>
                        <td className="text-center font-mono-num">{r.morningHours.toFixed(2)} h</td>
                        <td className="text-center font-mono-num">{r.afternoonHours.toFixed(2)} h</td>
                        <td className="text-center font-mono-num font-bold text-indigo-800">
                          {r.totalHours.toFixed(2)} h
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Daily Detail Logs */}
            {reportDailyLogs.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-800">
                  📋 លម្អិតការចូល-ចេញប្រចាំថ្ងៃ ({toKhmerNum(reportDailyLogs.length)} កំណត់ត្រា)
                </div>
                <div className="overflow-x-auto rounded-xl border border-slate-200 max-h-80 overflow-y-auto">
                  <table className="official-table text-[11px]">
                    <thead>
                      <tr>
                        <th>កាលបរិច្ឆេទ</th>
                        <th>គោត្តនាម-នាម</th>
                        <th>ព្រឹក ចូល</th>
                        <th>ព្រឹក ចេញ</th>
                        <th>សរុបព្រឹក</th>
                        <th>រសៀល ចូល</th>
                        <th>រសៀល ចេញ</th>
                        <th>សរុបរសៀល</th>
                        <th>សរុបថ្ងៃ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reportDailyLogs.slice(0, 100).map((d, i) => (
                        <tr key={`${d.date}-${d.employee}-${i}`}>
                          <td className="text-center font-mono-num">{d.date}</td>
                          <td className="font-bold">{d.employee}</td>
                          <td className="text-center font-mono-num">{d.mIn}</td>
                          <td className="text-center font-mono-num">{d.mOut}</td>
                          <td className="text-center font-mono-num">{d.mHours.toFixed(2)} h</td>
                          <td className="text-center font-mono-num">{d.aIn}</td>
                          <td className="text-center font-mono-num">{d.aOut}</td>
                          <td className="text-center font-mono-num">{d.aHours.toFixed(2)} h</td>
                          <td className="text-center font-mono-num font-bold text-blue-800">
                            {d.totalHours.toFixed(2)} h
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {(() => {
              const target = reportMode === 'daily' ? reportDate : undefined;
              const dt = getKhmerFormattedDates(target, orgInfo?.placeShort);
              return (
                <div className="hidden print:flex justify-end pt-4 pr-4 text-[11px] leading-relaxed text-slate-900">
                  <div className="text-center min-w-[240px] space-y-0.5">
                    <div>{dt.lunarLine}</div>
                    <div>{dt.solarLine}</div>
                    <div className="font-bold mt-1">នាយកសាលា</div>
                  </div>
                </div>
              );
            })()}
          </div>
        </section>
      )}
        </>
      )}
    </div>
  );
}
