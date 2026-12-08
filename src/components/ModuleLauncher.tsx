import React from 'react';
import { ArrowLeft, ChevronRight, Layers } from 'lucide-react';

export interface LauncherTheme {
  badgeGradient: string;
  badgeShadow: string;
  cardHover: string;
  titleHover: string;
  pillBg: string;
  pillText: string;
}

export const LAUNCHER_THEMES: Record<string, LauncherTheme> = {
  blue: {
    badgeGradient: 'bg-gradient-to-br from-blue-500 to-indigo-600 text-white',
    badgeShadow: 'shadow-md shadow-blue-500/25',
    cardHover: 'hover:border-blue-300 hover:bg-blue-50/40 dark:hover:border-blue-500/50 dark:hover:bg-blue-950/30',
    titleHover: 'group-hover:text-blue-700 dark:group-hover:text-blue-300',
    pillBg: 'bg-blue-50 border-blue-200',
    pillText: 'text-blue-700',
  },
  emerald: {
    badgeGradient: 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white',
    badgeShadow: 'shadow-md shadow-emerald-500/25',
    cardHover: 'hover:border-emerald-300 hover:bg-emerald-50/40 dark:hover:border-emerald-500/50 dark:hover:bg-emerald-950/30',
    titleHover: 'group-hover:text-emerald-700 dark:group-hover:text-emerald-300',
    pillBg: 'bg-emerald-50 border-emerald-200',
    pillText: 'text-emerald-700',
  },
  amber: {
    badgeGradient: 'bg-gradient-to-br from-amber-500 to-orange-600 text-white',
    badgeShadow: 'shadow-md shadow-amber-500/25',
    cardHover: 'hover:border-amber-300 hover:bg-amber-50/40 dark:hover:border-amber-500/50 dark:hover:bg-amber-950/30',
    titleHover: 'group-hover:text-amber-800 dark:group-hover:text-amber-300',
    pillBg: 'bg-amber-50 border-amber-200',
    pillText: 'text-amber-800',
  },
  violet: {
    badgeGradient: 'bg-gradient-to-br from-violet-500 to-purple-600 text-white',
    badgeShadow: 'shadow-md shadow-violet-500/25',
    cardHover: 'hover:border-violet-300 hover:bg-violet-50/40 dark:hover:border-violet-500/50 dark:hover:bg-violet-950/30',
    titleHover: 'group-hover:text-violet-700 dark:group-hover:text-violet-300',
    pillBg: 'bg-violet-50 border-violet-200',
    pillText: 'text-violet-700',
  },
  rose: {
    badgeGradient: 'bg-gradient-to-br from-rose-500 to-pink-600 text-white',
    badgeShadow: 'shadow-md shadow-rose-500/25',
    cardHover: 'hover:border-rose-300 hover:bg-rose-50/40 dark:hover:border-rose-500/50 dark:hover:bg-rose-950/30',
    titleHover: 'group-hover:text-rose-700 dark:group-hover:text-rose-300',
    pillBg: 'bg-rose-50 border-rose-200',
    pillText: 'text-rose-700',
  },
  cyan: {
    badgeGradient: 'bg-gradient-to-br from-cyan-500 to-sky-600 text-white',
    badgeShadow: 'shadow-md shadow-cyan-500/25',
    cardHover: 'hover:border-cyan-300 hover:bg-cyan-50/40 dark:hover:border-cyan-500/50 dark:hover:bg-cyan-950/30',
    titleHover: 'group-hover:text-cyan-700 dark:group-hover:text-cyan-300',
    pillBg: 'bg-cyan-50 border-cyan-200',
    pillText: 'text-cyan-700',
  },
  indigo: {
    badgeGradient: 'bg-gradient-to-br from-indigo-500 to-blue-700 text-white',
    badgeShadow: 'shadow-md shadow-indigo-500/25',
    cardHover: 'hover:border-indigo-300 hover:bg-indigo-50/40 dark:hover:border-indigo-500/50 dark:hover:bg-indigo-950/30',
    titleHover: 'group-hover:text-indigo-700 dark:group-hover:text-indigo-300',
    pillBg: 'bg-indigo-50 border-indigo-200',
    pillText: 'text-indigo-700',
  },
  teal: {
    badgeGradient: 'bg-gradient-to-br from-teal-500 to-emerald-700 text-white',
    badgeShadow: 'shadow-md shadow-teal-500/25',
    cardHover: 'hover:border-teal-300 hover:bg-teal-50/40 dark:hover:border-teal-500/50 dark:hover:bg-teal-950/30',
    titleHover: 'group-hover:text-teal-700 dark:group-hover:text-teal-300',
    pillBg: 'bg-teal-50 border-teal-200',
    pillText: 'text-teal-700',
  },
  fuchsia: {
    badgeGradient: 'bg-gradient-to-br from-fuchsia-500 to-purple-600 text-white',
    badgeShadow: 'shadow-md shadow-fuchsia-500/25',
    cardHover: 'hover:border-fuchsia-300 hover:bg-fuchsia-50/40 dark:hover:border-fuchsia-500/50 dark:hover:bg-fuchsia-950/30',
    titleHover: 'group-hover:text-fuchsia-700 dark:group-hover:text-fuchsia-300',
    pillBg: 'bg-fuchsia-50 border-fuchsia-200',
    pillText: 'text-fuchsia-700',
  },
};

const THEME_KEYS = Object.keys(LAUNCHER_THEMES);

export function getLauncherTheme(colorKey?: string, index = 0): LauncherTheme {
  if (colorKey && LAUNCHER_THEMES[colorKey]) return LAUNCHER_THEMES[colorKey];
  const key = THEME_KEYS[Math.abs(index) % THEME_KEYS.length];
  return LAUNCHER_THEMES[key];
}

export function getModuleColorKey(tabId: string): string {
  switch (tabId) {
    case 'attendance':
    case 'stateproperty':
    case 'masterdata':
      return 'blue';
    case 'homeroom':
    case 'finance':
    case 'attreport':
    case 'gsheets':
      return 'emerald';
    case 'announcements':
    case 'scholarship':
    case 'requests':
    case 'gslides':
      return 'amber';
    case 'techinspect':
    case 'teacherinspect':
    case 'library':
      return 'teal';
    case 'schedule':
    case 'infor':
      return 'indigo';
    case 'workhours':
    case 'mission':
      return 'cyan';
    case 'leave':
      return 'violet';
    case 'youthcouncil':
    case 'secschool':
      return 'blue';
    case 'meetings':
      return 'fuchsia';
    case 'suggestions':
    case 'reports':
      return 'rose';
    default:
      return 'blue';
  }
}

export interface LauncherItem {
  id: string;
  label: string;
  desc?: string;
  icon?: React.ComponentType<{ className?: string }>;
  badge?: string | number;
  colorKey?: string;
}

interface ModuleLauncherGridProps {
  title: string;
  subtitle?: string;
  headerIcon?: React.ReactNode;
  headerColorKey?: string;
  items: LauncherItem[];
  onSelect: (id: string) => void;
  columns?: 2 | 3 | 4;
  topRightExtra?: React.ReactNode;
}

export function ModuleLauncherGrid({
  title,
  subtitle,
  headerIcon,
  headerColorKey = 'blue',
  items,
  onSelect,
  columns = 3,
  topRightExtra,
}: ModuleLauncherGridProps) {
  const hdrTheme = getLauncherTheme(headerColorKey, 0);
  const gridCols =
    columns === 2
      ? 'grid-cols-1 sm:grid-cols-2'
      : columns === 4
      ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';

  return (
    <div className="space-y-4 animate-view-enter">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center gap-3.5 min-w-0">
          {headerIcon && (
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${hdrTheme.badgeGradient} ${hdrTheme.badgeShadow}`}
            >
              {headerIcon}
            </div>
          )}
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        {topRightExtra && <div className="flex flex-wrap items-center gap-2">{topRightExtra}</div>}
      </div>

      <div className={`grid ${gridCols} gap-3.5`}>
        {items.map((item, idx) => {
          const theme = getLauncherTheme(item.colorKey, idx);
          const Icon = item.icon || Layers;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className={`group launcher-tile text-left bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 shadow-xs hover:shadow-md flex items-center justify-between gap-3.5 ${theme.cardHover}`}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div
                  className={`launcher-icon-badge w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${theme.badgeGradient} ${theme.badgeShadow}`}
                >
                  <Icon className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <div
                    className={`text-sm font-extrabold text-slate-900 dark:text-slate-100 leading-snug ${theme.titleHover}`}
                  >
                    {item.label}
                  </div>
                  {item.desc && (
                    <div className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2 leading-relaxed">
                      {item.desc}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {item.badge !== undefined && item.badge !== '' && (
                  <span
                    className={`px-2 py-0.5 rounded-lg border text-[11px] font-extrabold tabular-nums ${theme.pillBg} ${theme.pillText}`}
                  >
                    {item.badge}
                  </span>
                )}
                <ChevronRight className="w-4 h-4 text-slate-400 group-hover:translate-x-0.5 group-hover:text-slate-700 transition-transform" />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface ModuleBackBarProps {
  onBack: () => void;
  activeLabel: string;
  moduleTitle?: string;
  rightExtra?: React.ReactNode;
}

export function ModuleBackBar({
  onBack,
  activeLabel,
  moduleTitle,
  rightExtra,
}: ModuleBackBarProps) {
  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shadow-xs no-print">
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onBack}
          className="nav-btn-animated inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-slate-800 to-slate-700 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-extrabold shadow-xs transition-all active:scale-95 shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5 nav-icon-animated" />
          <span>ត្រឡប់ទៅប៊ូតុងមុខងារ</span>
        </button>
        <div className="min-w-0 flex items-center gap-1.5 text-xs">
          {moduleTitle && (
            <>
              <span className="hidden sm:inline text-slate-400 font-semibold truncate">
                {moduleTitle}
              </span>
              <span className="hidden sm:inline text-slate-300">/</span>
            </>
          )}
          <span className="font-extrabold text-slate-900 dark:text-white truncate">
            {activeLabel}
          </span>
        </div>
      </div>
      {rightExtra && <div className="flex flex-wrap items-center gap-2">{rightExtra}</div>}
    </div>
  );
}
