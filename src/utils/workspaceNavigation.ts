import type { LucideIcon } from 'lucide-react';
import {
  AlertTriangle,
  Award,
  Banknote,
  BarChart3,
  Barcode,
  BookCheck,
  BookMarked,
  BookOpen,
  Calendar,
  CalendarDays,
  CheckSquare,
  ClipboardCheck,
  Clock,
  Download,
  FileBarChart2,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Globe,
  GraduationCap,
  HardDriveDownload,
  HeartPulse,
  IdCard,
  Inbox,
  Landmark,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  ListChecks,
  Map,
  Network,
  Package,
  Pencil,
  PieChart,
  Presentation,
  QrCode,
  Receipt,
  ScrollText,
  Search,
  Send,
  ShieldCheck,
  ShoppingCart,
  Sliders,
  TrendingUp,
  Trophy,
  Upload,
  UserCheck,
  UserCog,
  Users,
  Wallet,
} from 'lucide-react';
import type { UserSession } from '../types.ts';
import { isLeadershipOrAdmin } from './khmer.ts';
import { hasGrantedTab } from './rolePermissions.ts';

export interface WorkspaceSubTabDef {
  id: string;
  label: string;
  icon?: LucideIcon;
}

export interface WorkspaceNavContext {
  canManageLibrary: boolean;
  libraryViewMode: 'librarian' | 'staff';
}

export function canUserManageFinance(user: UserSession): boolean {
  if (isLeadershipOrAdmin(user) || hasGrantedTab(user, 'finance')) return true;
  const duty = String(user.duty || '');
  return (
    duty.includes('គណនេយ្យ') ||
    duty.includes('បេឡា') ||
    duty.includes('ហិរញ្ញវត្ថុ') ||
    duty.includes('ហេរញ្ញិក')
  );
}

export function canRequestOnBehalfOfStaff(user: UserSession): boolean {
  return Boolean(user.isAdmin || canUserManageFinance(user));
}

export function getModuleSubTabs(
  tabId: string,
  user: UserSession,
  ctx?: WorkspaceNavContext
): WorkspaceSubTabDef[] {
  switch (tabId) {
    case 'schedule': {
      const list: WorkspaceSubTabDef[] = [
        { id: 'emp', label: 'កាលវិភាគបុគ្គលិក', icon: Users },
        { id: 'class', label: 'កាលវិភាគតាមថ្នាក់', icon: CalendarDays },
      ];
      if (user.isAdmin) {
        list.push({ id: 'all', label: 'សរុបរួម (Admin)', icon: LayoutGrid });
      }
      list.push({ id: 'time', label: 'ម៉ោងចូល-ចេញប្រចាំថ្ងៃ', icon: Clock });
      return list;
    }

    case 'workhours':
      return [
        { id: 'hourly', label: 'បុគ្គលិកនៅតាមម៉ោង (៧:០០-១៧:០០)', icon: Clock },
        { id: 'report', label: 'របាយការណ៍ម៉ោងធ្វើការសរុប', icon: BarChart3 },
      ];

    case 'homeroom': {
      const hasHomeroomScope =
        user.isAdmin || (user.assignedClasses?.length ?? 0) > 0 || hasGrantedTab(user, 'homeroom');
      const hasTeachingScope = (user.teachingClasses?.length ?? 0) > 0;
      if (!hasHomeroomScope && hasTeachingScope) {
        return [
          { id: 'attendance', label: '៤. ការស្រង់វត្តមានសិស្ស', icon: UserCheck },
          { id: 'inspection', label: '៩. កំណត់ត្រាអធិការកិច្ច', icon: ClipboardCheck },
          { id: 'lessonProgress', label: '១២. ស្រង់ភាគរយមេរៀនតាមមុខវិជ្ជា', icon: TrendingUp },
        ];
      }
      return [
        { id: 'studentInfo', label: '១. ព័ត៌មានសិស្ស', icon: Users },
        { id: 'exams', label: '២. ការប្រឡង', icon: FileText },
        { id: 'reports', label: '៣. របាយការណ៍', icon: FileBarChart2 },
        { id: 'attendance', label: '៤. ការស្រង់វត្តមានសិស្ស', icon: UserCheck },
        { id: 'scholarship', label: '៥. អាហារូបករណ៍សិស្ស', icon: Award },
        { id: 'discipline', label: '៦. វិន័យ ប័ណ្ណសរសើរ & Report Card', icon: ShieldCheck },
        { id: 'council', label: '៧. ក្រុមប្រឹក្សាសិស្ស (១៥+៥)', icon: Network },
        { id: 'inventory', label: '៨. បញ្ជីសារពើភណ្ឌ', icon: Package },
        { id: 'inspection', label: '៩. កំណត់ត្រាអធិការកិច្ច', icon: ClipboardCheck },
        { id: 'textbooks', label: '១០. បញ្ជីខ្ចី-សងសៀវភៅសិក្សាគោល', icon: BookOpen },
        { id: 'health', label: '១១. តាមដានសុខភាពសិស្ស', icon: HeartPulse },
        { id: 'lessonProgress', label: '១២. ស្រង់ភាគរយមេរៀនតាមមុខវិជ្ជា', icon: TrendingUp },
      ];
    }

    case 'youthcouncil':
      return [
        { id: 'roster', label: 'បញ្ជីឈ្មោះ', icon: Users },
        { id: 'orgchart', label: 'រចនាសម្ព័ន្ធក្រុមប្រឹក្សាកុមារ-យុវជន', icon: Network },
        { id: 'directive', label: 'លិខិតបង្គាប់ការ', icon: ScrollText },
        { id: 'badges', label: 'ផ្លាកឈ្មោះ (QR)', icon: QrCode },
        { id: 'plans', label: 'ផែនការសកម្មភាព', icon: ListChecks },
        { id: 'leaderboard', label: 'តារាងពិន្ទុ', icon: Trophy },
      ];

    case 'scholarship':
      return [
        { id: 'ROSTER', label: '១. បញ្ជីឈ្មោះសិស្សអាហារូបករណ៍', icon: Users },
        { id: 'CERTIFICATE', label: '២. លិខិតបញ្ជាក់ចុះឈ្មោះចូលរៀន (A4)', icon: Award },
      ];

    case 'library': {
      const isLibrarianMode = Boolean(ctx?.canManageLibrary && ctx?.libraryViewMode !== 'staff');
      if (isLibrarianMode) {
        return [
          { id: 'dashboard', label: 'ផ្ទាំងគ្រប់គ្រង & បញ្ជីសៀវភៅ', icon: LayoutDashboard },
          { id: 'direct_borrow', label: 'ចូលអាន & ខ្ចីផ្ទាល់ (អត់ទូរស័ព្ទ)', icon: BookCheck },
          { id: 'textbooks_bulk', label: 'សៀវភៅសិក្សាគោល & Excel QR', icon: FileSpreadsheet },
          { id: 'damaged_lost', label: 'ខូចខាត/បាត់ & រំលឹក Telegram', icon: AlertTriangle },
          { id: 'map_directory', label: 'ផែនទីទូរ & បញ្ជីទីតាំង QR', icon: Map },
          { id: 'internal_rules', label: 'បទបញ្ជាផ្ទៃក្នុងបណ្ណាល័យ', icon: ScrollText },
          { id: 'qr_checkin', label: 'QR Code & កំណត់បណ្ណារក្ស', icon: QrCode },
          { id: 'approvals', label: 'សំណើខ្ចី-សង-ខ្ចីបន្ត', icon: Inbox },
          { id: 'readers', label: 'បញ្ជីអ្នកចូលអាន & តាមថ្នាក់', icon: Users },
          { id: 'loans', label: 'សៀវភៅខ្ចី & ផុតកំណត់', icon: BookMarked },
          { id: 'barcode', label: 'បង្កើត & ព្រីន QR Code សៀវភៅ', icon: Barcode },
          { id: 'opac', label: 'ស្វែងរកសៀវភៅ (OPAC)', icon: Search },
          { id: 'digital', label: 'បណ្ណាល័យឌីជីថល', icon: Globe },
          { id: 'digital_stats', label: 'ស្ថិតិបណ្ណាល័យឌីជីថល', icon: BarChart3 },
          { id: 'members', label: 'គ្រប់គ្រងសមាជិក', icon: UserCog },
          { id: 'reports', label: 'របាយការណ៍ប្រចាំខែ', icon: FileBarChart2 },
        ];
      }
      return [
        { id: 'checkin', label: 'ចូលអានបណ្ណាល័យ', icon: QrCode },
        { id: 'personal', label: 'ខ្ចីផ្ទាល់ខ្លួន', icon: BookOpen },
        { id: 'class_borrow', label: 'ខ្ចីសម្រាប់ថ្នាក់', icon: Users },
        { id: 'return', label: 'សងសៀវភៅ', icon: BookCheck },
        { id: 'digital', label: 'បណ្ណាល័យឌីជីថល', icon: Globe },
      ];
    }

    case 'techinspect': {
      const list: WorkspaceSubTabDef[] = [];
      if (user.canTechInspect) {
        list.push({ id: 'dir', label: 'លិខិតបង្គាប់ការ', icon: ScrollText });
      }
      list.push(
        { id: 'self', label: 'ប័ណ្ណស្វ័យវាយតម្លៃគណៈគ្រប់គ្រង', icon: CheckSquare },
        { id: 'requests', label: 'សំណើសុំអធិការកិច្ច', icon: Send },
        { id: 'plan', label: 'ផែនការអធិការកិច្ច', icon: CalendarDays },
        { id: 'tool', label: 'ឧបករណ៍ (៨៩ សូចនាករ)', icon: ListChecks },
        { id: 'rep', label: 'របាយការណ៍អធិការកិច្ច', icon: FileBarChart2 },
        { id: 'staffself', label: 'ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន', icon: UserCheck }
      );
      return list;
    }

    case 'teacherinspect':
      return [
        { id: 'records', label: '១. លទ្ធផលអធិការកិច្ច (៨៩ សូចនាករ)', icon: ClipboardCheck },
        { id: 'plans', label: '២. ផែនការត្រៀមចុះអធិការកិច្ច', icon: CalendarDays },
        { id: 'requests', label: '៣. ស្នើសុំអធិការកិច្ច', icon: Send },
        { id: 'staffself', label: '៤. ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន', icon: UserCheck },
      ];

    case 'finance': {
      const canFinance = canUserManageFinance(user);
      const list: WorkspaceSubTabDef[] = [];
      if (canFinance) {
        list.push({ id: 'plan', label: 'ផែនការចំណាយត្រីមាស', icon: CalendarDays });
        list.push({ id: 'cash_schedule', label: 'តារាងដាក់-ដកសាច់ប្រាក់', icon: Wallet });
      }
      list.push({ id: 'notices', label: 'ជូនដំណឹងថវិកាចូល', icon: Banknote });
      if (canFinance) {
        list.push({ id: 'bank_withdrawal', label: 'ដកប្រាក់ធនាគារ', icon: Landmark });
      }
      list.push({ id: 'teacher_request', label: 'ស្នើសុំថវិកាគ្រូ', icon: Receipt });
      if (canFinance) {
        list.push({ id: 'cash_count', label: 'តារាងរាប់សាច់ប្រាក់', icon: FileCheck2 });
      }
      list.push({ id: 'procurement', label: 'គ្រោងទិញ · ស្នើសុំ · បែងចែកសម្ភារៈ', icon: ShoppingCart });
      if (canFinance) {
        list.push({ id: 'ledger', label: 'សៀវភៅសាច់ប្រាក់ & ធនាគារ', icon: BookOpen });
        list.push({ id: 'reports', label: 'របាយការណ៍ MEF/MoEYS', icon: PieChart });
      }
      return list;
    }

    case 'stateproperty':
      return [
        { id: 'book', label: 'សៀវភៅបញ្ជីសារពើភណ្ឌផ្លូវការ', icon: BookOpen },
        { id: 'qr', label: 'គ្រប់គ្រងសម្ភារៈ & បង្កើត/ស្កែន QR', icon: QrCode },
      ];

    case 'requests':
      return [
        { id: 'material', label: '១. ពាក្យស្នើសុំសម្ភារៈ (A4)', icon: Package },
        { id: 'budget', label: '២. ពាក្យស្នើសុំថវិកា (A4)', icon: Wallet },
      ];

    case 'reports':
      return [
        { id: 'work', label: 'របាយការណ៍ការងារ', icon: FileBarChart2 },
        { id: 'trends', label: 'និន្នាការអត្រាវត្តមានប្រចាំខែ', icon: TrendingUp },
      ];

    case 'infor':
      return [
        { id: 'list', label: 'បញ្ជីឈ្មោះបុគ្គលិក', icon: IdCard },
        { id: 'edit', label: 'កែប្រែទិន្នន័យបុគ្គលិក', icon: Pencil },
      ];

    case 'gsheets': {
      const list: WorkspaceSubTabDef[] = [
        { id: 'browser', label: 'បើក & កែប្រែ Sheets', icon: FileSpreadsheet },
        { id: 'push', label: 'ផ្ញើទិន្នន័យសាលា → Sheets', icon: Upload },
      ];
      if (user.isAdmin || hasGrantedTab(user, 'gsheets')) {
        list.push({ id: 'import', label: 'នាំចូលពី Sheets → ប្រព័ន្ធ', icon: Download });
      }
      return list;
    }

    case 'gslides':
      return [
        { id: 'browser', label: 'បើក & កែប្រែ Slides', icon: Presentation },
        { id: 'generator', label: 'បង្កើតស្លាយរបាយការណ៍សាលា', icon: Layers },
      ];

    case 'attreport':
      return [
        { id: 'official', label: 'បញ្ជីវត្តមានផ្លូវការ (ថ្ងៃ/សប្តាហ៍/ខែ)', icon: ClipboardCheck },
        { id: 'filter', label: 'តារាងច្រោះទិន្នន័យលម្អិត', icon: Search },
        { id: 'trends', label: 'ក្រាហ្វនិន្នាការវត្តមាន (សប្តាហ៍/ខែ)', icon: BarChart3 },
      ];

    case 'masterdata':
      return [
        { id: 'ledger', label: '១. តារាងវត្តមាន & នាំចូល', icon: FolderKanban },
        { id: 'staff', label: '២. បញ្ជីបុគ្គលិកស្នូល', icon: GraduationCap },
        { id: 'missions_leaves', label: '៣. បេសកកម្ម & សុំច្បាប់', icon: Calendar },
        { id: 'config', label: '៤. ការកំណត់ប្រព័ន្ធ & ថ្ងៃឈប់', icon: Sliders },
        { id: 'backup', label: '៥. បម្រុងទុក & ស្ដារទិន្នន័យ', icon: HardDriveDownload },
      ];

    default:
      return [];
  }
}

export function getDefaultSubTabForModule(
  tabId: string,
  user: UserSession,
  ctx?: WorkspaceNavContext
): string {
  switch (tabId) {
    case 'homeroom': {
      const hasHomeroomScope =
        user.isAdmin || (user.assignedClasses?.length ?? 0) > 0 || hasGrantedTab(user, 'homeroom');
      const hasTeachingScope = (user.teachingClasses?.length ?? 0) > 0;
      return !hasHomeroomScope && hasTeachingScope ? 'attendance' : 'studentInfo';
    }
    case 'youthcouncil':
      return 'orgchart';
    case 'techinspect':
      return user.canTechInspect ? 'dir' : 'plan';
    case 'finance':
      return canUserManageFinance(user) ? 'plan' : 'teacher_request';
    default: {
      const list = getModuleSubTabs(tabId, user, ctx);
      return list[0]?.id || '';
    }
  }
}

export interface WorkspaceNavGroupDef {
  id: string;
  label: string;
  tabIds: string[];
}

export const WORKSPACE_NAV_GROUPS: WorkspaceNavGroupDef[] = [
  {
    id: 'group_attendance_ops',
    label: 'វត្តមាន & បុគ្គលិក',
    tabIds: ['attendance', 'schedule', 'workhours', 'leave', 'mission', 'attreport', 'meetings'],
  },
  {
    id: 'group_tech_sec',
    label: 'បច្ចេកទេស & SEC_School',
    tabIds: ['techinspect', 'teacherinspect', 'secschool'],
  },
  {
    id: 'group_comms_reports',
    label: 'ប្រកាស & របាយការណ៍',
    tabIds: ['announcements', 'reports', 'suggestions'],
  },
  {
    id: 'group_finance_prop',
    label: 'ហិរញ្ញវត្ថុ & ទ្រព្យរដ្ឋ',
    tabIds: ['finance', 'stateproperty'],
  },
  {
    id: 'group_google_master',
    label: 'Google & ទិន្នន័យមេ',
    tabIds: ['gsheets', 'gslides', 'usagelogs', 'masterdata'],
  },
];

export const WORKSPACE_SIDEBAR_ORDER: Array<
  { type: 'group'; groupId: string } | { type: 'tab'; tabId: string }
> = [
  { type: 'group', groupId: 'group_attendance_ops' },
  { type: 'group', groupId: 'group_comms_reports' },
  { type: 'tab', tabId: 'homeroom' },
  { type: 'tab', tabId: 'youthcouncil' },
  { type: 'tab', tabId: 'scholarship' },
  { type: 'tab', tabId: 'library' },
  { type: 'group', groupId: 'group_tech_sec' },
  { type: 'tab', tabId: 'requests' },
  { type: 'group', groupId: 'group_finance_prop' },
  { type: 'tab', tabId: 'infor' },
  { type: 'group', groupId: 'group_google_master' },
];

export function getParentGroupForTab(tabId: string): WorkspaceNavGroupDef | undefined {
  return WORKSPACE_NAV_GROUPS.find((g) => g.tabIds.includes(tabId));
}

