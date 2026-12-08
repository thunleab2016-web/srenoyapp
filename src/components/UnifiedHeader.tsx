import React, { useEffect, useState } from 'react';
import {
  Bell,
  LogOut,
  MapPin,
  QrCode,
  Settings,
  RefreshCw,
  Megaphone,
  Mail,
  ChevronDown,
  ChevronUp,
  Menu,
  Moon,
  Sun,
  Fingerprint,
  KeyRound,
} from 'lucide-react';
import type {
  AppSettings,
  DailyAdminSummary,
  MonthlyPersonalSummary,
  OrgInfo,
  StudentScopeStats,
  UserSession,
} from '../types';
import { KH_DAYS, KH_MONTHS, getCambodiaNowParts, toKhmerNum } from '../utils/khmer';
import {
  toKhmerAcademicYear,
  type AcademicYear,
} from '../utils/academicYear';
import { useTheme } from '../utils/theme';
import { PWAInstallButton } from './PwaControls';
import { useUi } from './UiFeedback';

export interface WorkspaceTabDef {
  id: string;
  label: string;
  adminOnly?: boolean;
  superAdminOnly?: boolean;
  permission?: (u: UserSession) => boolean;
}

interface UnifiedHeaderProps {
  user: UserSession;
  orgInfo: OrgInfo;
  settings: AppSettings;
  activeTab: string;
  tabs: WorkspaceTabDef[];
  onSelectTab: (tabId: string) => void;
  studentStats: StudentScopeStats | null;
  gps: { lat: number | null; lon: number | null; distIn: number | null };
  onRefreshGps: () => void;
  onOpenQrScan: () => void;
  onOpenAdminSettings: () => void;
  onOpenBiometricSecurity?: () => void;
  onOpenAccountProfile?: () => void;
  onOpenAnnouncement: () => void;
  onOpenDirectInfo: () => void;
  onOpenNotifications: () => void;
  onOpenMobileMenu?: () => void;
  unreadCount: number;
  pendingCount: number;
  syncing: boolean;
  onManualSync: () => void;
  onLogout: () => void;
  academicYear: AcademicYear;
}

export function UnifiedHeader({
  user,
  orgInfo,
  settings,
  activeTab,
  tabs,
  onSelectTab,
  studentStats,
  gps,
  onRefreshGps,
  onOpenQrScan,
  onOpenAdminSettings,
  onOpenBiometricSecurity,
  onOpenAccountProfile,
  onOpenAnnouncement,
  onOpenDirectInfo,
  onOpenNotifications,
  onOpenMobileMenu,
  unreadCount,
  pendingCount,
  syncing,
  onManualSync,
  onLogout,
  academicYear,
}: UnifiedHeaderProps) {
  const [clock, setClock] = useState(() => new Date());
  const { isDark, toggleTheme } = useTheme();
  const { bellRinging } = useUi();

  useEffect(() => {
    const id = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const isSuperAdmin = Boolean(user.isSuperAdmin || user.nameKh === 'Admin');

  const visibleTabs = tabs.filter((t) => {
    if (t.superAdminOnly && !isSuperAdmin) return false;
    if (t.adminOnly && !user.isAdmin) return false;
    if (t.permission && !t.permission(user)) return false;
    return true;
  });

  const activeTabObj = visibleTabs.find((t) => t.id === activeTab);
  const activeTabCleanLabel = (activeTabObj?.label || orgInfo.orgName)
    .replace(/^[^\u1780-\u17FFA-Za-z0-9]+/, '')
    .trim();

  const khNow = getCambodiaNowParts(clock);
  const hh = String(khNow.hour).padStart(2, '0');
  const mm = String(khNow.minute).padStart(2, '0');
  const ss = String(khNow.second).padStart(2, '0');
  const dayLabel = `ថ្ងៃ${KH_DAYS[khNow.weekday]} ទី${toKhmerNum(String(khNow.day).padStart(2, '0'))} ខែ${KH_MONTHS[khNow.month - 1]} ${toKhmerNum(khNow.year)}`;

  const totalBell = unreadCount + pendingCount;

  return (
    <header className="bg-white/95 backdrop-blur-md border-b border-slate-200 sticky top-0 z-40 no-print">
      {/* MOBILE COMPACT TOP BAR (56px) — Clean 3-action layout */}
      <div className="md:hidden h-14 px-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onSelectTab('attendance')}
          className="flex items-center gap-2.5 min-w-0 text-left"
        >
          <div className="w-8 h-8 rounded-lg bg-blue-800 text-white flex items-center justify-center font-muol text-[11px] shrink-0">
            សណ
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-sm text-slate-900 truncate">
                {activeTab === 'attendance' ? orgInfo.orgName : activeTabCleanLabel}
              </span>
              {settings.isSystemDenied && (
                <span className="text-[10px] font-bold text-red-700 shrink-0">បិទ</span>
              )}
            </div>
            <div className="text-[11px] text-slate-500 flex items-center gap-1.5 font-mono-num truncate">
              <span>
                {hh}:{mm}
              </span>
              <span aria-hidden="true">·</span>
              <span className="truncate font-siemreap">{user.nameKh}</span>
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onRefreshGps}
            aria-label="ទាញ GPS ផ្ទាល់"
            className="min-w-[40px] min-h-[40px] px-2 rounded-lg border border-slate-200 bg-slate-50 active:bg-slate-100 flex items-center justify-center gap-1 text-[11px] font-semibold text-slate-700 whitespace-nowrap shrink-0"
          >
            <MapPin
              className={`w-4 h-4 shrink-0 ${
                gps.lat !== null
                  ? (gps.distIn ?? 0) <= settings.maxDistIn
                    ? 'text-emerald-600'
                    : 'text-amber-600'
                  : 'text-red-500'
              }`}
            />
            {gps.distIn !== null && (
              <span className="font-mono-num text-[11px]">{toKhmerNum(gps.distIn)}m</span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenNotifications}
            aria-label="សារជូនដំណឹង និងការអនុម័ត"
            className={`relative min-w-[40px] min-h-[40px] rounded-lg border active:bg-slate-100 flex items-center justify-center transition-colors shrink-0 ${
              bellRinging
                ? 'border-amber-400 bg-amber-50 text-amber-700'
                : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            <Bell className={`w-4 h-4 ${bellRinging ? 'animate-bell-ring' : ''}`} />
            {totalBell > 0 && (
              <span className="absolute top-1 right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                {totalBell > 99 ? '99+' : totalBell}
              </span>
            )}
          </button>

          {onOpenMobileMenu && (
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label="បើកម៉ឺនុយមុខងារទាំងអស់"
              className="min-w-[40px] min-h-[40px] rounded-lg border border-slate-200 bg-slate-50 active:bg-slate-100 text-slate-700 flex items-center justify-center shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* DESKTOP CLEAN HEADER */}
      <div className="hidden md:block w-full px-5">
        <div className="h-14 flex items-center justify-between gap-6">
          {/* Zone 1: School Identity + Live Time */}
          <button
            type="button"
            onClick={() => onSelectTab('attendance')}
            className="flex items-center gap-2.5 min-w-0 text-left"
          >
            <div className="w-9 h-9 rounded-lg bg-blue-800 text-white flex items-center justify-center font-muol text-xs shrink-0">
              សណ
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-muol text-sm text-slate-900 whitespace-nowrap truncate">
                  {orgInfo.orgName}
                </h1>
                {settings.isSystemDenied && (
                  <span className="text-[11px] font-bold text-red-700 whitespace-nowrap">
                    (បិទវត្តមាន)
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                <span>{dayLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num font-semibold text-slate-700">
                  {hh}:{mm}:{ss}
                </span>
                <span aria-hidden="true">·</span>
                <span>ឆ្នាំសិក្សា {toKhmerAcademicYear(academicYear)}</span>
              </div>
            </div>
          </button>

          {/* Zone 2: User Identity + Grouped Utilities + Primary QR Action */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-2.5 pr-2.5 border-r border-slate-200">
              {user.photoUrl && (
                <img
                  src={user.photoUrl}
                  alt={user.nameKh}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
                />
              )}
              <div className="text-right">
                <div className="text-xs font-bold text-slate-900 whitespace-nowrap">
                  {user.nameKh}
                </div>
                <div className="text-[11px] text-slate-500 whitespace-nowrap flex items-center justify-end gap-1.5 tabular-nums">
                  <span>
                    {isSuperAdmin ? 'Admin' : user.duty || 'បុគ្គលិក'}
                    {user.homeroomClass ? ` · ${user.homeroomClass}` : ''}
                  </span>
                  {studentStats && studentStats.total > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            user.isAdmin ||
                            user.assignedClasses.length > 0 ||
                            (user.teachingClasses?.length ?? 0) > 0
                          ) {
                            onSelectTab('homeroom');
                          }
                        }}
                        title={studentStats.scopeLabel}
                        className="font-semibold text-slate-700 hover:text-blue-700 transition-colors"
                      >
                        សិស្ស {toKhmerNum(studentStats.total)} (ស្រី {toKhmerNum(studentStats.female)})
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            <PWAInstallButton compact />

            {/* Clean grouped icon toolbar */}
            <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-50 border border-slate-200">
              <button
                type="button"
                onClick={toggleTheme}
                title={isDark ? 'ប្ដូរទៅពន្លឺ (Light Mode)' : 'ប្ដូរទៅងងឹត (Dark Mode)'}
                aria-label={isDark ? 'ប្ដូរទៅ Light Mode' : 'ប្ដូរទៅ Dark Mode'}
                className="w-8 h-8 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white flex items-center justify-center transition-colors"
              >
                {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={onManualSync}
                title="ធ្វើបច្ចុប្បន្នភាពទិន្នន័យ"
                className="w-8 h-8 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white flex items-center justify-center transition-colors"
              >
                <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin text-blue-700' : ''}`} />
              </button>

              {user.isAdmin && (
                <>
                  <button
                    type="button"
                    onClick={onOpenAnnouncement}
                    title="ប្រកាសព័ត៌មានជាសាធារណៈ"
                    className="w-8 h-8 rounded-lg text-slate-600 hover:text-red-700 hover:bg-white flex items-center justify-center transition-colors"
                  >
                    <Megaphone className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={onOpenDirectInfo}
                    title="ផ្ដល់ព័ត៌មានផ្ទាល់ទៅបុគ្គលិក"
                    className="w-8 h-8 rounded-lg text-slate-600 hover:text-blue-700 hover:bg-white flex items-center justify-center transition-colors"
                  >
                    <Mail className="w-4 h-4" />
                  </button>
                </>
              )}

              {onOpenAccountProfile && (
                <button
                  type="button"
                  onClick={onOpenAccountProfile}
                  title="ប្ដូរលេខសម្ងាត់ផ្ទាល់ខ្លួន និងទាញហត្ថលេខាពី Link"
                  aria-label="ប្ដូរលេខសម្ងាត់ផ្ទាល់ខ្លួន និងហត្ថលេខា"
                  className="w-8 h-8 rounded-lg text-teal-700 hover:bg-white flex items-center justify-center transition-colors"
                >
                  <KeyRound className="w-4 h-4" />
                </button>
              )}

              {onOpenBiometricSecurity && (
                <button
                  type="button"
                  onClick={onOpenBiometricSecurity}
                  title="សុវត្ថិភាព · ស្កែនក្រយៅដៃ & ទម្រង់មុខ (iOS / Android)"
                  className="w-8 h-8 rounded-lg text-blue-700 hover:bg-white flex items-center justify-center transition-colors"
                >
                  <Fingerprint className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={onOpenAdminSettings}
                title={
                  user.isAdmin
                    ? 'QR ការិយាល័យ និងការកំណត់ផ្សេងៗ (រួមទាំងឆ្នាំសិក្សា)'
                    : 'ការកំណត់ផ្សេងៗ & ឆ្នាំសិក្សា'
                }
                className="w-8 h-8 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white flex items-center justify-center transition-colors"
              >
                <Settings className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onOpenNotifications}
                title="សារជូនដំណឹង និងការអនុម័ត"
                className={`relative w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
                  bellRinging
                    ? 'bg-amber-50 text-amber-700'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                }`}
              >
                <Bell className={`w-4 h-4 ${bellRinging ? 'animate-bell-ring' : ''}`} />
                {totalBell > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-red-600 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                    {totalBell > 99 ? '99+' : totalBell}
                  </span>
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenQrScan}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>ស្កែន QR</span>
            </button>

            <button
              type="button"
              onClick={onLogout}
              title="ចាកចេញពីគណនី"
              className="w-8 h-8 rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50 flex items-center justify-center transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}

interface AttendanceSummaryStripProps {
  user: UserSession;
  mySummary: MonthlyPersonalSummary | null;
  adminSummary: DailyAdminSummary | null;
  onOpenReportFilter: (status: 'ON_TIME' | 'ABSENT' | 'LATE' | 'EARLY') => void;
}

export function AttendanceSummaryStrip({
  user,
  mySummary,
  adminSummary,
  onOpenReportFilter,
}: AttendanceSummaryStripProps) {
  const [mobileOverviewOpen, setMobileOverviewOpen] = useState(false);

  return (
    <div className="bg-white border-b border-slate-200/80 no-print">
      <div className="max-w-7xl mx-auto px-3 md:px-6 py-2">
        {/* Mobile Compact Summary Toggle */}
        <div className="md:hidden space-y-2">
          <button
            type="button"
            onClick={() => setMobileOverviewOpen((v) => !v)}
            className="w-full min-h-[38px] flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-left text-xs"
          >
            <span className="truncate text-slate-700 tabular-nums">
              <strong className="text-slate-900">សង្ខេប៖</strong> ចូល{' '}
              {toKhmerNum(mySummary?.totalCheckIns ?? 0)} · ទាន់{' '}
              {toKhmerNum(mySummary?.onTimeCount ?? 0)} · យឺត{' '}
              {toKhmerNum(mySummary?.lateCount ?? 0)}
              {user.isAdmin && adminSummary
                ? ` · ថ្ងៃនេះ ${toKhmerNum(adminSummary.presentToday)}/${toKhmerNum(
                    adminSummary.expectedToday ?? adminSummary.totalStaff
                  )}`
                : ''}
            </span>
            {mobileOverviewOpen ? (
              <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
            )}
          </button>

          {mobileOverviewOpen && (
            <div className="space-y-2 pb-1">
              <div className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-700 tabular-nums">
                <span className="font-bold text-slate-900">{mySummary?.monthLabel || 'ខែនេះ'}៖</span>
                <span>ចុះចូល {toKhmerNum(mySummary?.totalCheckIns ?? 0)}</span>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-700">ទាន់ {toKhmerNum(mySummary?.onTimeCount ?? 0)}</span>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700">យឺត {toKhmerNum(mySummary?.lateCount ?? 0)}</span>
                <span aria-hidden="true">·</span>
                <span>ច្បាប់ {toKhmerNum(mySummary?.leaveDays ?? 0)} ថ្ងៃ</span>
                <span aria-hidden="true">·</span>
                <span>បេសកកម្ម {toKhmerNum(mySummary?.missionDays ?? 0)} ថ្ងៃ</span>
              </div>

              {user.isAdmin && adminSummary && (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenReportFilter('ON_TIME')}
                    className="text-left bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 flex items-center justify-between active:bg-slate-100"
                  >
                    <span className="text-xs font-medium text-slate-700">មកទាន់ពេល</span>
                    <span className="text-sm font-bold text-emerald-700 font-mono-num">
                      {toKhmerNum(adminSummary.onTimeToday ?? adminSummary.presentToday)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenReportFilter('ABSENT')}
                    className="text-left bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 flex items-center justify-between active:bg-slate-100"
                  >
                    <span className="text-xs font-medium text-slate-700">អវត្តមាន</span>
                    <span className="text-sm font-bold text-red-700 font-mono-num">
                      {toKhmerNum(adminSummary.absentOrPending)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenReportFilter('LATE')}
                    className="text-left bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 flex items-center justify-between active:bg-slate-100"
                  >
                    <span className="text-xs font-medium text-slate-700">មកយឺត</span>
                    <span className="text-sm font-bold text-amber-700 font-mono-num">
                      {toKhmerNum(adminSummary.lateToday)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenReportFilter('EARLY')}
                    className="text-left bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 flex items-center justify-between active:bg-slate-100"
                  >
                    <span className="text-xs font-medium text-slate-700">ចេញមុនម៉ោង</span>
                    <span className="text-sm font-bold text-slate-800 font-mono-num">
                      {toKhmerNum(adminSummary.earlyToday ?? 0)}
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Desktop Clean Inline Summary Strip */}
        <div className="hidden md:flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-600 tabular-nums">
            <span className="font-bold text-slate-800">
              {mySummary?.monthLabel || 'ខែនេះ'}៖
            </span>
            <span>
              ចុះចូល <strong className="text-slate-900">{toKhmerNum(mySummary?.totalCheckIns ?? 0)}</strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>
              ទាន់ពេល <strong className="text-emerald-700">{toKhmerNum(mySummary?.onTimeCount ?? 0)}</strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>
              យឺត <strong className="text-amber-700">{toKhmerNum(mySummary?.lateCount ?? 0)}</strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>
              ច្បាប់ <strong className="text-slate-800">{toKhmerNum(mySummary?.leaveDays ?? 0)} ថ្ងៃ</strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>
              បេសកកម្ម <strong className="text-slate-800">{toKhmerNum(mySummary?.missionDays ?? 0)} ថ្ងៃ</strong>
            </span>
          </div>

          {user.isAdmin && adminSummary && (
            <div className="flex items-center divide-x divide-slate-200 rounded-lg border border-slate-200 bg-slate-50/70 overflow-hidden tabular-nums">
              <button
                type="button"
                onClick={() => onOpenReportFilter('ON_TIME')}
                className="px-2.5 py-1 hover:bg-white text-slate-700 font-medium transition-colors whitespace-nowrap"
              >
                ទាន់ពេល{' '}
                <strong className="font-mono-num text-emerald-700">
                  {toKhmerNum(adminSummary.onTimeToday ?? adminSummary.presentToday)}
                </strong>
              </button>
              <button
                type="button"
                onClick={() => onOpenReportFilter('ABSENT')}
                className="px-2.5 py-1 hover:bg-white text-slate-700 font-medium transition-colors whitespace-nowrap"
              >
                អវត្តមាន{' '}
                <strong className="font-mono-num text-red-700">
                  {toKhmerNum(adminSummary.absentOrPending)}
                </strong>
              </button>
              <button
                type="button"
                onClick={() => onOpenReportFilter('LATE')}
                className="px-2.5 py-1 hover:bg-white text-slate-700 font-medium transition-colors whitespace-nowrap"
              >
                យឺត{' '}
                <strong className="font-mono-num text-amber-700">
                  {toKhmerNum(adminSummary.lateToday)}
                </strong>
              </button>
              <button
                type="button"
                onClick={() => onOpenReportFilter('EARLY')}
                className="px-2.5 py-1 hover:bg-white text-slate-700 font-medium transition-colors whitespace-nowrap"
              >
                ចេញមុន{' '}
                <strong className="font-mono-num text-slate-900">
                  {toKhmerNum(adminSummary.earlyToday ?? 0)}
                </strong>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
