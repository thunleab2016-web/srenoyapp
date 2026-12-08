import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import * as XLSX from 'xlsx';
import {
  Award,
  CalendarRange,
  Check,
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  FileDown,
  FileText,
  IdCard,
  Link2,
  Network,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Trophy,
  Unlink,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  Employee,
  OrgInfo,
  UserSession,
  YouthCouncilBranch,
  YouthCouncilData,
  YouthCouncilDirective,
  YouthCouncilMember,
  YouthCouncilPlanItem,
  YouthCouncilPlanPeriod,
  YouthCouncilRoleTier,
} from '../types';
import { apiGet, apiPost } from '../utils/api';
import { confirmClearModuleAfterExport, confirmReplaceOnImport } from '../utils/exportClear';
import { isLeadershipOrAdmin, toKhmerNum } from '../utils/khmer';
import { hasGrantedTab } from '../utils/rolePermissions';
import { toKhmerAcademicYear, type AcademicYear } from '../utils/academicYear';
import { ModuleBackBar, ModuleLauncherGrid, type LauncherItem } from './ModuleLauncher';
import { useUi } from './UiFeedback';
import {
  ADVISORY_BOARD_ROLES,
  COUNCIL_BRANCHES,
  COUNCIL_ROLES,
  MOEYS_COUNCIL_SECTORS,
  OFFICIAL_CHART_COLUMNS,
  PLAN_PERIOD_TABS,
  ROLE_TIERS,
  createDefaultDirective,
  createDefaultYouthCouncilPlans,
  defaultRoleForTier,
  exportYouthCouncilDirectivePdf,
  exportYouthCouncilOrgChartPdf,
  formatAdvisoryBoardDisplayRole,
  getBranchLabel,
  getBranchShortLabel,
  getDirectiveLinkedMembers,
  getRoleOrder,
  getRoleTierLabel,
  getRoleTierOrder,
  getSectorFullName,
  getSectorName,
  inferBranchFromClass,
  isMemberLinkedToDirective,
  matchAdvisoryBoardRole,
  pickSingleAdvisoryLeader,
  printYouthCouncilBadgesA4,
  printYouthCouncilDirective,
  printYouthCouncilOrgChart,
  printYouthCouncilPlan,
  printYouthCouncilRoster,
  resolveMemberRoleTier,
  splitVicePresidents,
} from './youthCouncilDefaults';

interface StudentPoolItem {
  id: string;
  studentId: string;
  studentName: string;
  gender: string;
  className: string;
  phone: string;
  photo: string;
}

interface StaffPoolItem {
  id: string;
  nameKh: string;
  gender: string;
  duty: string;
  phone: string;
  photo: string;
}

interface YouthCouncilLeaderboardEntry {
  key: string;
  studentId: string;
  studentName: string;
  gender: string;
  className: string;
  photo: string;
  branch: 'CHILDREN' | 'YOUTH';
  councilRole: string;
  councilPoints: number;
  planActivities: number;
  classCouncilPoints: number;
  classCouncilCount: number;
  meritPoints: number;
  meritCount: number;
  libraryVisits: number;
  libraryBookTxns: number;
  libraryPoints: number;
  totalPoints: number;
  activitiesCount: number;
}

interface YouthCouncilApiResponse {
  success: boolean;
  data: YouthCouncilData | null;
  studentPool?: StudentPoolItem[];
  staffPool?: StaffPoolItem[];
  homeroomCouncil?: Record<string, unknown> | null;
  leaderboard?: YouthCouncilLeaderboardEntry[];
}

type SubTabId = 'roster' | 'orgchart' | 'directive' | 'badges' | 'plans' | 'leaderboard';

interface YouthCouncilViewProps {
  user: UserSession;
  orgInfo: OrgInfo;
  staffList: Employee[];
  activeAcademicYear: AcademicYear;
  onPreviewCouncilMember: (memberCode: string) => void;
  externalSubTab?: string;
  externalSubTabSignal?: number;
  onSubTabChange?: (subTabId: string) => void;
}

const SUB_TABS: Array<{
  id: SubTabId;
  label: string;
  desc: string;
  colorKey: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'roster',
    label: 'បញ្ជីឈ្មោះ',
    desc: 'គ្រប់គ្រងសមាជិកក្រុមប្រឹក្សាកុមារ និងយុវជន តាមផ្នែក និងសាខា',
    colorKey: 'blue',
    icon: Users,
  },
  {
    id: 'orgchart',
    label: 'រចនាសម្ព័ន្ធក្រុមប្រឹក្សាកុមារ-យុវជន',
    desc: 'បង្ហាញតារាងរចនាសម្ព័ន្ធផ្លូវការ បោះពុម្ព A4 និងទាញចេញ PDF',
    colorKey: 'indigo',
    icon: Network,
  },
  {
    id: 'directive',
    label: 'លិខិតបង្គាប់ការ',
    desc: 'រៀបចំសេចក្ដីសម្រេច តួនាទីភារកិច្ច ៨ ផ្នែក និងបោះពុម្ព A4',
    colorKey: 'amber',
    icon: FileText,
  },
  {
    id: 'badges',
    label: 'ផ្លាកឈ្មោះ (QR)',
    desc: 'បោះពុម្ពផ្លាកសម្គាល់សមាជិក និង QR Code ស្កែនផ្ទៀងផ្ទាត់',
    colorKey: 'teal',
    icon: IdCard,
  },
  {
    id: 'plans',
    label: 'ផែនការសកម្មភាព',
    desc: 'កំណត់ និងតាមដានផែនការប្រចាំឆ្នាំ ត្រីមាស ខែ សប្ដាហ៍ និងថ្ងៃ',
    colorKey: 'emerald',
    icon: CalendarRange,
  },
  {
    id: 'leaderboard',
    label: 'តារាងពិន្ទុ',
    desc: 'ចំណាត់ថ្នាក់សកម្មភាពសមាជិក អំពើល្អ និងការចូលរួមបណ្ណាល័យ',
    colorKey: 'violet',
    icon: Trophy,
  },
];

const PLAN_STATUS_LIST: Array<YouthCouncilPlanItem['status']> = [
  'មិនទាន់អនុវត្ត',
  'កំពុងអនុវត្ត',
  'សម្រេចបាន',
];

function generateNextMemberCode(existing: YouthCouncilMember[], academicYear: string): string {
  const yrShort = (academicYear || '2026').split('-').pop()?.slice(-2) || '26';
  let maxNum = 0;
  existing.forEach((m) => {
    const match = String(m.memberCode || '').match(/(\d+)$/);
    if (match) maxNum = Math.max(maxNum, Number(match[1]));
  });
  return `CYC${yrShort}-${String(maxNum + 1).padStart(3, '0')}`;
}

export function YouthCouncilView({
  user,
  orgInfo,
  staffList,
  activeAcademicYear,
  onPreviewCouncilMember,
  externalSubTab,
  externalSubTabSignal,
  onSubTabChange,
}: YouthCouncilViewProps) {
  const { notify, confirmAction } = useUi();
  const canManageStructure = isLeadershipOrAdmin(user) || hasGrantedTab(user, 'youthcouncil');

  const [subTab, setSubTab] = useState<SubTabId>(() => {
    const valid: SubTabId[] = ['roster', 'orgchart', 'directive', 'badges', 'plans', 'leaderboard'];
    return valid.includes(externalSubTab as SubTabId)
      ? (externalSubTab as SubTabId)
      : 'orgchart';
  });
  const [showLauncher, setShowLauncher] = useState<boolean>(
    () => !(externalSubTabSignal && externalSubTabSignal > 0)
  );
  const prevExtSignalRef = useRef<number>(externalSubTabSignal || 0);

  useEffect(() => {
    const cur = externalSubTabSignal || 0;
    if (cur === prevExtSignalRef.current) return;
    prevExtSignalRef.current = cur;
    const valid: SubTabId[] = ['roster', 'orgchart', 'directive', 'badges', 'plans', 'leaderboard'];
    if (cur > 0 && valid.includes(externalSubTab as SubTabId)) {
      setSubTab(externalSubTab as SubTabId);
      setShowLauncher(false);
    } else if (cur === 0) {
      setShowLauncher(true);
    }
  }, [externalSubTabSignal, externalSubTab]);

  useEffect(() => {
    onSubTabChange?.(subTab);
  }, [subTab, onSubTabChange]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const [studentPool, setStudentPool] = useState<StudentPoolItem[]>([]);
  const [staffPool, setStaffPool] = useState<StaffPoolItem[]>([]);
  const [homeroomCouncilRaw, setHomeroomCouncilRaw] = useState<Record<string, unknown> | null>(null);
  const [leaderboard, setLeaderboard] = useState<YouthCouncilLeaderboardEntry[]>([]);
  const [leaderboardRefreshing, setLeaderboardRefreshing] = useState(false);
  const [lbSearch, setLbSearch] = useState('');
  const [lbBranch, setLbBranch] = useState<'ALL' | 'YOUTH' | 'CHILDREN'>('ALL');
  const [lbClassFilter, setLbClassFilter] = useState('ALL');

  const principalDefaultName = useMemo(() => {
    const found = staffList.find((e) => /នាយក(?!រង)/.test(e.duty || ''));
    return found?.nameKh || '';
  }, [staffList]);

  const [data, setData] = useState<YouthCouncilData>(() => ({
    academicYear: activeAcademicYear,
    councilTitle: `ក្រុមប្រឹក្សាកុមារ និងយុវជនកម្ពុជា ${orgInfo.orgName}`,
    members: [],
    directives: [createDefaultDirective(orgInfo, activeAcademicYear, '')],
    plans: createDefaultYouthCouncilPlans(),
  }));

  // Roster filters
  const [rosterSearch, setRosterSearch] = useState('');
  const [rosterBranch, setRosterBranch] = useState<'ALL' | YouthCouncilBranch>('ALL');
  const [rosterSector, setRosterSector] = useState<string>('ALL');

  // Member modal state
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');
  const [memberForm, setMemberForm] = useState<Omit<YouthCouncilMember, 'id'>>({
    memberCode: '',
    sourceType: 'STUDENT',
    sourceId: '',
    fullName: '',
    gender: 'ប្រុស',
    className: '',
    branch: 'YOUTH',
    roleTier: 'MEMBER',
    role: 'សមាជិក',
    sectorId: 1,
    includeInDirective: true,
    linkedDirectiveId: '',
    phone: '',
    photo: '',
    academicYear: activeAcademicYear,
    status: 'សកម្ម',
    note: '',
  });

  // Org chart scope, display mode & Admin quick-assign bar
  const [orgScope, setOrgScope] = useState<'ALL' | 'YOUTH' | 'CHILDREN'>('ALL');
  const [orgChartMode, setOrgChartMode] = useState<'diagram' | 'manage'>('diagram');
  const [leaderPickerOpen, setLeaderPickerOpen] = useState(false);
  const [quickAssignSearch, setQuickAssignSearch] = useState('');
  const [quickAssignTier, setQuickAssignTier] = useState<YouthCouncilRoleTier>('PRESIDENT');
  const [quickAssignSector, setQuickAssignSector] = useState<number>(0);
  const [quickAssignBindPdf, setQuickAssignBindPdf] = useState<boolean>(true);

  // Directive state
  const [selectedDirectiveId, setSelectedDirectiveId] = useState<string>('');

  // Badges state
  const [badgeSearch, setBadgeSearch] = useState('');
  const [badgeBranch, setBadgeBranch] = useState<'ALL' | YouthCouncilBranch>('ALL');
  const [selectedBadgeIds, setSelectedBadgeIds] = useState<string[]>([]);
  const [badgeQrMap, setBadgeQrMap] = useState<Record<string, string>>({});
  const [printingBadges, setPrintingBadges] = useState(false);

  // Plans state
  const [planPeriod, setPlanPeriod] = useState<YouthCouncilPlanPeriod>('annual');
  const [planSubFilter, setPlanSubFilter] = useState<string>('ALL');
  const [planSectorFilter, setPlanSectorFilter] = useState<string>('ALL');
  const [planStatusFilter, setPlanStatusFilter] = useState<string>('ALL');
  const [planSearch, setPlanSearch] = useState('');
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [planForm, setPlanForm] = useState<Omit<YouthCouncilPlanItem, 'id'>>({
    periodType: 'annual',
    subPeriod: 'ពេញមួយឆ្នាំសិក្សា',
    dateRange: '',
    title: '',
    sectorId: 1,
    branch: 'ALL',
    responsible: '',
    expectedOutput: '',
    resources: '',
    status: 'មិនទាន់អនុវត្ត',
    note: '',
  });

  const hydratedRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const orgInfoRef = useRef(orgInfo);
  orgInfoRef.current = orgInfo;
  const principalDefaultNameRef = useRef(principalDefaultName);
  principalDefaultNameRef.current = principalDefaultName;
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  const fetchYouthCouncilData = useCallback(
    async (withLoading = true) => {
      if (withLoading) setLoading(true);
      else setLeaderboardRefreshing(true);
      try {
        const res = await apiGet<YouthCouncilApiResponse>('/api/youth-council');
        const curOrgInfo = orgInfoRef.current;
        const curPrincipal = principalDefaultNameRef.current;
        const sPool = res.studentPool || [];
        const ePool = res.staffPool || [];
        setStudentPool(sPool);
        setStaffPool(ePool);
        setHomeroomCouncilRaw(res.homeroomCouncil || null);
        setLeaderboard(Array.isArray(res.leaderboard) ? res.leaderboard : []);

        if (withLoading || !hydratedRef.current) {
          if (res.data) {
            const loaded: YouthCouncilData = {
              academicYear: res.data.academicYear || activeAcademicYear,
              councilTitle:
                res.data.councilTitle || `ក្រុមប្រឹក្សាកុមារ និងយុវជនកម្ពុជា ${curOrgInfo.orgName}`,
              members: Array.isArray(res.data.members) ? res.data.members : [],
              directives:
                Array.isArray(res.data.directives) && res.data.directives.length > 0
                  ? res.data.directives
                  : [createDefaultDirective(curOrgInfo, activeAcademicYear, curPrincipal)],
              plans:
                Array.isArray(res.data.plans) && res.data.plans.length > 0
                  ? res.data.plans
                  : createDefaultYouthCouncilPlans(),
              updatedAt: res.data.updatedAt,
              updatedBy: res.data.updatedBy,
            };
            setData(loaded);
            setSelectedDirectiveId(loaded.directives[0]?.id || '');
          } else {
            const seededMembers: YouthCouncilMember[] = [];
            const principal = ePool.find((e) => /នាយក(?!រង)/.test(e.duty || ''));
            const singleLeader = principal || ePool.find((e) => /នាយករង/.test(e.duty || ''));
            if (singleLeader) {
              const isVice = /នាយករង/.test(singleLeader.duty || '');
              seededMembers.push({
                id: `YCM-SEED-1`,
                memberCode: generateNextMemberCode(seededMembers, activeAcademicYear),
                sourceType: 'STAFF',
                sourceId: singleLeader.id,
                fullName: singleLeader.nameKh,
                gender: singleLeader.gender || 'ប្រុស',
                className: singleLeader.duty || (isVice ? 'នាយករង' : 'នាយកសាលា'),
                branch: 'ADVISORY',
                roleTier: 'ADVISORY',
                role: isVice ? 'នាយករង' : 'នាយក',
                sectorId: 0,
                phone: singleLeader.phone || '',
                photo: singleLeader.photo || '',
                academicYear: activeAcademicYear,
                status: 'សកម្ម',
              });
            }
            const defaultDir = createDefaultDirective(
              curOrgInfo,
              activeAcademicYear,
              principal?.nameKh || curPrincipal
            );
            const initial: YouthCouncilData = {
              academicYear: activeAcademicYear,
              councilTitle: `ក្រុមប្រឹក្សាកុមារ និងយុវជនកម្ពុជា ${curOrgInfo.orgName}`,
              members: seededMembers,
              directives: [defaultDir],
              plans: createDefaultYouthCouncilPlans(),
            };
            setData(initial);
            setSelectedDirectiveId(defaultDir.id);
          }
          hydratedRef.current = true;
        }
      } catch {
        if (withLoading) {
          notifyRef.current('មិនអាចទាញទិន្នន័យក្រុមប្រឹក្សាកុមារ-យុវជនបានទេ', 'error');
        }
      } finally {
        if (withLoading) setLoading(false);
        setLeaderboardRefreshing(false);
      }
    },
    [activeAcademicYear]
  );

  const persistToServer = useCallback(
    async (nextData: YouthCouncilData, showToast = false) => {
      setSaving(true);
      try {
        const res = await apiPost<{ success: boolean; message?: string; data?: YouthCouncilData }>(
          '/api/youth-council/save',
          {
            data: nextData,
            updatedBy: user.nameKh,
          }
        );
        if (res.success) {
          setDirty(false);
          if (showToast) notifyRef.current(res.message || 'បានរក្សាទុកទិន្នន័យជោគជ័យ!', 'success');
          apiGet<YouthCouncilApiResponse>('/api/youth-council')
            .then((fresh) => {
              if (Array.isArray(fresh.leaderboard)) setLeaderboard(fresh.leaderboard);
            })
            .catch(() => {});
        } else if (showToast) {
          notifyRef.current(res.message || 'រក្សាទុកមិនបានសម្រេច!', 'error');
        }
      } catch (err) {
        if (showToast) {
          notifyRef.current(err instanceof Error ? err.message : 'មានបញ្ហាក្នុងការរក្សាទុក!', 'error');
        }
      } finally {
        setSaving(false);
      }
    },
    [user.nameKh]
  );

  const mutateData = useCallback((updater: (prev: YouthCouncilData) => YouthCouncilData) => {
    setData((prev) => {
      const next = updater(prev);
      setDirty(true);
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        persistToServer(next, false);
      }, 900);
      return next;
    });
  }, [persistToServer]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  // Load initial data from backend (only re-run when activeAcademicYear changes, never on background sync ticks)
  useEffect(() => {
    void fetchYouthCouncilData(true);
  }, [fetchYouthCouncilData]);

  // Generate QR codes when Badges tab is active
  useEffect(() => {
    if (subTab !== 'badges' || data.members.length === 0) return;
    let cancelled = false;
    const baseUrl = window.location.origin;
    Promise.all(
      data.members.map(async (m) => {
        const url = `${baseUrl}/?councilMember=${encodeURIComponent(m.memberCode)}`;
        const qr = await QRCode.toDataURL(url, {
          width: 180,
          margin: 1,
          color: { dark: '#0f172a', light: '#ffffff' },
        });
        return [m.id, qr] as const;
      })
    ).then((pairs) => {
      if (cancelled) return;
      const map: Record<string, string> = {};
      pairs.forEach(([id, qr]) => {
        map[id] = qr;
      });
      setBadgeQrMap(map);
    });
    return () => {
      cancelled = true;
    };
  }, [subTab, data.members]);

  // ---------------- COMPUTED METRICS & FILTERS ----------------
  const sortedMembers = useMemo(() => {
    return [...data.members].sort((a, b) => {
      const tierDiff = getRoleTierOrder(resolveMemberRoleTier(a)) - getRoleTierOrder(resolveMemberRoleTier(b));
      if (tierDiff !== 0) return tierDiff;
      const roleDiff = getRoleOrder(a.role) - getRoleOrder(b.role);
      if (roleDiff !== 0) return roleDiff;
      const branchRank = { ADVISORY: 0, YOUTH: 1, CHILDREN: 2 };
      if (branchRank[a.branch] !== branchRank[b.branch]) {
        return branchRank[a.branch] - branchRank[b.branch];
      }
      if (a.sectorId !== b.sectorId) return a.sectorId - b.sectorId;
      return a.fullName.localeCompare(b.fullName, 'km');
    });
  }, [data.members]);

  const rosterFiltered = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    return sortedMembers.filter((m) => {
      if (rosterBranch !== 'ALL' && m.branch !== rosterBranch) return false;
      if (rosterSector !== 'ALL' && String(m.sectorId) !== rosterSector) return false;
      if (!q) return true;
      return (
        m.fullName.toLowerCase().includes(q) ||
        m.memberCode.toLowerCase().includes(q) ||
        m.className.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q) ||
        getSectorName(m.sectorId).toLowerCase().includes(q)
      );
    });
  }, [sortedMembers, rosterBranch, rosterSector, rosterSearch]);

  const memberStats = useMemo(() => {
    const total = data.members.length;
    const female = data.members.filter((m) => ['ស្រី', 'ស', 'F', 'Female'].includes(m.gender)).length;
    const youth = data.members.filter((m) => m.branch === 'YOUTH').length;
    const children = data.members.filter((m) => m.branch === 'CHILDREN').length;
    const advisory = data.members.filter((m) => m.branch === 'ADVISORY').length;
    return { total, female, youth, children, advisory };
  }, [data.members]);

  const orgMembers = useMemo(() => {
    return sortedMembers.filter(
      (m) => orgScope === 'ALL' || m.branch === 'ADVISORY' || m.branch === orgScope
    );
  }, [sortedMembers, orgScope]);

  const activeDirective = useMemo(() => {
    return (
      data.directives.find((d) => d.id === selectedDirectiveId) ||
      data.directives[0] ||
      createDefaultDirective(orgInfo, data.academicYear, principalDefaultName)
    );
  }, [data.directives, selectedDirectiveId, orgInfo, data.academicYear, principalDefaultName]);

  const badgesFiltered = useMemo(() => {
    const q = badgeSearch.trim().toLowerCase();
    return sortedMembers.filter((m) => {
      if (badgeBranch !== 'ALL' && m.branch !== badgeBranch) return false;
      if (!q) return true;
      return (
        m.fullName.toLowerCase().includes(q) ||
        m.memberCode.toLowerCase().includes(q) ||
        m.className.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q)
      );
    });
  }, [sortedMembers, badgeBranch, badgeSearch]);

  const activePeriodDef = useMemo(
    () => PLAN_PERIOD_TABS.find((t) => t.id === planPeriod) || PLAN_PERIOD_TABS[0],
    [planPeriod]
  );

  const plansByPeriod = useMemo(
    () => data.plans.filter((p) => p.periodType === planPeriod),
    [data.plans, planPeriod]
  );

  const plansFiltered = useMemo(() => {
    const q = planSearch.trim().toLowerCase();
    return plansByPeriod.filter((p) => {
      if (planSubFilter !== 'ALL' && p.subPeriod !== planSubFilter) return false;
      if (planSectorFilter !== 'ALL' && String(p.sectorId) !== planSectorFilter) return false;
      if (planStatusFilter !== 'ALL' && p.status !== planStatusFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.responsible.toLowerCase().includes(q) ||
        p.expectedOutput.toLowerCase().includes(q)
      );
    });
  }, [plansByPeriod, planSubFilter, planSectorFilter, planStatusFilter, planSearch]);

  const planPeriodCounts = useMemo(() => {
    const counts: Record<YouthCouncilPlanPeriod, number> = {
      annual: 0,
      semester: 0,
      quarterly: 0,
      weekly: 0,
      daily: 0,
    };
    data.plans.forEach((p) => {
      if (counts[p.periodType] !== undefined) counts[p.periodType]++;
    });
    return counts;
  }, [data.plans]);

  // ---------------- MEMBER CRUD & IMPORTS ----------------
  const openAddMember = (preset?: Partial<Omit<YouthCouncilMember, 'id'>>) => {
    setEditingMemberId(null);
    setPickerSearch('');
    const initBranch = preset?.branch || 'YOUTH';
    const initRole = preset?.role || (preset?.sectorId ? 'ប្រធានផ្នែក' : 'សមាជិក');
    const initTier =
      preset?.roleTier || resolveMemberRoleTier({ branch: initBranch, role: initRole });
    setMemberForm({
      memberCode: generateNextMemberCode(data.members, data.academicYear),
      sourceType: initBranch === 'ADVISORY' ? 'STAFF' : 'STUDENT',
      sourceId: '',
      fullName: '',
      gender: 'ប្រុស',
      className: '',
      branch: initBranch,
      roleTier: initTier,
      role: initRole,
      sectorId: preset?.sectorId ?? (initTier === 'MEMBER' ? 1 : 0),
      includeInDirective: preset?.includeInDirective ?? true,
      linkedDirectiveId: preset?.linkedDirectiveId ?? activeDirective.id,
      phone: '',
      photo: '',
      academicYear: data.academicYear,
      status: 'សកម្ម',
      note: '',
    });
    setMemberModalOpen(true);
  };

  const openEditMember = (m: YouthCouncilMember) => {
    setEditingMemberId(m.id);
    setPickerSearch('');
    setMemberForm({
      memberCode: m.memberCode,
      sourceType: m.sourceType,
      sourceId: m.sourceId || '',
      fullName: m.fullName,
      gender: m.gender,
      className: m.className,
      branch: m.branch,
      roleTier: resolveMemberRoleTier(m),
      role: m.role,
      sectorId: m.sectorId,
      includeInDirective: m.includeInDirective !== false,
      linkedDirectiveId: m.linkedDirectiveId || '',
      phone: m.phone || '',
      photo: m.photo || '',
      academicYear: m.academicYear || data.academicYear,
      status: m.status || 'សកម្ម',
      note: m.note || '',
    });
    setMemberModalOpen(true);
  };

  const handleSaveMember = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = memberForm.fullName.trim();
    if (!cleanName) {
      notify('សូមបញ្ចូលគោត្តនាម-នាមសមាជិក!', 'warning');
      return;
    }
    const cleanCode =
      memberForm.memberCode.trim() || generateNextMemberCode(data.members, data.academicYear);
    const resolvedTier = resolveMemberRoleTier(memberForm);
    const normalizedSector =
      resolvedTier === 'ADVISORY' ||
      resolvedTier === 'PRESIDENT' ||
      resolvedTier === 'VICE_PRESIDENT' ||
      ['លេខាធិការ', 'ហេរញ្ញិក'].includes(memberForm.role)
        ? 0
        : memberForm.sectorId;

    const isSingleLeaderSlot =
      resolvedTier === 'ADVISORY' &&
      matchAdvisoryBoardRole({ role: memberForm.role, className: memberForm.className }) ===
        'នាយក/នាយករង';

    if (editingMemberId) {
      mutateData((prev) => ({
        ...prev,
        members: prev.members
          .filter((m) =>
            !isSingleLeaderSlot ||
            m.id === editingMemberId ||
            matchAdvisoryBoardRole(m) !== 'នាយក/នាយករង'
          )
          .map((m) =>
            m.id === editingMemberId
              ? {
                  ...m,
                  ...memberForm,
                  roleTier: resolvedTier,
                  fullName: cleanName,
                  memberCode: cleanCode,
                  sectorId: normalizedSector,
                }
              : m
          ),
      }));
      notify('បានកែប្រែព័ត៌មានសមាជិកជោគជ័យ!', 'success');
    } else {
      const newRec: YouthCouncilMember = {
        ...memberForm,
        id: `YCM-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        roleTier: resolvedTier,
        fullName: cleanName,
        memberCode: cleanCode,
        sectorId: normalizedSector,
      };
      mutateData((prev) => ({
        ...prev,
        members: isSingleLeaderSlot
          ? [...prev.members.filter((m) => matchAdvisoryBoardRole(m) !== 'នាយក/នាយករង'), newRec]
          : [...prev.members, newRec],
      }));
      notify('បានបន្ថែមសមាជិកថ្មីជោគជ័យ!', 'success');
    }
    setMemberModalOpen(false);
  };

  const handleSelectSingleBoardLeader = (staff: StaffPoolItem) => {
    const isVice = /នាយករង/.test(staff.duty || '');
    const assignedRole = isVice ? 'នាយករង' : 'នាយក';
    mutateData((prev) => {
      const existingLeader = pickSingleAdvisoryLeader(
        prev.members.filter(
          (m) =>
            resolveMemberRoleTier(m) === 'ADVISORY' &&
            matchAdvisoryBoardRole(m) === 'នាយក/នាយករង'
        )
      );
      const nextLeader: YouthCouncilMember = {
        id: existingLeader?.id || `YCM-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        memberCode:
          existingLeader?.memberCode || generateNextMemberCode(prev.members, data.academicYear),
        sourceType: 'STAFF',
        sourceId: staff.id,
        fullName: staff.nameKh,
        gender: staff.gender || 'ប្រុស',
        className: staff.duty || assignedRole,
        branch: 'ADVISORY',
        roleTier: 'ADVISORY',
        role: assignedRole,
        sectorId: 0,
        includeInDirective: existingLeader?.includeInDirective ?? true,
        linkedDirectiveId: existingLeader?.linkedDirectiveId || activeDirective.id,
        phone: staff.phone || '',
        photo: staff.photo || '',
        academicYear: data.academicYear,
        status: 'សកម្ម',
      };
      return {
        ...prev,
        members: [
          nextLeader,
          ...prev.members.filter(
            (m) =>
              !(
                resolveMemberRoleTier(m) === 'ADVISORY' &&
                matchAdvisoryBoardRole(m) === 'នាយក/នាយករង'
              )
          ),
        ],
      };
    });
    setLeaderPickerOpen(false);
    notify(`បានកំណត់ ${assignedRole} «${staff.nameKh}» ក្នុងក្រុមប្រឹក្សាភិបាល!`, 'success');
  };

  const handleClearBoardLeader = () => {
    mutateData((prev) => ({
      ...prev,
      members: prev.members.filter(
        (m) =>
          !(
            resolveMemberRoleTier(m) === 'ADVISORY' &&
            matchAdvisoryBoardRole(m) === 'នាយក/នាយករង'
          )
      ),
    }));
    setLeaderPickerOpen(false);
    notify('បានដក នាយក/នាយករង ចេញពីក្រុមប្រឹក្សាភិបាល!', 'info');
  };

  const handleInlineTierChange = (member: YouthCouncilMember, nextTier: YouthCouncilRoleTier) => {
    const nextRole = defaultRoleForTier(nextTier);
    const nextBranch: YouthCouncilBranch =
      nextTier === 'ADVISORY'
        ? 'ADVISORY'
        : member.branch === 'ADVISORY'
          ? orgScope === 'CHILDREN'
            ? 'CHILDREN'
            : 'YOUTH'
          : member.branch;
    const nextSector =
      nextTier === 'ADVISORY' || nextTier === 'PRESIDENT' || nextTier === 'VICE_PRESIDENT'
        ? 0
        : member.sectorId;
    mutateData((prev) => ({
      ...prev,
      members: prev.members.map((m) =>
        m.id === member.id
          ? {
              ...m,
              roleTier: nextTier,
              role: nextRole,
              branch: nextBranch,
              sectorId: nextSector,
            }
          : m
      ),
    }));
    notify(`បានកំណត់ «${member.fullName}» ជាថ្នាក់ ${getRoleTierLabel(nextTier)} (${nextRole})!`, 'success');
  };

  const handleToggleMemberDirectiveLink = (member: YouthCouncilMember) => {
    const currentlyLinked = isMemberLinkedToDirective(member, activeDirective);
    mutateData((prev) => ({
      ...prev,
      members: prev.members.map((m) =>
        m.id === member.id
          ? currentlyLinked
            ? { ...m, includeInDirective: false }
            : { ...m, includeInDirective: true, linkedDirectiveId: activeDirective.id }
          : m
      ),
    }));
    notify(
      currentlyLinked
        ? `បានដក «${member.fullName}» ចេញពីលិខិតបង្គាប់ការ PDF!`
        : `បានភ្ជាប់ «${member.fullName}» ទៅលិខិតបង្គាប់ការលេខ ${activeDirective.docNumber}!`,
      'info'
    );
  };

  const handleLinkAllOrgMembersToDirective = () => {
    const ids = new Set(orgMembers.map((m) => m.id));
    mutateData((prev) => ({
      ...prev,
      members: prev.members.map((m) =>
        ids.has(m.id)
          ? { ...m, includeInDirective: true, linkedDirectiveId: activeDirective.id }
          : m
      ),
    }));
    notify(
      `បានភ្ជាប់សមាជិកទាំង ${toKhmerNum(ids.size)} នាក់ ទៅលិខិតបង្គាប់ការ PDF ដោយស្វ័យប្រវត្តិ!`,
      'success'
    );
  };

  const handleDownloadDirectivePdf = async (highlightMember?: YouthCouncilMember) => {
    setExportingPdf(true);
    try {
      await exportYouthCouncilDirectivePdf(activeDirective, data.members, orgInfo, {
        highlightMemberId: highlightMember?.id,
        filename: highlightMember
          ? `លិខិតបង្គាប់ការ_${highlightMember.fullName.replace(/\s+/g, '_')}.pdf`
          : undefined,
      });
      notify(
        highlightMember
          ? `បានទាញយក PDF លិខិតបង្គាប់ការភ្ជាប់ឈ្មោះ «${highlightMember.fullName}» ជោគជ័យ!`
          : 'បានបង្កើត និងទាញយកឯកសារ PDF លិខិតបង្គាប់ការដោយស្វ័យប្រវត្តិជោគជ័យ!',
        'success'
      );
    } catch {
      notify('មិនអាចបង្កើតឯកសារ PDF លិខិតបង្គាប់ការបានទេ!', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleDownloadOrgChartPdf = async () => {
    setExportingPdf(true);
    try {
      await exportYouthCouncilOrgChartPdf(orgMembers, orgInfo, data.academicYear, orgScope);
      notify('បានបង្កើត និងទាញយក PDF រចនាសម្ព័ន្ធក្រុមប្រឹក្សាជោគជ័យ!', 'success');
    } catch {
      notify('មិនអាចបង្កើតឯកសារ PDF រចនាសម្ព័ន្ធបានទេ!', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const quickAssignMatches = useMemo(() => {
    const q = quickAssignSearch.trim().toLowerCase();
    if (!q) return [];
    const results: Array<
      | { kind: 'EXISTING'; member: YouthCouncilMember }
      | { kind: 'STUDENT'; item: StudentPoolItem }
      | { kind: 'STAFF'; item: StaffPoolItem }
    > = [];
    data.members
      .filter((m) => m.fullName.toLowerCase().includes(q) || m.className.toLowerCase().includes(q))
      .slice(0, 4)
      .forEach((member) => results.push({ kind: 'EXISTING', member }));
    if (quickAssignTier === 'ADVISORY') {
      staffPool
        .filter((e) => e.nameKh.toLowerCase().includes(q) || (e.duty || '').toLowerCase().includes(q))
        .slice(0, 5)
        .forEach((item) => results.push({ kind: 'STAFF', item }));
    } else {
      studentPool
        .filter(
          (s) =>
            s.studentName.toLowerCase().includes(q) ||
            s.className.toLowerCase().includes(q)
        )
        .slice(0, 5)
        .forEach((item) => results.push({ kind: 'STUDENT', item }));
    }
    return results;
  }, [quickAssignSearch, quickAssignTier, data.members, staffPool, studentPool]);

  const handleQuickAssignCandidate = (
    cand:
      | { kind: 'EXISTING'; member: YouthCouncilMember }
      | { kind: 'STUDENT'; item: StudentPoolItem }
      | { kind: 'STAFF'; item: StaffPoolItem }
  ) => {
    const nextRole = defaultRoleForTier(quickAssignTier);
    const nextSector =
      quickAssignTier === 'MEMBER' ? quickAssignSector : 0;

    const isSingleLeaderQuick =
      quickAssignTier === 'ADVISORY' &&
      matchAdvisoryBoardRole({
        role: nextRole,
        className: cand.kind === 'EXISTING' ? cand.member.className : cand.kind === 'STAFF' ? cand.item.duty : '',
      }) === 'នាយក/នាយករង';

    if (cand.kind === 'EXISTING') {
      mutateData((prev) => ({
        ...prev,
        members: prev.members
          .filter(
            (m) =>
              !isSingleLeaderQuick ||
              m.id === cand.member.id ||
              matchAdvisoryBoardRole(m) !== 'នាយក/នាយករង'
          )
          .map((m) =>
            m.id === cand.member.id
              ? {
                  ...m,
                  roleTier: quickAssignTier,
                  role: nextRole,
                  branch:
                    quickAssignTier === 'ADVISORY'
                      ? 'ADVISORY'
                      : m.branch === 'ADVISORY'
                        ? orgScope === 'CHILDREN'
                          ? 'CHILDREN'
                          : 'YOUTH'
                        : m.branch,
                  sectorId: nextSector,
                  includeInDirective: quickAssignBindPdf,
                  linkedDirectiveId: quickAssignBindPdf ? activeDirective.id : m.linkedDirectiveId,
                }
              : m
          ),
      }));
      notify(
        `បានកំណត់ «${cand.member.fullName}» ជា ${getRoleTierLabel(quickAssignTier)} និងភ្ជាប់ PDF ជោគជ័យ!`,
        'success'
      );
      setQuickAssignSearch('');
      return;
    }

    const isStaff = cand.kind === 'STAFF';
    const name = isStaff ? cand.item.nameKh : cand.item.studentName;
    const classOrDuty = isStaff ? cand.item.duty || 'គ្រូទីប្រឹក្សា' : cand.item.className;
    const effectiveRole =
      isStaff && isSingleLeaderQuick
        ? /នាយករង/.test(classOrDuty)
          ? 'នាយករង'
          : 'នាយក'
        : nextRole;
    const branch: YouthCouncilBranch =
      quickAssignTier === 'ADVISORY' || isStaff
        ? 'ADVISORY'
        : inferBranchFromClass(classOrDuty);

    const newRec: YouthCouncilMember = {
      id: `YCM-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      memberCode: generateNextMemberCode(data.members, data.academicYear),
      sourceType: isStaff ? 'STAFF' : 'STUDENT',
      sourceId: cand.item.id,
      fullName: name,
      gender: cand.item.gender || 'ប្រុស',
      className: classOrDuty,
      branch,
      roleTier: quickAssignTier,
      role: effectiveRole,
      sectorId: nextSector,
      includeInDirective: quickAssignBindPdf,
      linkedDirectiveId: quickAssignBindPdf ? activeDirective.id : '',
      phone: cand.item.phone || '',
      photo: cand.item.photo || '',
      academicYear: data.academicYear,
      status: 'សកម្ម',
    };
    mutateData((prev) => ({
      ...prev,
      members: isSingleLeaderQuick
        ? [...prev.members.filter((m) => matchAdvisoryBoardRole(m) !== 'នាយក/នាយករង'), newRec]
        : [...prev.members, newRec],
    }));
    notify(
      `បានបញ្ចូល «${name}» ជា ${getRoleTierLabel(quickAssignTier)} ${quickAssignBindPdf ? 'និងភ្ជាប់ទៅលិខិតបង្គាប់ការ PDF ' : ''}ជោគជ័យ!`,
      'success'
    );
    setQuickAssignSearch('');
  };

  const handleDeleteMember = async (m: YouthCouncilMember) => {
    const ok = await confirmAction(
      `តើអ្នកពិតជាចង់លុបឈ្មោះ «${m.fullName}» (${m.role}) ចេញពីបញ្ជីមែនទេ?`,
      'លុបសមាជិកក្រុមប្រឹក្សា',
      true
    );
    if (!ok) return;
    mutateData((prev) => ({
      ...prev,
      members: prev.members.filter((x) => x.id !== m.id),
    }));
    setSelectedBadgeIds((prev) => prev.filter((id) => id !== m.id));
    notify('បានលុបសមាជិកចេញពីបញ្ជី!', 'info');
  };

  const handleImportFromHomeroomCouncil = async () => {
    if (!homeroomCouncilRaw) {
      notify('មិនទាន់មានទិន្នន័យក្រុមប្រឹក្សាសិស្សតាមថ្នាក់ (១៥+៥) ដើម្បីនាំចូលទេ!', 'warning');
      return;
    }
    const ok = await confirmReplaceOnImport(confirmAction, 'សមាជិកសិស្សក្រុមប្រឹក្សាកុមារ-យុវជន');
    if (!ok) return;

    const advisoryOnly = data.members.filter((m) => m.branch === 'ADVISORY' || m.sourceType === 'STAFF');
    const seenNames = new Set(advisoryOnly.map((m) => m.fullName.trim()));
    const toAdd: YouthCouncilMember[] = [];

    const rawClasses = (homeroomCouncilRaw as { classes?: unknown }).classes;
    if (Array.isArray(rawClasses)) {
      rawClasses.forEach((cls: any) => {
        const clsName = String(cls?.name || '').trim();
        const addStudent = (rawName: unknown, roleLabel: string, sector = 1) => {
          const name = String(rawName || '').trim();
          if (!name || seenNames.has(name)) return;
          seenNames.add(name);
          const matchedStu = studentPool.find((s) => s.studentName === name);
          toAdd.push({
            id: `YCM-IMP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            memberCode: generateNextMemberCode([...advisoryOnly, ...toAdd], data.academicYear),
            sourceType: matchedStu ? 'STUDENT' : 'MANUAL',
            sourceId: matchedStu?.id || '',
            fullName: name,
            gender: matchedStu?.gender || 'ប្រុស',
            className: matchedStu?.className || clsName,
            branch: inferBranchFromClass(matchedStu?.className || clsName),
            role: roleLabel,
            sectorId: sector,
            phone: matchedStu?.phone || '',
            photo: matchedStu?.photo || '',
            academicYear: data.academicYear,
            status: 'សកម្ម',
          });
        };
        addStudent(cls?.president, 'ប្រធាន', 0);
        addStudent(cls?.vp1, 'អនុប្រធានទី១', 0);
        addStudent(cls?.vp2, 'អនុប្រធានទី២', 0);
        if (Array.isArray(cls?.branches)) {
          cls.branches.forEach((br: any, bIdx: number) => {
            const sec = (bIdx % 8) + 1;
            addStudent(br?.leader, 'ប្រធានផ្នែក', sec);
            addStudent(br?.deputy, 'អនុប្រធានផ្នែក', sec);
            if (Array.isArray(br?.members)) {
              br.members.forEach((mem: unknown) => addStudent(mem, 'សមាជិក', sec));
            }
          });
        }
      });
    } else if (rawClasses && typeof rawClasses === 'object') {
      Object.entries(rawClasses as Record<string, unknown>).forEach(([className, cData]) => {
        if (!cData || typeof cData !== 'object') return;
        const leaders = (cData as { leaders?: Array<{ name?: string; role?: string; gender?: string; sector?: number }> }).leaders;
        if (!Array.isArray(leaders)) return;
        leaders.forEach((l) => {
          const name = String(l.name || '').trim();
          if (!name || seenNames.has(name)) return;
          seenNames.add(name);
          const matchedStu = studentPool.find((s) => s.studentName === name);
          const member: YouthCouncilMember = {
            id: `YCM-IMP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            memberCode: generateNextMemberCode([...advisoryOnly, ...toAdd], data.academicYear),
            sourceType: matchedStu ? 'STUDENT' : 'MANUAL',
            sourceId: matchedStu?.id || '',
            fullName: name,
            gender: l.gender || matchedStu?.gender || 'ប្រុស',
            className: matchedStu?.className || className,
            branch: inferBranchFromClass(matchedStu?.className || className),
            role: l.role || 'សមាជិក',
            sectorId: Number(l.sector || 1),
            phone: matchedStu?.phone || '',
            photo: matchedStu?.photo || '',
            academicYear: data.academicYear,
            status: 'សកម្ម',
          };
          toAdd.push(member);
        });
      });
    }

    if (toAdd.length === 0) {
      notify('មិនមានទិន្នន័យសមាជិកសិស្សក្នុងក្រុមប្រឹក្សាថ្នាក់ (១៥+៥) ដើម្បីនាំចូលទេ!', 'info');
      return;
    }
    mutateData((prev) => ({
      ...prev,
      members: [...prev.members.filter((m) => m.branch === 'ADVISORY' || m.sourceType === 'STAFF'), ...toAdd],
    }));
    notify(`បានលុបទិន្នន័យសមាជិកសិស្សចាស់ និងនាំចូលថ្មីចំនួន ${toKhmerNum(toAdd.length)} នាក់ជោគជ័យ!`, 'success');
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1.5 * 1024 * 1024) {
      notify('រូបភាពធំពេក! សូមជ្រើសរើសរូបភាពទំហំតូចជាង 1.5MB។', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setMemberForm((prev) => ({ ...prev, photo: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleExportRosterExcel = async () => {
    const rows = rosterFiltered.map((m, i) => ({
      'ល.រ': i + 1,
      'លេខកូដសមាជិក': m.memberCode,
      'គោត្តនាម-នាម': m.fullName,
      'ភេទ': m.gender,
      'ថ្នាក់/មុខងារ': m.className,
      'សាខា': getBranchLabel(m.branch),
      'តួនាទី': m.role,
      'ផ្នែកជំនាញ': getSectorName(m.sectorId),
      'លេខទូរស័ព្ទ': m.phone || '',
      'ស្ថានភាព': m.status || 'សកម្ម',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'YouthCouncilRoster');
    XLSX.writeFile(wb, `ក្រុមប្រឹក្សាកុមារ-យុវជន_${data.academicYear}.xlsx`);
    await confirmClearModuleAfterExport({
      moduleKey: 'youth_council',
      moduleLabel: 'ក្រុមប្រឹក្សាកុមារ-យុវជន',
      user,
      confirmAction,
      notify,
      onCleared: () => {
        setData((prev) => ({
          ...prev,
          members: [],
          plans: [],
        }));
        void fetchYouthCouncilData(false);
      },
    });
  };

  // ---------------- DIRECTIVE HANDLERS ----------------
  const updateActiveDirective = (patch: Partial<YouthCouncilDirective>) => {
    mutateData((prev) => {
      const exists = prev.directives.some((d) => d.id === activeDirective.id);
      const nextList = exists
        ? prev.directives.map((d) =>
            d.id === activeDirective.id
              ? { ...d, ...patch, updatedAt: new Date().toISOString().slice(0, 10) }
              : d
          )
        : [{ ...activeDirective, ...patch }, ...prev.directives];
      return { ...prev, directives: nextList };
    });
  };

  const handleNewDirective = () => {
    const fresh = createDefaultDirective(orgInfo, data.academicYear, principalDefaultName);
    mutateData((prev) => ({ ...prev, directives: [fresh, ...prev.directives] }));
    setSelectedDirectiveId(fresh.id);
    notify('បានបង្កើតលិខិតបង្គាប់ការថ្មី!', 'success');
  };

  const handleDeleteDirective = async () => {
    if (data.directives.length <= 1) {
      notify('ត្រូវរក្សាទុកលិខិតបង្គាប់ការយ៉ាងតិច ១ ច្បាប់!', 'warning');
      return;
    }
    const ok = await confirmAction(
      `តើអ្នកចង់លុបលិខិតបង្គាប់ការលេខ «${activeDirective.docNumber}» មែនទេ?`,
      'លុបលិខិតបង្គាប់ការ',
      true
    );
    if (!ok) return;
    const remaining = data.directives.filter((d) => d.id !== activeDirective.id);
    mutateData((prev) => ({ ...prev, directives: remaining }));
    setSelectedDirectiveId(remaining[0]?.id || '');
    notify('បានលុបលិខិតបង្គាប់ការ!', 'info');
  };

  // ---------------- BADGE PRINT HANDLERS ----------------
  const toggleBadgeSelect = (id: string) => {
    setSelectedBadgeIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handlePrintBadges = async (targets: YouthCouncilMember[]) => {
    if (targets.length === 0) {
      notify('សូមជ្រើសរើសសមាជិកយ៉ាងតិច ១ នាក់ ដើម្បីបោះពុម្ពផ្លាកឈ្មោះ!', 'warning');
      return;
    }
    setPrintingBadges(true);
    try {
      await printYouthCouncilBadgesA4(targets, orgInfo, data.academicYear, window.location.origin);
    } catch {
      notify('មិនអាចបង្កើតឯកសារបោះពុម្ពផ្លាកឈ្មោះបានទេ!', 'error');
    } finally {
      setPrintingBadges(false);
    }
  };

  // ---------------- PLAN CRUD HANDLERS ----------------
  const openAddPlan = () => {
    setEditingPlanId(null);
    setPlanForm({
      periodType: planPeriod,
      subPeriod: activePeriodDef.subPeriodOptions[0] || '',
      dateRange: '',
      title: '',
      sectorId: 1,
      branch: 'ALL',
      responsible: '',
      expectedOutput: '',
      resources: '',
      status: 'មិនទាន់អនុវត្ត',
      note: '',
    });
    setPlanModalOpen(true);
  };

  const openEditPlan = (p: YouthCouncilPlanItem) => {
    setEditingPlanId(p.id);
    setPlanForm({
      periodType: p.periodType,
      subPeriod: p.subPeriod,
      dateRange: p.dateRange || '',
      title: p.title,
      sectorId: p.sectorId,
      branch: p.branch,
      responsible: p.responsible,
      expectedOutput: p.expectedOutput,
      resources: p.resources,
      status: p.status,
      note: p.note || '',
    });
    setPlanModalOpen(true);
  };

  const handleSavePlan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!planForm.title.trim()) {
      notify('សូមបញ្ចូលឈ្មោះសកម្មភាពគោល!', 'warning');
      return;
    }
    if (editingPlanId) {
      mutateData((prev) => ({
        ...prev,
        plans: prev.plans.map((p) => (p.id === editingPlanId ? { ...p, ...planForm } : p)),
      }));
      notify('បានកែប្រែផែនការសកម្មភាពជោគជ័យ!', 'success');
    } else {
      const nextItem: YouthCouncilPlanItem = {
        ...planForm,
        id: `YCP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      };
      mutateData((prev) => ({ ...prev, plans: [...prev.plans, nextItem] }));
      notify('បានបន្ថែមផែនការសកម្មភាពថ្មីជោគជ័យ!', 'success');
    }
    setPlanModalOpen(false);
  };

  const handleCyclePlanStatus = (plan: YouthCouncilPlanItem) => {
    const idx = PLAN_STATUS_LIST.indexOf(plan.status);
    const nextStatus = PLAN_STATUS_LIST[(idx + 1) % PLAN_STATUS_LIST.length];
    mutateData((prev) => ({
      ...prev,
      plans: prev.plans.map((p) => (p.id === plan.id ? { ...p, status: nextStatus } : p)),
    }));
  };

  const handleDeletePlan = async (plan: YouthCouncilPlanItem) => {
    const ok = await confirmAction(
      `តើអ្នកចង់លុបសកម្មភាព «${plan.title}» មែនទេ?`,
      'លុបផែនការសកម្មភាព',
      true
    );
    if (!ok) return;
    mutateData((prev) => ({
      ...prev,
      plans: prev.plans.filter((p) => p.id !== plan.id),
    }));
    notify('បានលុបសកម្មភាព!', 'info');
  };

  const handleExportPlanExcel = async () => {
    const rows = plansFiltered.map((p, idx) => ({
      'ល.រ': idx + 1,
      'ប្រភេទផែនការ': activePeriodDef.label,
      'ដំណាក់កាល': p.subPeriod,
      'កាលបរិច្ឆេទ/ម៉ោង': p.dateRange || '',
      'សកម្មភាពគោល': p.title,
      'ផ្នែកជំនាញ': p.sectorId ? getSectorName(p.sectorId) : 'រួមទាំង ៨ ផ្នែក',
      'សាខា': getBranchShortLabel(p.branch),
      'អ្នកទទួលខុសត្រូវ': p.responsible,
      'លទ្ធផលរំពឹងទុក': p.expectedOutput,
      'ធនធាន/ថវិកា': p.resources,
      'ស្ថានភាព': p.status,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'ActionPlan');
    XLSX.writeFile(wb, `${activePeriodDef.label}_${data.academicYear}.xlsx`);
    await confirmClearModuleAfterExport({
      moduleKey: 'youth_council',
      moduleLabel: 'ផែនការក្រុមប្រឹក្សាកុមារ-យុវជន',
      user,
      confirmAction,
      notify,
      onCleared: () => {
        setData((prev) => ({ ...prev, members: [], plans: [] }));
        void fetchYouthCouncilData(false);
      },
    });
  };

  // Leaderboard derived filters & export
  const leaderboardClasses = useMemo(() => {
    const set = new Set<string>();
    leaderboard.forEach((item) => {
      if (item.className) set.add(item.className);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'km'));
  }, [leaderboard]);

  const leaderboardFiltered = useMemo(() => {
    const q = lbSearch.trim().toLowerCase();
    return leaderboard.filter((item) => {
      if (lbBranch !== 'ALL' && item.branch !== lbBranch) return false;
      if (lbClassFilter !== 'ALL' && item.className !== lbClassFilter) return false;
      if (!q) return true;
      return (
        item.studentName.toLowerCase().includes(q) ||
        item.className.toLowerCase().includes(q) ||
        item.councilRole.toLowerCase().includes(q)
      );
    });
  }, [leaderboard, lbBranch, lbClassFilter, lbSearch]);

  const leaderboardSummary = useMemo(() => {
    const totalStudents = leaderboardFiltered.length;
    const totalPoints = leaderboardFiltered.reduce((sum, x) => sum + x.totalPoints, 0);
    const totalActivities = leaderboardFiltered.reduce((sum, x) => sum + x.activitiesCount, 0);
    const topStudent = leaderboardFiltered[0] || null;
    const maxScore = Math.max(1, topStudent?.totalPoints || 1);
    return { totalStudents, totalPoints, totalActivities, topStudent, maxScore };
  }, [leaderboardFiltered]);

  const handleExportLeaderboardExcel = () => {
    const rows = leaderboardFiltered.map((item, idx) => ({
      'ចំណាត់ថ្នាក់': idx + 1,
      'គោត្តនាម-នាម': item.studentName,
      'ភេទ': item.gender || '-',
      'ថ្នាក់': item.className || '-',
      'សាខា': item.branch === 'CHILDREN' ? 'ក្រុមប្រឹក្សាកុមារ (៧–៩)' : 'ក្រុមប្រឹក្សាយុវជន (១០–១២)',
      'តួនាទី': item.councilRole || '-',
      'ពិន្ទុក្រុមប្រឹក្សា-ផែនការ': item.councilPoints,
      'ពិន្ទុថ្នាក់ ១៥+៥': item.classCouncilPoints,
      'ពិន្ទុអំពើល្អ': item.meritPoints,
      'ពិន្ទុបណ្ណាល័យ': item.libraryPoints,
      'សកម្មភាពសរុប': item.activitiesCount,
      'ពិន្ទុសរុប': item.totalPoints,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Leaderboard');
    XLSX.writeFile(wb, `តារាងពិន្ទុ_ក្រុមប្រឹក្សាកុមារ-យុវជន_${data.academicYear}.xlsx`);
    notify('បានទាញយកតារាងពិន្ទុជា Excel រួចរាល់!', 'success');
  };

  const leadershipStaffCandidates = useMemo(() => {
    const principals = staffPool.filter((e) => /នាយក/.test(e.duty || ''));
    return principals.length > 0 ? principals : staffPool;
  }, [staffPool]);

  // Picker suggestions for Member Modal
  const pickerCandidates = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (memberForm.sourceType === 'STAFF') {
      if (!q) {
        if (matchAdvisoryBoardRole(memberForm) === 'នាយក/នាយករង') {
          return leadershipStaffCandidates.slice(0, 8);
        }
        return [];
      }
      return staffPool
        .filter((e) => e.nameKh.toLowerCase().includes(q) || (e.duty || '').toLowerCase().includes(q))
        .slice(0, 8);
    }
    if (!q) return [];
    return studentPool
      .filter(
        (s) =>
          s.studentName.toLowerCase().includes(q) ||
          s.className.toLowerCase().includes(q) ||
          s.studentId.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [pickerSearch, memberForm, leadershipStaffCandidates, staffPool, studentPool]);

  const directiveScopedMembers = useMemo(() => {
    return getDirectiveLinkedMembers(activeDirective, data.members);
  }, [activeDirective, data.members]);

  const planDoneCount = plansFiltered.filter((p) => p.status === 'សម្រេចបាន').length;
  const planInProgressCount = plansFiltered.filter((p) => p.status === 'កំពុងអនុវត្ត').length;

  const ycLauncherItems: LauncherItem[] = SUB_TABS.map((t) => ({
    id: t.id,
    label: t.label,
    desc: t.desc,
    icon: t.icon,
    colorKey: t.colorKey,
    badge:
      t.id === 'roster'
        ? `${toKhmerNum(memberStats.total)} នាក់`
        : t.id === 'directive'
          ? `${toKhmerNum(data.directives.length)}`
          : t.id === 'plans'
            ? `${toKhmerNum(data.plans.length)}`
            : undefined,
  }));
  const activeYcLabel = SUB_TABS.find((t) => t.id === subTab)?.label || 'ក្រុមប្រឹក្សាកុមារ-យុវជន';

  const ycSaveButton = (
    <button
      type="button"
      onClick={() => persistToServer(data, true)}
      disabled={saving}
      className="nav-btn-animated inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
    >
      <Save className="w-4 h-4 nav-icon-animated" />
      {saving ? 'កំពុងរក្សាទុក...' : dirty ? 'រក្សាទុកការកែប្រែ' : 'បានរក្សាទុក'}
    </button>
  );

  return (
    <div className="space-y-4">
      {showLauncher ? (
        <ModuleLauncherGrid
          title="ក្រុមប្រឹក្សាកុមារ និងយុវជនកម្ពុជា"
          subtitle={`${orgInfo.orgName} · ឆ្នាំសិក្សា ${toKhmerAcademicYear(data.academicYear)} · សមាជិក ${toKhmerNum(memberStats.total)} នាក់ (ស្រី ${toKhmerNum(memberStats.female)})`}
          headerIcon={<Users className="w-6 h-6" />}
          headerColorKey="blue"
          items={ycLauncherItems}
          topRightExtra={ycSaveButton}
          onSelect={(id) => {
            setSubTab(id as SubTabId);
            setShowLauncher(false);
          }}
        />
      ) : (
        <>
          <ModuleBackBar
            onBack={() => setShowLauncher(true)}
            moduleTitle="ក្រុមប្រឹក្សាកុមារ-យុវជន"
            activeLabel={activeYcLabel}
            rightExtra={ycSaveButton}
          />

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-sm">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">សមាជិកសរុប</div>
                <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                  {toKhmerNum(memberStats.total)}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    (ស្រី {toKhmerNum(memberStats.female)})
                  </span>
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">ក្រុមប្រឹក្សាយុវជន (១០–១២)</div>
                <div className="text-lg font-bold text-blue-800 dark:text-blue-400 tabular-nums">
                  {toKhmerNum(memberStats.youth)} នាក់
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">ក្រុមប្រឹក្សាកុមារ (៧–៩)</div>
                <div className="text-lg font-bold text-teal-700 dark:text-teal-400 tabular-nums">
                  {toKhmerNum(memberStats.children)} នាក់
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">គណៈគ្រប់គ្រង / គ្រូទីប្រឹក្សា</div>
                <div className="text-lg font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                  {toKhmerNum(memberStats.advisory)} នាក់
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">ផែនការសកម្មភាពសរុប</div>
                <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                  {toKhmerNum(data.plans.length)} សកម្មភាព
                </div>
              </div>
            </div>
          </div>

      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500">
          កំពុងទាញទិន្នន័យក្រុមប្រឹក្សាកុមារ និងយុវជន...
        </div>
      ) : (
        <>
          {/* ==================== TAB 1: ROSTER (បញ្ជីឈ្មោះ) ==================== */}
          {subTab === 'roster' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              {/* Filter & Action Toolbar */}
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 flex-1">
                  <div className="relative flex-1 min-w-[190px] max-w-xs">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={rosterSearch}
                      onChange={(e) => setRosterSearch(e.target.value)}
                      placeholder="ស្វែងរកឈ្មោះ, ថ្នាក់, លេខកូដ..."
                      className="w-full pl-9 pr-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                    />
                  </div>
                  <select
                    value={rosterBranch}
                    onChange={(e) => setRosterBranch(e.target.value as 'ALL' | YouthCouncilBranch)}
                    className="px-2.5 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  >
                    <option value="ALL">សាខាទាំងអស់</option>
                    {COUNCIL_BRANCHES.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.shortLabel} ({b.gradeRange})
                      </option>
                    ))}
                  </select>
                  <select
                    value={rosterSector}
                    onChange={(e) => setRosterSector(e.target.value)}
                    className="px-2.5 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  >
                    <option value="ALL">ផ្នែកទាំងអស់</option>
                    <option value="0">គណៈកម្មាធិការប្រតិបត្តិ / ទីប្រឹក្សា</option>
                    {MOEYS_COUNCIL_SECTORS.map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        {s.code}៖ {s.shortName}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleImportFromHomeroomCouncil}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <Upload className="w-4 h-4" />
                    នាំចូលពីថ្នាក់ (១៥+៥)
                  </button>
                  <button
                    type="button"
                    onClick={handleExportRosterExcel}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <Download className="w-4 h-4" />
                    Excel
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      printYouthCouncilRoster(
                        rosterFiltered,
                        orgInfo,
                        data.academicYear,
                        `បញ្ជីឈ្មោះ${rosterBranch === 'ALL' ? 'ក្រុមប្រឹក្សាកុមារ និងយុវជនកម្ពុជា' : getBranchLabel(rosterBranch)}`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <Printer className="w-4 h-4" />
                    បោះពុម្ព A4
                  </button>
                  <button
                    type="button"
                    onClick={() => openAddMember()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap shrink-0"
                  >
                    <UserPlus className="w-4 h-4" />
                    បន្ថែមសមាជិក
                  </button>
                </div>
              </div>

              {/* Roster Data Table */}
              {rosterFiltered.length === 0 ? (
                <div className="p-10 text-center">
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    មិនទាន់មានសមាជិកត្រូវតាមការស្វែងរកទេ
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    ចុច «បន្ថែមសមាជិក» ដើម្បីជ្រើសរើសសិស្ស ឬគ្រូទីប្រឹក្សាពីទិន្នន័យសាលា ឬនាំចូលពីក្រុមប្រឹក្សាថ្នាក់។
                  </p>
                  <button
                    type="button"
                    onClick={() => openAddMember()}
                    className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium"
                  >
                    <Plus className="w-4 h-4" />
                    បន្ថែមសមាជិកដំបូង
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                        <th className="py-2.5 px-3 text-center w-11">ល.រ</th>
                        <th className="py-2.5 px-3">លេខកូដ</th>
                        <th className="py-2.5 px-3">គោត្តនាម-នាម</th>
                        <th className="py-2.5 px-3 text-center">ភេទ</th>
                        <th className="py-2.5 px-3">ថ្នាក់ / មុខងារ</th>
                        <th className="py-2.5 px-3">សាខា</th>
                        <th className="py-2.5 px-3">តួនាទី</th>
                        <th className="py-2.5 px-3">ផ្នែកជំនាញ</th>
                        <th className="py-2.5 px-3 text-right">សកម្មភាព</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {rosterFiltered.map((m, idx) => (
                        <tr
                          key={m.id}
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-2.5 px-3 text-center text-slate-500 tabular-nums">
                            {toKhmerNum(idx + 1)}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {m.memberCode}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2.5">
                              {m.photo ? (
                                <img
                                  src={m.photo}
                                  alt={m.fullName}
                                  className="w-8 h-8 rounded-md object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                                />
                              ) : (
                                <div className="w-8 h-8 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-xs font-bold text-slate-600 dark:text-slate-300 shrink-0">
                                  {m.fullName.slice(0, 2)}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 dark:text-white truncate">
                                  {m.fullName}
                                </div>
                                {m.phone && (
                                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                                    {m.phone}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-center text-slate-700 dark:text-slate-300">
                            {m.gender || '-'}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {m.className || '-'}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`text-xs font-semibold ${
                                m.branch === 'YOUTH'
                                  ? 'text-blue-700 dark:text-blue-400'
                                  : m.branch === 'CHILDREN'
                                    ? 'text-teal-700 dark:text-teal-400'
                                    : 'text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {getBranchShortLabel(m.branch)}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                            {m.role}
                          </td>
                          <td className="py-2.5 px-3 text-xs text-slate-600 dark:text-slate-300 max-w-[220px]">
                            {getSectorName(m.sectorId)}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onPreviewCouncilMember(m.memberCode)}
                                title="មើលទំព័រផ្ទៀងផ្ទាត់ QR"
                                className="p-1.5 rounded-md text-slate-500 hover:text-blue-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <QrCode className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditMember(m)}
                                title="កែប្រែ"
                                className="p-1.5 rounded-md text-slate-500 hover:text-blue-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteMember(m)}
                                title="លុប"
                                className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* ==================== TAB 2: ORG CHART (រចនាសម្ព័ន្ធក្រុមប្រឹក្សាកុមារ-យុវជន) ==================== */}
          {subTab === 'orgchart' && (() => {
            const advisoryTierMembers = orgMembers.filter(
              (m) => resolveMemberRoleTier(m) === 'ADVISORY'
            );
            const presidentTierMembers = orgMembers.filter(
              (m) => resolveMemberRoleTier(m) === 'PRESIDENT'
            );
            const vicePresidentTierMembers = orgMembers.filter(
              (m) => resolveMemberRoleTier(m) === 'VICE_PRESIDENT'
            );
            const { vp1, vp2 } = splitVicePresidents(vicePresidentTierMembers);
            const memberTierExecutive = orgMembers.filter(
              (m) => resolveMemberRoleTier(m) === 'MEMBER' && m.sectorId === 0
            );
            const extraExecMembers = orgMembers.filter(
              (m) =>
                resolveMemberRoleTier(m) === 'MEMBER' &&
                (m.sectorId === 0 || m.sectorId === 4 || m.sectorId === 8)
            );
            const linkedOrgCount = orgMembers.filter((m) =>
              isMemberLinkedToDirective(m, activeDirective)
            ).length;

            const scopeOrgTitle =
              orgScope === 'YOUTH'
                ? 'ក្រុមប្រឹក្សាយុវជនកម្ពុជា'
                : orgScope === 'CHILDREN'
                  ? 'ក្រុមប្រឹក្សាកុមារកម្ពុជា'
                  : 'ក្រុមប្រឹក្សាកុមារ និងយុវជនកម្ពុជា';

            const renderDiagramSlots = (
              list: YouthCouncilMember[],
              minSlots: number,
              showClass = true
            ) => {
              const emptyCount = Math.max(0, minSlots - list.length);
              return (
                <div className="space-y-0.5">
                  {list.map((m, idx) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => openEditMember(m)}
                      title={`កែសម្រួល ${m.fullName}`}
                      className="w-full text-left text-[11px] leading-snug py-1 px-0.5 border-b border-dotted border-slate-500 text-slate-900 font-bold hover:bg-blue-50 transition-colors truncate block"
                    >
                      {toKhmerNum(idx + 1)}. {m.fullName}
                      {showClass && m.className ? (
                        <span className="font-normal text-[10px] text-slate-600">
                          {' '}
                          ({m.className})
                        </span>
                      ) : null}
                    </button>
                  ))}
                  {Array.from({ length: emptyCount }).map((_, i) => (
                    <div
                      key={`blank-${i}`}
                      className="h-[22px] border-b border-dotted border-slate-500"
                    />
                  ))}
                </div>
              );
            };

            const renderHierarchyCard = (
              m: YouthCouncilMember,
              accent: 'slate' | 'blue' | 'indigo' | 'teal'
            ) => {
              const tier = resolveMemberRoleTier(m);
              const linked = isMemberLinkedToDirective(m, activeDirective);
              const borderStyles = {
                slate: 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50',
                blue: 'border-blue-400 dark:border-blue-700 bg-blue-50/50 dark:bg-blue-950/30',
                indigo: 'border-indigo-300 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/20',
                teal: 'border-teal-300 dark:border-teal-800 bg-teal-50/40 dark:bg-teal-950/20',
              }[accent];

              return (
                <div
                  key={m.id}
                  className={`min-w-[235px] max-w-[290px] flex-1 border rounded-lg p-3 flex flex-col justify-between gap-2 ${borderStyles}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-blue-800 dark:text-blue-400">
                        {m.role} · {getRoleTierLabel(tier)}
                      </div>
                      <button
                        type="button"
                        onClick={() => openEditMember(m)}
                        className="text-sm font-bold text-slate-900 dark:text-white hover:text-blue-700 text-left truncate block w-full mt-0.5"
                      >
                        {m.fullName}
                      </button>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {m.className || '-'} · {getBranchShortLabel(m.branch)}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={exportingPdf}
                      onClick={() => handleDownloadDirectivePdf(m)}
                      title={`ទាញយក PDF លិខិតបង្គាប់ការសម្រាប់ ${m.fullName}`}
                      className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 hover:text-blue-700 shrink-0"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Admin Inline Role-Tier & PDF Directive Binding */}
                  <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between gap-1.5">
                    {canManageStructure ? (
                      <select
                        value={tier}
                        aria-label="កំណត់ថ្នាក់តួនាទី"
                        onChange={(e) =>
                          handleInlineTierChange(m, e.target.value as YouthCouncilRoleTier)
                        }
                        className="text-[11px] font-medium px-2 py-1 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                      >
                        {ROLE_TIERS.map((rt) => (
                          <option key={rt.id} value={rt.id}>
                            ថ្នាក់៖ {rt.shortLabel}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-[11px] text-slate-500">
                        ថ្នាក់៖ {getRoleTierLabel(tier)}
                      </span>
                    )}

                    {canManageStructure ? (
                      <button
                        type="button"
                        onClick={() => handleToggleMemberDirectiveLink(m)}
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded border whitespace-nowrap transition-colors ${
                          linked
                            ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {linked ? <Link2 className="w-3 h-3" /> : <Unlink className="w-3 h-3" />}
                        {linked ? 'ភ្ជាប់ PDF' : 'មិនភ្ជាប់'}
                      </button>
                    ) : (
                      <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                        {linked ? 'មានក្នុង PDF' : '—'}
                      </span>
                    )}
                  </div>
                </div>
              );
            };

            return (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5">
                {/* Header + Mode Switcher + Print & PDF Actions */}
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">
                        រចនាសម្ព័ន្ធគណៈកម្មាធិការប្រតិបត្តិក្រុមប្រឹក្សាកុមារ-យុវជន
                      </h2>
                      {canManageStructure && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Admin កំណត់ថ្នាក់តួនាទី
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      បង្ហាញតារាងរចនាសម្ព័ន្ធផ្លូវការ (ទីប្រឹក្សា · ប្រធាន · អនុប្រធានទី១-ទី២ · ៦ ផ្នែក) កំណត់តួនាទី និងភ្ជាប់ឈ្មោះទៅលិខិតបង្គាប់ការ PDF
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {/* View Switcher: Official Diagram vs Role & PDF Management */}
                    <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => setOrgChartMode('diagram')}
                        className={`px-3 py-1.5 whitespace-nowrap transition-colors ${
                          orgChartMode === 'diagram'
                            ? 'bg-slate-900 dark:bg-blue-700 text-white'
                            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        ទម្រង់រចនាសម្ព័ន្ធផ្លូវការ
                      </button>
                      <button
                        type="button"
                        onClick={() => setOrgChartMode('manage')}
                        className={`px-3 py-1.5 whitespace-nowrap transition-colors ${
                          orgChartMode === 'manage'
                            ? 'bg-slate-900 dark:bg-blue-700 text-white'
                            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        កំណត់តួនាទី & ភ្ជាប់ PDF
                      </button>
                    </div>

                    {/* Scope Selector */}
                    <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden text-xs font-medium">
                      {(
                        [
                          { id: 'ALL', label: 'រួមទាំងសាលា' },
                          { id: 'YOUTH', label: 'យុវជន (១០–១២)' },
                          { id: 'CHILDREN', label: 'កុមារ (៧–៩)' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setOrgScope(opt.id)}
                          className={`px-3 py-1.5 whitespace-nowrap transition-colors ${
                            orgScope === opt.id
                              ? 'bg-blue-700 text-white'
                              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        printYouthCouncilOrgChart(
                          orgMembers,
                          orgInfo,
                          data.academicYear,
                          getBranchLabel(orgScope),
                          orgScope
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs sm:text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      <Printer className="w-4 h-4" />
                      បោះពុម្ពរចនាសម្ព័ន្ធ
                    </button>

                    <button
                      type="button"
                      disabled={exportingPdf}
                      onClick={handleDownloadOrgChartPdf}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs sm:text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      <FileDown className="w-4 h-4" />
                      {exportingPdf ? 'កំពុងបង្កើត...' : 'ទាញយក PDF រចនាសម្ព័ន្ធ'}
                    </button>
                  </div>
                </div>

                {/* VIEW 1: OFFICIAL ORGANIZATIONAL CHART DIAGRAM */}
                {orgChartMode === 'diagram' && (
                  <div className="overflow-x-auto pb-2">
                    <div className="min-w-[920px] bg-white text-slate-900 p-5 sm:p-7 rounded-lg border border-slate-300 shadow-xs">
                      {/* Official 3-Column Cambodian Administrative Header */}
                      <div className="flex items-start justify-between gap-4 mb-2">
                        {/* Left Institutional Block */}
                        <div className="w-[28%] text-left text-[11px] leading-snug pt-1">
                          <div className="font-bold">
                            {orgInfo.parentOrg || 'ការិយាល័យអប់រំ យុវជន និងកីឡា'} {orgInfo.district}
                          </div>
                          <div className="font-bold">{scopeOrgTitle}</div>
                          <div className="font-bold">{orgInfo.orgName}</div>
                        </div>

                        {/* Center National Motto + Title */}
                        <div className="w-[44%] text-center pt-0.5">
                          <div className="font-['Moul',serif] text-[13px] text-slate-900">
                            ព្រះរាជាណាចក្រកម្ពុជា
                          </div>
                          <div className="font-['Moul',serif] text-[11.5px] text-slate-900 mt-0.5">
                            ជាតិ សាសនា ព្រះមហាក្សត្រ
                          </div>
                          <div className="text-[10px] tracking-[2px] my-1 text-slate-700">
                            ──────❖──────
                          </div>
                          <div className="font-['Moul',serif] text-[12px] leading-relaxed text-slate-900">
                            រចនាសម្ព័ន្ធគណៈកម្មាធិការប្រតិបត្តិ{scopeOrgTitle}
                          </div>
                          <div className="font-bold text-[11.5px] mt-0.5">
                            ឆ្នាំសិក្សា {toKhmerAcademicYear(data.academicYear)}
                          </div>
                        </div>

                        {/* Right Balancing Spacer */}
                        <div className="w-[28%]" />
                      </div>

                      {/* Row 1: ក្រុមប្រឹក្សាភិបាល <===> ប្រធាន */}
                      <div className="flex items-center justify-start mt-1">
                        {/* ក្រុមប្រឹក្សាភិបាល Box (26%) */}
                        <div className="relative w-[26%] border-2 border-slate-900 bg-white px-3 pt-2 pb-2.5 min-h-[116px]">
                          <div className="font-['Moul',serif] text-[12px] text-center underline underline-offset-4 mb-1.5">
                            ក្រុមប្រឹក្សាភិបាល
                          </div>
                          {canManageStructure && (
                            <button
                              type="button"
                              onClick={() =>
                                openAddMember({
                                  branch: 'ADVISORY',
                                  roleTier: 'ADVISORY',
                                  role: 'គ្រូទទួលបន្ទុកកុមារ',
                                  sectorId: 0,
                                })
                              }
                              title="បន្ថែមក្រុមប្រឹក្សាភិបាល"
                              className="absolute top-1.5 right-1.5 p-1 rounded text-slate-400 hover:text-blue-700 hover:bg-blue-50 transition-colors"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <div className="space-y-0.5">
                            {ADVISORY_BOARD_ROLES.map((boardRole) => {
                              const matched = advisoryTierMembers.filter(
                                (m) => matchAdvisoryBoardRole(m) === boardRole
                              );
                              const isLeaderSlot = boardRole === 'នាយក/នាយករង';
                              const singleLeader = isLeaderSlot
                                ? pickSingleAdvisoryLeader(matched)
                                : null;
                              const visibleMatched = isLeaderSlot
                                ? singleLeader
                                  ? [singleLeader]
                                  : []
                                : matched;
                              const primaryMember = visibleMatched[0];
                              const displayRole = formatAdvisoryBoardDisplayRole(
                                boardRole,
                                primaryMember
                              );
                              return (
                                <button
                                  key={boardRole}
                                  type="button"
                                  onClick={() => {
                                    if (isLeaderSlot && canManageStructure) {
                                      setLeaderPickerOpen((prev) => !prev);
                                      return;
                                    }
                                    if (primaryMember) {
                                      openEditMember(primaryMember);
                                    } else if (canManageStructure) {
                                      openAddMember({
                                        branch: 'ADVISORY',
                                        roleTier: 'ADVISORY',
                                        role: boardRole,
                                        sectorId: 0,
                                        sourceType:
                                          boardRole === 'តំណាងសហគមន៍' ? 'MANUAL' : 'STAFF',
                                      });
                                    }
                                  }}
                                  title={
                                    isLeaderSlot && canManageStructure
                                      ? 'ចុចដើម្បីជ្រើស នាយក ឬ នាយករង (តែ ១ រូប)'
                                      : primaryMember
                                        ? `កែសម្រួល -${visibleMatched.map((m) => m.fullName).join(', ')} (${displayRole})`
                                        : `បន្ថែមសមាជិក ${displayRole}`
                                  }
                                  className="w-full text-left text-[11px] leading-snug py-0.5 px-1 rounded text-slate-900 hover:bg-blue-50 transition-colors block whitespace-normal"
                                >
                                  {visibleMatched.length > 0 ? (
                                    <>
                                      <span className="font-bold text-blue-800">
                                        -{visibleMatched.map((m) => m.fullName).join(', ')}
                                      </span>{' '}
                                      <span className="text-slate-700">({displayRole})</span>
                                    </>
                                  ) : (
                                    <span>-{displayRole}</span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                          {leaderPickerOpen && canManageStructure && (() => {
                            const currentLeader = pickSingleAdvisoryLeader(
                              advisoryTierMembers.filter(
                                (m) => matchAdvisoryBoardRole(m) === 'នាយក/នាយករង'
                              )
                            );
                            return (
                              <div className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white border border-slate-300 rounded-lg shadow-lg p-2 space-y-1.5 text-[11px]">
                                <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-200">
                                  <span className="font-bold text-slate-800">
                                    ជ្រើស នាយក ឬ នាយករង (តែ ១ រូប)
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setLeaderPickerOpen(false)}
                                    className="p-0.5 rounded text-slate-400 hover:text-slate-700"
                                    aria-label="បិទ"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                <div className="max-h-44 overflow-y-auto divide-y divide-slate-100">
                                  {leadershipStaffCandidates.slice(0, 12).map((staff) => {
                                    const isSelected =
                                      currentLeader?.sourceId === staff.id ||
                                      currentLeader?.fullName === staff.nameKh;
                                    const isVice = /នាយករង/.test(staff.duty || '');
                                    return (
                                      <button
                                        key={staff.id}
                                        type="button"
                                        onClick={() => handleSelectSingleBoardLeader(staff)}
                                        className={`w-full text-left px-2 py-1.5 rounded flex items-center justify-between gap-2 transition-colors ${
                                          isSelected
                                            ? 'bg-blue-50 text-blue-800 font-bold'
                                            : 'hover:bg-slate-50 text-slate-800'
                                        }`}
                                      >
                                        <span className="truncate">
                                          {staff.nameKh}{' '}
                                          <span className="font-normal text-slate-500">
                                            ({isVice ? 'នាយករង' : 'នាយក'})
                                          </span>
                                        </span>
                                        {isSelected && <Check className="w-3.5 h-3.5 shrink-0 text-blue-700" />}
                                      </button>
                                    );
                                  })}
                                </div>
                                <div className="pt-1 border-t border-slate-200 flex items-center justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setLeaderPickerOpen(false);
                                      if (currentLeader) {
                                        openEditMember(currentLeader);
                                      } else {
                                        openAddMember({
                                          branch: 'ADVISORY',
                                          roleTier: 'ADVISORY',
                                          role: 'នាយក',
                                          sectorId: 0,
                                          sourceType: 'STAFF',
                                        });
                                      }
                                    }}
                                    className="text-blue-700 hover:underline font-medium"
                                  >
                                    ជ្រើស/កែលម្អិត...
                                  </button>
                                  {currentLeader && (
                                    <button
                                      type="button"
                                      onClick={handleClearBoardLeader}
                                      className="text-red-600 hover:underline font-medium"
                                    >
                                      ដកចេញ
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })()}
                        </div>

                        {/* Bidirectional Horizontal Arrows (12%) */}
                        <div className="w-[12%] px-1.5 flex flex-col justify-center gap-2.5">
                          <div className="flex items-center">
                            <div className="flex-1 h-[2.5px] bg-slate-900" />
                            <div className="w-0 h-0 border-y-[5px] border-y-transparent border-l-[8px] border-l-slate-900" />
                          </div>
                          <div className="flex items-center">
                            <div className="w-0 h-0 border-y-[5px] border-y-transparent border-r-[8px] border-r-slate-900" />
                            <div className="flex-1 h-[2.5px] bg-slate-900" />
                          </div>
                        </div>

                        {/* ប្រធាន Box (24%, centered across page: 24% + 14% + 12% = 50%) */}
                        <div className="relative w-[24%] border-2 border-slate-900 bg-white px-3 pt-2 pb-3 min-h-[96px]">
                          <div className="font-['Moul',serif] text-[12px] text-center mb-1">
                            ប្រធាន
                          </div>
                          {canManageStructure && (
                            <button
                              type="button"
                              onClick={() =>
                                openAddMember({
                                  branch: orgScope === 'CHILDREN' ? 'CHILDREN' : 'YOUTH',
                                  roleTier: 'PRESIDENT',
                                  role: 'ប្រធាន',
                                  sectorId: 0,
                                })
                              }
                              title="បន្ថែមប្រធាន"
                              className="absolute top-1.5 right-1.5 p-1 rounded text-slate-400 hover:text-blue-700 hover:bg-blue-50 transition-colors"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {renderDiagramSlots(presidentTierMembers, 2, true)}
                        </div>
                      </div>

                      {/* Orthogonal Connector: ប្រធាន (50%) -> អនុប្រធានទី១ (25%) & អនុប្រធានទី២ (75%) */}
                      <div className="relative h-7">
                        <div className="absolute left-1/2 top-0 w-[2.5px] h-3.5 bg-slate-900 -translate-x-1/2" />
                        <div className="absolute left-[25%] right-[25%] top-3.5 h-[2.5px] bg-slate-900" />
                        <div className="absolute left-[25%] top-3.5 w-[2.5px] h-3.5 bg-slate-900 -translate-x-1/2" />
                        <div className="absolute left-[75%] top-3.5 w-[2.5px] h-3.5 bg-slate-900 -translate-x-1/2" />
                      </div>

                      {/* Row 2: អនុប្រធានទី១ & អនុប្រធានទី២ */}
                      <div className="grid grid-cols-2">
                        <div className="flex justify-center">
                          <div className="relative w-[56%] border-2 border-slate-900 bg-white px-3 pt-2 pb-3 min-h-[82px]">
                            <div className="font-['Moul',serif] text-[11.5px] text-center mb-1">
                              អនុប្រធានទី១
                            </div>
                            {canManageStructure && (
                              <button
                                type="button"
                                onClick={() =>
                                  openAddMember({
                                    branch: orgScope === 'CHILDREN' ? 'CHILDREN' : 'YOUTH',
                                    roleTier: 'VICE_PRESIDENT',
                                    role: 'អនុប្រធានទី ១',
                                    sectorId: 0,
                                  })
                                }
                                title="បន្ថែមអនុប្រធានទី១"
                                className="absolute top-1.5 right-1.5 p-1 rounded text-slate-400 hover:text-blue-700 hover:bg-blue-50 transition-colors"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {renderDiagramSlots(vp1, 1, true)}
                          </div>
                        </div>

                        <div className="flex justify-center">
                          <div className="relative w-[56%] border-2 border-slate-900 bg-white px-3 pt-2 pb-3 min-h-[82px]">
                            <div className="font-['Moul',serif] text-[11.5px] text-center mb-1">
                              អនុប្រធានទី២
                            </div>
                            {canManageStructure && (
                              <button
                                type="button"
                                onClick={() =>
                                  openAddMember({
                                    branch: orgScope === 'CHILDREN' ? 'CHILDREN' : 'YOUTH',
                                    roleTier: 'VICE_PRESIDENT',
                                    role: 'អនុប្រធានទី ២',
                                    sectorId: 0,
                                  })
                                }
                                title="បន្ថែមអនុប្រធានទី២"
                                className="absolute top-1.5 right-1.5 p-1 rounded text-slate-400 hover:text-blue-700 hover:bg-blue-50 transition-colors"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {renderDiagramSlots(vp2, 1, true)}
                          </div>
                        </div>
                      </div>

                      {/* Orthogonal Connector: VPs (25%, 75%) -> 6-Column Distributor Bar */}
                      <div className="relative h-6">
                        <div className="absolute left-[25%] top-0 w-[2.5px] h-6 bg-slate-900 -translate-x-1/2" />
                        <div className="absolute left-[75%] top-0 w-[2.5px] h-6 bg-slate-900 -translate-x-1/2" />
                        <div className="absolute left-[calc((100%-50px)/12)] right-[calc((100%-50px)/12)] bottom-0 h-[2.5px] bg-slate-900" />
                      </div>

                      {/* Row 3: 6 Official Vertical Columns */}
                      <div className="grid grid-cols-6 gap-2.5 items-stretch">
                        {OFFICIAL_CHART_COLUMNS.map((col) => {
                          const colMembers = orgMembers
                            .filter(
                              (m) =>
                                resolveMemberRoleTier(m) !== 'ADVISORY' &&
                                m.sectorId === col.sectorId
                            )
                            .sort(
                              (a, b) =>
                                getRoleTierOrder(resolveMemberRoleTier(a)) -
                                  getRoleTierOrder(resolveMemberRoleTier(b)) ||
                                getRoleOrder(a.role) - getRoleOrder(b.role)
                            );
                          const titleLines =
                            orgScope === 'YOUTH' && col.youthTitleLines
                              ? col.youthTitleLines
                              : col.titleLines;

                          return (
                            <div key={col.id} className="flex flex-col min-w-0">
                              <div className="w-[2.5px] h-4 bg-slate-900 mx-auto" />
                              <div className="relative border-2 border-slate-900 bg-white px-2 pt-2.5 pb-3 flex-1 flex flex-col min-h-[250px]">
                                {canManageStructure && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openAddMember({
                                        branch: orgScope === 'CHILDREN' ? 'CHILDREN' : 'YOUTH',
                                        roleTier: 'MEMBER',
                                        role: colMembers.length === 0 ? 'ប្រធានផ្នែក' : 'សមាជិក',
                                        sectorId: col.sectorId,
                                      })
                                    }
                                    title={`បន្ថែមសមាជិក ${titleLines.join(' ')}`}
                                    className="absolute top-1 right-1 p-1 rounded text-slate-400 hover:text-blue-700 hover:bg-blue-50 transition-colors"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <div className="font-['Moul',serif] text-[11px] leading-[1.6] text-center text-slate-900 min-h-[80px] flex flex-col justify-center">
                                  {titleLines.map((line, idx) => (
                                    <div key={idx}>{line}</div>
                                  ))}
                                </div>
                                <div className="mt-1.5 flex-1">
                                  {renderDiagramSlots(colMembers, 6, true)}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Supplementary Note if extra members exist in sectors 0 / 4 / 8 */}
                      {extraExecMembers.length > 0 && (
                        <div className="mt-3 px-3 py-2 border border-slate-400 bg-slate-50 text-[11px] flex flex-wrap items-center gap-x-4 gap-y-1">
                          <span className="font-bold text-slate-800">
                            ផ្នែករដ្ឋបាល-ហិរញ្ញវត្ថុ / លេខាធិការ / ក្លឹបសិក្សា៖
                          </span>
                          {extraExecMembers.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => openEditMember(m)}
                              className="hover:text-blue-700 hover:underline text-left"
                            >
                              {m.role}៖ <b>{m.fullName}</b>
                              {m.className ? ` (${m.className})` : ''}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* VIEW 2: ADMIN ROLE TIERS, DIRECTIVE PDF BINDING & 8 SECTORS MANAGEMENT */}
                {orgChartMode === 'manage' && (
                  <>
                    {/* Linked Appointment Directive PDF Bar */}
                    <div className="p-3.5 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2.5 text-xs sm:text-sm">
                        <span className="inline-flex items-center gap-1.5 font-bold text-blue-900 dark:text-blue-300 whitespace-nowrap">
                          <FileText className="w-4 h-4" />
                          លិខិតបង្គាប់ការ PDF គោលដៅ៖
                        </span>
                        <select
                          value={activeDirective.id}
                          onChange={(e) => setSelectedDirectiveId(e.target.value)}
                          className="px-2.5 py-1 text-xs sm:text-sm rounded-md border border-blue-300 dark:border-blue-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                        >
                          {data.directives.map((d) => (
                            <option key={d.id} value={d.id}>
                              លេខ {d.docNumber} ({d.academicYear})
                            </option>
                          ))}
                        </select>
                        <span className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                          បានភ្ជាប់ឈ្មោះសមាជិក{' '}
                          <b className="text-blue-800 dark:text-blue-300">
                            {toKhmerNum(linkedOrgCount)} / {toKhmerNum(orgMembers.length)}
                          </b>{' '}
                          នាក់
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {canManageStructure && (
                          <button
                            type="button"
                            onClick={handleLinkAllOrgMembersToDirective}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-900 text-blue-800 dark:text-blue-300 hover:bg-blue-50 whitespace-nowrap shrink-0"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            ភ្ជាប់ទាំងអស់ទៅ PDF
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSubTab('directive')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          កែខ្លឹមសារលិខិត
                        </button>
                        <button
                          type="button"
                          disabled={exportingPdf}
                          onClick={() => handleDownloadDirectivePdf()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-60 whitespace-nowrap shrink-0"
                        >
                          <FileDown className="w-4 h-4" />
                          {exportingPdf ? 'កំពុងបង្កើត PDF...' : 'ទាញយក PDF លិខិតបង្គាប់ការ'}
                        </button>
                      </div>
                    </div>

                    {/* Admin Quick-Assign Role Tier & Auto-Link Studio */}
                    {canManageStructure && (
                      <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
                        <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                          កំណត់ថ្នាក់តួនាទីរហ័ស (ប្រធាន · អនុប្រធាន · សមាជិក) និងភ្ជាប់ទៅលិខិតបង្គាប់ការ PDF
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                          <div className="md:col-span-3">
                            <select
                              value={quickAssignTier}
                              onChange={(e) => {
                                const nextT = e.target.value as YouthCouncilRoleTier;
                                setQuickAssignTier(nextT);
                                if (nextT !== 'MEMBER') setQuickAssignSector(0);
                              }}
                              className="w-full px-2.5 py-1.5 text-xs sm:text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                            >
                              {ROLE_TIERS.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.label}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="md:col-span-3">
                            <select
                              value={quickAssignSector}
                              disabled={quickAssignTier !== 'MEMBER'}
                              onChange={(e) => setQuickAssignSector(Number(e.target.value))}
                              className="w-full px-2.5 py-1.5 text-xs sm:text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white disabled:opacity-50"
                            >
                              <option value={0}>គណៈកម្មាធិការប្រតិបត្តិ / ទូទៅ</option>
                              {MOEYS_COUNCIL_SECTORS.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.code}៖ {s.shortName}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="md:col-span-4 relative">
                            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={quickAssignSearch}
                              onChange={(e) => setQuickAssignSearch(e.target.value)}
                              placeholder={
                                quickAssignTier === 'ADVISORY'
                                  ? 'ស្វែងរកឈ្មោះគ្រូ ឬនាយក...'
                                  : 'ស្វែងរកឈ្មោះសិស្ស ឬថ្នាក់ ដើម្បីចាត់តាំង...'
                              }
                              className="w-full pl-8 pr-3 py-1.5 text-xs sm:text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                            />
                            {quickAssignMatches.length > 0 && (
                              <div className="absolute left-0 right-0 top-full mt-1 z-20 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg shadow-lg divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto">
                                {quickAssignMatches.map((cand, idx) => {
                                  const label =
                                    cand.kind === 'EXISTING'
                                      ? cand.member.fullName
                                      : cand.kind === 'STAFF'
                                        ? cand.item.nameKh
                                        : cand.item.studentName;
                                  const sub =
                                    cand.kind === 'EXISTING'
                                      ? `មានស្រាប់ · ${cand.member.role} (${cand.member.className})`
                                      : cand.kind === 'STAFF'
                                        ? cand.item.duty
                                        : `ថ្នាក់ ${cand.item.className}`;
                                  return (
                                    <button
                                      key={idx}
                                      type="button"
                                      onClick={() => handleQuickAssignCandidate(cand)}
                                      className="w-full px-3 py-2 text-left text-xs hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2"
                                    >
                                      <span className="font-semibold text-slate-900 dark:text-white">
                                        {label}
                                      </span>
                                      <span className="text-slate-500 shrink-0">{sub}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>

                          <div className="md:col-span-2 flex items-center justify-between gap-2">
                            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer whitespace-nowrap">
                              <input
                                type="checkbox"
                                checked={quickAssignBindPdf}
                                onChange={(e) => setQuickAssignBindPdf(e.target.checked)}
                                className="rounded border-slate-300 text-blue-700"
                              />
                              ភ្ជាប់ PDF
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                openAddMember({
                                  branch:
                                    quickAssignTier === 'ADVISORY'
                                      ? 'ADVISORY'
                                      : orgScope === 'CHILDREN'
                                        ? 'CHILDREN'
                                        : 'YOUTH',
                                  roleTier: quickAssignTier,
                                  role: defaultRoleForTier(quickAssignTier),
                                  sectorId: quickAssignTier === 'MEMBER' ? quickAssignSector : 0,
                                  includeInDirective: quickAssignBindPdf,
                                  linkedDirectiveId: quickAssignBindPdf ? activeDirective.id : '',
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-700 text-white hover:opacity-90 whitespace-nowrap shrink-0"
                            >
                              <Plus className="w-3.5 h-3.5" /> បន្ថែមថ្មី
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* TIER 1: ADVISORY BOARD */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                          ថ្នាក់ទី ១ · ក្រុមប្រឹក្សាភិបាល ({toKhmerNum(advisoryTierMembers.length)})
                        </span>
                        {canManageStructure && (
                          <button
                            type="button"
                            onClick={() =>
                              openAddMember({
                                branch: 'ADVISORY',
                                roleTier: 'ADVISORY',
                                role: 'គ្រូទទួលបន្ទុកកុមារ',
                                sectorId: 0,
                              })
                            }
                            className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5" /> បន្ថែមក្រុមប្រឹក្សាភិបាល
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap justify-center gap-3">
                        {advisoryTierMembers.length === 0 ? (
                          <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-lg px-6 py-4 text-xs text-slate-500">
                            មិនទាន់មានគណៈគ្រប់គ្រង ឬគ្រូទីប្រឹក្សា
                          </div>
                        ) : (
                          advisoryTierMembers.map((m) => renderHierarchyCard(m, 'slate'))
                        )}
                      </div>
                    </div>

                    <div className="flex justify-center">
                      <div className="w-0.5 h-5 bg-slate-300 dark:bg-slate-700" />
                    </div>

                    {/* TIER 2: PRESIDENT (ប្រធាន) */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-wide text-blue-800 dark:text-blue-400">
                          ថ្នាក់ទី ២ · ប្រធានក្រុមប្រឹក្សា ({toKhmerNum(presidentTierMembers.length)})
                        </span>
                        {canManageStructure && (
                          <button
                            type="button"
                            onClick={() =>
                              openAddMember({
                                branch: orgScope === 'CHILDREN' ? 'CHILDREN' : 'YOUTH',
                                roleTier: 'PRESIDENT',
                                role: 'ប្រធាន',
                                sectorId: 0,
                              })
                            }
                            className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5" /> កំណត់ប្រធាន
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap justify-center gap-3">
                        {presidentTierMembers.length === 0 ? (
                          <div className="border border-dashed border-blue-300 dark:border-blue-800 rounded-lg px-6 py-4 text-xs text-slate-500">
                            មិនទាន់កំណត់ «ប្រធាន» — Admin អាចជ្រើសរើសពីរបារកំណត់តួនាទីខាងលើ
                          </div>
                        ) : (
                          presidentTierMembers.map((m) => renderHierarchyCard(m, 'blue'))
                        )}
                      </div>
                    </div>

                    <div className="flex justify-center">
                      <div className="w-0.5 h-5 bg-slate-300 dark:bg-slate-700" />
                    </div>

                    {/* TIER 3: VICE PRESIDENT (អនុប្រធាន) */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-wide text-indigo-700 dark:text-indigo-400">
                          ថ្នាក់ទី ៣ · អនុប្រធានក្រុមប្រឹក្សា ({toKhmerNum(vicePresidentTierMembers.length)})
                        </span>
                        {canManageStructure && (
                          <button
                            type="button"
                            onClick={() =>
                              openAddMember({
                                branch: orgScope === 'CHILDREN' ? 'CHILDREN' : 'YOUTH',
                                roleTier: 'VICE_PRESIDENT',
                                role: 'អនុប្រធានទី ១',
                                sectorId: 0,
                              })
                            }
                            className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5" /> កំណត់អនុប្រធាន
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap justify-center gap-3">
                        {vicePresidentTierMembers.length === 0 ? (
                          <div className="border border-dashed border-indigo-300 dark:border-indigo-800 rounded-lg px-6 py-4 text-xs text-slate-500">
                            មិនទាន់កំណត់ «អនុប្រធាន»
                          </div>
                        ) : (
                          vicePresidentTierMembers.map((m) => renderHierarchyCard(m, 'indigo'))
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col items-center">
                      <div className="w-0.5 h-5 bg-slate-300 dark:bg-slate-700" />
                      <div className="w-11/12 h-0.5 bg-slate-300 dark:bg-slate-700" />
                    </div>

                    {/* TIER 4: MEMBERS (លេខាធិការ / ហេរញ្ញិក / សមាជិក ៨ ផ្នែក) */}
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-wide text-teal-800 dark:text-teal-400">
                          ថ្នាក់ទី ៤ · សមាជិក (លេខាធិការ · ហេរញ្ញិក · ផ្នែកជំនាញទាំង ៨ តាមស្តង់ដារ MoEYS)
                        </span>
                        {canManageStructure && (
                          <button
                            type="button"
                            onClick={() =>
                              openAddMember({
                                branch: orgScope === 'CHILDREN' ? 'CHILDREN' : 'YOUTH',
                                roleTier: 'MEMBER',
                                role: 'សមាជិក',
                                sectorId: 0,
                              })
                            }
                            className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5" /> បន្ថែមសមាជិក
                          </button>
                        )}
                      </div>

                      {memberTierExecutive.length > 0 && (
                        <div className="flex flex-wrap justify-center gap-3">
                          {memberTierExecutive.map((m) => renderHierarchyCard(m, 'teal'))}
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        {MOEYS_COUNCIL_SECTORS.map((sector) => {
                          const sMembers = orgMembers.filter(
                            (m) => resolveMemberRoleTier(m) === 'MEMBER' && m.sectorId === sector.id
                          );
                          return (
                            <div
                              key={sector.id}
                              className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden flex flex-col bg-white dark:bg-slate-900"
                            >
                              <div className="bg-slate-900 dark:bg-slate-800 text-white px-3 py-2 flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-[11px] text-slate-300">{sector.code}</div>
                                  <div className="text-xs font-bold leading-snug">{sector.shortName}</div>
                                </div>
                                {canManageStructure && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openAddMember({
                                        branch: orgScope === 'CHILDREN' ? 'CHILDREN' : 'YOUTH',
                                        roleTier: 'MEMBER',
                                        role: sMembers.length === 0 ? 'ប្រធានផ្នែក' : 'សមាជិក',
                                        sectorId: sector.id,
                                      })
                                    }
                                    title={`បន្ថែមសមាជិក ${sector.code}`}
                                    className="p-1 rounded hover:bg-white/15 shrink-0"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                              <div className="p-2.5 flex-1 flex flex-col">
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed mb-2">
                                  {sector.duties}
                                </p>
                                <div className="mt-auto space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-2">
                                  {sMembers.length === 0 ? (
                                    <div className="text-[11px] text-slate-400 text-center py-2">
                                      មិនទាន់មានសមាជិក
                                    </div>
                                  ) : (
                                    sMembers.map((m) => {
                                      const linked = isMemberLinkedToDirective(m, activeDirective);
                                      return (
                                        <div
                                          key={m.id}
                                          className="px-2 py-1.5 rounded border border-slate-100 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 space-y-1"
                                        >
                                          <div className="flex items-center justify-between gap-1 text-xs">
                                            <button
                                              type="button"
                                              onClick={() => openEditMember(m)}
                                              className="font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-700 truncate text-left"
                                            >
                                              {m.fullName}
                                            </button>
                                            <span className="text-[11px] text-slate-500 shrink-0">
                                              {m.role} · {m.className}
                                            </span>
                                          </div>
                                          <div className="flex items-center justify-between gap-1">
                                            {canManageStructure ? (
                                              <button
                                                type="button"
                                                onClick={() => handleToggleMemberDirectiveLink(m)}
                                                className={`inline-flex items-center gap-1 text-[10px] font-medium ${
                                                  linked
                                                    ? 'text-emerald-700 dark:text-emerald-400'
                                                    : 'text-slate-400 hover:text-slate-700'
                                                }`}
                                              >
                                                {linked ? (
                                                  <Link2 className="w-3 h-3" />
                                                ) : (
                                                  <Unlink className="w-3 h-3" />
                                                )}
                                                {linked ? 'ភ្ជាប់ PDF' : 'មិនភ្ជាប់ PDF'}
                                              </button>
                                            ) : (
                                              <span className="text-[10px] text-slate-400">
                                                {linked ? 'មានក្នុង PDF' : ''}
                                              </span>
                                            )}
                                            <button
                                              type="button"
                                              disabled={exportingPdf}
                                              onClick={() => handleDownloadDirectivePdf(m)}
                                              title="ទាញយក PDF លិខិតបង្គាប់ការ"
                                              className="text-[10px] font-medium text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-0.5"
                                            >
                                              <FileDown className="w-3 h-3" /> PDF
                                            </button>
                                          </div>
                                        </div>
                                      );
                                    })
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
              </div>
            );
          })()}

          {/* ==================== TAB 3: DIRECTIVE (លិខិតបង្គាប់ការ) ==================== */}
          {subTab === 'directive' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
              {/* Left Editor */}
              <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                  <select
                    value={activeDirective.id}
                    onChange={(e) => setSelectedDirectiveId(e.target.value)}
                    className="flex-1 min-w-0 px-2.5 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    {data.directives.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.docNumber} — {d.academicYear}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleNewDirective}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" /> លិខិតថ្មី
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteDirective}
                    title="លុបលិខិតនេះ"
                    className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-500 hover:text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      លេខលិខិតបង្គាប់ការ
                    </label>
                    <input
                      type="text"
                      value={activeDirective.docNumber}
                      onChange={(e) => updateActiveDirective({ docNumber: e.target.value })}
                      className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      វិសាលភាពសមាជិក
                    </label>
                    <select
                      value={activeDirective.branchScope}
                      onChange={(e) =>
                        updateActiveDirective({
                          branchScope: e.target.value as 'ALL' | 'CHILDREN' | 'YOUTH',
                        })
                      }
                      className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                    >
                      <option value="ALL">ទាំងក្រុមប្រឹក្សាកុមារ និងយុវជន</option>
                      <option value="YOUTH">តែក្រុមប្រឹក្សាយុវជន (១០–១២)</option>
                      <option value="CHILDREN">តែក្រុមប្រឹក្សាកុមារ (៧–៩)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ចំណងជើងលិខិតបង្គាប់ការ
                  </label>
                  <input
                    type="text"
                    value={activeDirective.title}
                    onChange={(e) => updateActiveDirective({ title: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    យោងតាមច្បាប់ និងសេចក្តីណែនាំ (១ បន្ទាត់/១ ចំណុច)
                  </label>
                  <textarea
                    rows={4}
                    value={activeDirective.refLines}
                    onChange={(e) => updateActiveDirective({ refLines: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white leading-relaxed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ប្រការ ១ (សេចក្តីផ្តើម — តារាងឈ្មោះភ្ជាប់ស្វ័យប្រវត្តិពីបញ្ជីឈ្មោះ)
                  </label>
                  <textarea
                    rows={2}
                    value={activeDirective.article1Intro}
                    onChange={(e) => updateActiveDirective({ article1Intro: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white leading-relaxed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ប្រការ ២ (តួនាទី និងភារកិច្ចទាំង ៨ ផ្នែក)
                  </label>
                  <textarea
                    rows={5}
                    value={activeDirective.article2Duties}
                    onChange={(e) => updateActiveDirective({ article2Duties: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white leading-relaxed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ប្រការ ៣ (ប្រសិទ្ធភាពអនុវត្ត)
                  </label>
                  <textarea
                    rows={2}
                    value={activeDirective.article3Effect}
                    onChange={(e) => updateActiveDirective({ article3Effect: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white leading-relaxed"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      ថ្ងៃខែឆ្នាំ ចន្ទគតិ
                    </label>
                    <input
                      type="text"
                      value={activeDirective.lunarDate}
                      onChange={(e) => updateActiveDirective({ lunarDate: e.target.value })}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      ទីកន្លែង និងថ្ងៃខែឆ្នាំ សុរិយគតិ
                    </label>
                    <input
                      type="text"
                      value={activeDirective.solarDate}
                      onChange={(e) => updateActiveDirective({ solarDate: e.target.value })}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      តួនាទីអ្នកចុះហត្ថលេខា
                    </label>
                    <input
                      type="text"
                      value={activeDirective.signTitle}
                      onChange={(e) => updateActiveDirective({ signTitle: e.target.value })}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      ឈ្មោះនាយកសាលា
                    </label>
                    <input
                      type="text"
                      value={activeDirective.signName}
                      onChange={(e) => updateActiveDirective({ signName: e.target.value })}
                      placeholder="បំពេញឈ្មោះអ្នកចុះហត្ថលេខា"
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ចម្លងជូន
                  </label>
                  <textarea
                    rows={3}
                    value={activeDirective.copyToLines}
                    onChange={(e) => updateActiveDirective({ copyToLines: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white leading-relaxed"
                  />
                </div>
              </div>

              {/* Right Live A4 Preview */}
              <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 flex flex-col">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      ទម្រង់លិខិតបង្គាប់ការផ្លូវការ (A4 / PDF)
                    </h3>
                    <p className="text-xs text-slate-500">
                      ភ្ជាប់ឈ្មោះសមាជិកពីផ្ទាំងរចនាសម្ព័ន្ធចំនួន {toKhmerNum(directiveScopedMembers.length)} នាក់ ដោយស្វ័យប្រវត្តិ
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={exportingPdf}
                      onClick={() => handleDownloadDirectivePdf()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      <FileDown className="w-4 h-4" />
                      {exportingPdf ? 'កំពុងបង្កើត PDF...' : 'ទាញយក PDF'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        printYouthCouncilDirective(activeDirective, data.members, orgInfo)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      <Printer className="w-4 h-4" />
                      បោះពុម្ព A4
                    </button>
                  </div>
                </div>

                {/* Simulated A4 Paper */}
                <div className="bg-white text-slate-900 border border-slate-300 rounded-md p-6 sm:p-8 text-xs leading-relaxed shadow-sm overflow-x-auto">
                  <div className="flex justify-between items-start gap-4">
                    <div className="text-center w-5/12">
                      <div className="font-moul text-[11px]">ក្រសួងអប់រំ យុវជន និងកីឡា</div>
                      <div>
                        {orgInfo.parentOrg} {orgInfo.district}
                      </div>
                      <div className="font-moul text-[11px]">{orgInfo.orgName}</div>
                      <div className="mt-1">លេខ៖ {activeDirective.docNumber}</div>
                    </div>
                    <div className="text-center w-5/12">
                      <div className="font-moul text-xs">ព្រះរាជាណាចក្រកម្ពុជា</div>
                      <div className="font-moul text-[11px]">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
                      <div className="tracking-widest text-slate-500 mt-0.5">───────</div>
                    </div>
                  </div>

                  <div className="text-center my-4">
                    <div className="font-moul text-sm">លិខិតបង្គាប់ការ</div>
                    <div className="font-bold mt-1">{activeDirective.title}</div>
                  </div>

                  <div className="space-y-1 mb-3">
                    {activeDirective.refLines
                      .split('\n')
                      .filter((l) => l.trim())
                      .map((line, i) => (
                        <div key={i} className="pl-4">
                          {line}
                        </div>
                      ))}
                  </div>

                  <div className="font-moul text-center text-xs my-3">សម្រេច</div>

                  <p>
                    <span className="font-bold">ប្រការ ១.- </span>
                    {activeDirective.article1Intro}
                  </p>

                  <table className="w-full border-collapse border border-slate-500 my-2.5 text-[11px]">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-500 py-1 px-1.5 text-center w-9">ល.រ</th>
                        <th className="border border-slate-500 py-1 px-2 text-left">គោត្តនាម-នាម</th>
                        <th className="border border-slate-500 py-1 px-1.5 text-center w-10">ភេទ</th>
                        <th className="border border-slate-500 py-1 px-1.5 text-center">ថ្នាក់/មុខងារ</th>
                        <th className="border border-slate-500 py-1 px-1.5 text-center">ថ្នាក់តួនាទី</th>
                        <th className="border border-slate-500 py-1 px-2 text-left">តួនាទី</th>
                        <th className="border border-slate-500 py-1 px-2 text-left">ផ្នែកទទួលបន្ទុក</th>
                      </tr>
                    </thead>
                    <tbody>
                      {directiveScopedMembers.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="border border-slate-500 py-3 text-center text-slate-500">
                            សូមភ្ជាប់សមាជិកក្នុងផ្ទាំង «រចនាសម្ព័ន្ធក្រុមប្រឹក្សាកុមារ-យុវជន» ដើម្បីបង្ហាញក្នុងប្រការ ១
                          </td>
                        </tr>
                      ) : (
                        directiveScopedMembers.map((m, idx) => (
                          <tr key={m.id}>
                            <td className="border border-slate-500 py-1 px-1.5 text-center tabular-nums">
                              {toKhmerNum(idx + 1)}
                            </td>
                            <td className="border border-slate-500 py-1 px-2 font-bold">
                              {m.fullName}
                            </td>
                            <td className="border border-slate-500 py-1 px-1.5 text-center">
                              {m.gender || '-'}
                            </td>
                            <td className="border border-slate-500 py-1 px-1.5 text-center">
                              {m.className || '-'}
                            </td>
                            <td className="border border-slate-500 py-1 px-1.5 text-center font-semibold">
                              {getRoleTierLabel(resolveMemberRoleTier(m))}
                            </td>
                            <td className="border border-slate-500 py-1 px-2 font-semibold">
                              {m.role}
                            </td>
                            <td className="border border-slate-500 py-1 px-2">
                              {m.sectorId ? getSectorFullName(m.sectorId) : getBranchShortLabel(m.branch)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>

                  <div className="mt-3">
                    <div className="font-bold">ប្រការ ២.- តួនាទី និងភារកិច្ច</div>
                    <div className="space-y-0.5 pl-3 mt-1">
                      {activeDirective.article2Duties
                        .split('\n')
                        .filter((l) => l.trim())
                        .map((line, i) => (
                          <div key={i}>{line}</div>
                        ))}
                    </div>
                  </div>

                  <p className="mt-3">
                    <span className="font-bold">ប្រការ ៣.- </span>
                    {activeDirective.article3Effect}
                  </p>

                  <div className="mt-6 flex justify-between items-start gap-4">
                    <div className="w-5/12 text-[10.5px]">
                      <div className="font-bold underline mb-1">ចម្លងជូន៖</div>
                      {activeDirective.copyToLines
                        .split('\n')
                        .filter((l) => l.trim())
                        .map((l, i) => (
                          <div key={i}>{l}</div>
                        ))}
                    </div>
                    <div className="w-6/12 text-center">
                      <div>{activeDirective.lunarDate}</div>
                      <div>{activeDirective.solarDate}</div>
                      <div className="font-moul text-[11px] mt-1.5">
                        {activeDirective.signTitle}
                      </div>
                      <div className="h-12" />
                      <div className="font-bold">{activeDirective.signName}</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ==================== TAB 4: QR BADGES (ផ្លាកឈ្មោះ QR) ==================== */}
          {subTab === 'badges' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2 flex-1">
                  <div className="relative flex-1 min-w-[180px] max-w-xs">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={badgeSearch}
                      onChange={(e) => setBadgeSearch(e.target.value)}
                      placeholder="ស្វែងរកឈ្មោះ ឬកូដផ្លាក..."
                      className="w-full pl-9 pr-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                    />
                  </div>
                  <select
                    value={badgeBranch}
                    onChange={(e) => setBadgeBranch(e.target.value as 'ALL' | YouthCouncilBranch)}
                    className="px-2.5 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  >
                    <option value="ALL">សាខាទាំងអស់</option>
                    {COUNCIL_BRANCHES.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.shortLabel}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedBadgeIds.length === badgesFiltered.length) {
                        setSelectedBadgeIds([]);
                      } else {
                        setSelectedBadgeIds(badgesFiltered.map((m) => m.id));
                      }
                    }}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 whitespace-nowrap"
                  >
                    {selectedBadgeIds.length === badgesFiltered.length && badgesFiltered.length > 0
                      ? 'ដកការជ្រើសទាំងអស់'
                      : `ជ្រើសទាំងអស់ (${toKhmerNum(badgesFiltered.length)})`}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={printingBadges || selectedBadgeIds.length === 0}
                    onClick={() =>
                      handlePrintBadges(
                        badgesFiltered.filter((m) => selectedBadgeIds.includes(m.id))
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Printer className="w-4 h-4" />
                    បោះពុម្ពដែលបានជ្រើស ({toKhmerNum(selectedBadgeIds.length)})
                  </button>
                  <button
                    type="button"
                    disabled={printingBadges || badgesFiltered.length === 0}
                    onClick={() => handlePrintBadges(badgesFiltered)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Printer className="w-4 h-4" />
                    បោះពុម្ពទាំងអស់ (A4)
                  </button>
                </div>
              </div>

              {badgesFiltered.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  មិនទាន់មានសមាជិកសម្រាប់បង្កើតផ្លាកឈ្មោះ QR ទេ។ សូមបន្ថែមសមាជិកក្នុងផ្ទាំង «បញ្ជីឈ្មោះ» ជាមុនសិន។
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {badgesFiltered.map((m) => {
                    const selected = selectedBadgeIds.includes(m.id);
                    const headerTone =
                      m.branch === 'ADVISORY'
                        ? 'bg-slate-900'
                        : m.branch === 'YOUTH'
                          ? 'bg-blue-900'
                          : 'bg-teal-800';
                    const branchBanner =
                      m.branch === 'ADVISORY'
                        ? 'គណៈគ្រប់គ្រង និងគ្រូទីប្រឹក្សា'
                        : m.branch === 'YOUTH'
                          ? 'ក្រុមប្រឹក្សាយុវជនកម្ពុជា'
                          : 'ក្រុមប្រឹក្សាកុមារកម្ពុជា';
                    const roleColor =
                      m.branch === 'ADVISORY'
                        ? 'text-slate-900 dark:text-slate-100'
                        : m.branch === 'YOUTH'
                          ? 'text-blue-800 dark:text-blue-400'
                          : 'text-teal-700 dark:text-teal-400';

                    return (
                      <div
                        key={m.id}
                        className={`rounded-xl border overflow-hidden flex flex-col bg-white dark:bg-slate-900 transition-colors ${
                          selected
                            ? 'border-blue-600 ring-2 ring-blue-600/20'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {/* Lanyard Header */}
                        <div className={`${headerTone} text-white px-3 pt-4 pb-2.5 text-center relative`}>
                          <button
                            type="button"
                            onClick={() => toggleBadgeSelect(m.id)}
                            aria-label="ជ្រើសផ្លាកឈ្មោះ"
                            className={`absolute top-2 right-2 w-5 h-5 rounded border flex items-center justify-center ${
                              selected
                                ? 'bg-white text-blue-800 border-white'
                                : 'bg-white/10 border-white/50 text-transparent'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <div className="w-10 h-1.5 rounded-full bg-white/80 mx-auto mb-2" />
                          <div className="text-[10px] opacity-90">{orgInfo.orgName}</div>
                          <div className="font-moul text-[11px] mt-0.5 leading-snug">
                            {branchBanner}
                          </div>
                          <div className="text-[10px] opacity-80">
                            ឆ្នាំសិក្សា {toKhmerAcademicYear(data.academicYear)}
                          </div>
                        </div>

                        {/* Card Body */}
                        <div className="p-3.5 flex-1 flex flex-col items-center text-center">
                          {m.photo ? (
                            <img
                              src={m.photo}
                              alt={m.fullName}
                              className="w-20 h-24 rounded-md object-cover border border-slate-200 dark:border-slate-700"
                            />
                          ) : (
                            <div className="w-20 h-24 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center text-lg font-bold text-slate-500">
                              {m.fullName.slice(0, 2)}
                            </div>
                          )}

                          <div className="font-bold text-sm text-slate-900 dark:text-white mt-2">
                            {m.fullName}
                          </div>
                          <div className={`text-xs font-bold mt-0.5 ${roleColor}`}>{m.role}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {m.className || '-'}
                            {m.sectorId ? ` · ${getSectorName(m.sectorId)}` : ''}
                          </div>

                          {/* QR Block */}
                          <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800 w-full flex items-center gap-2.5 text-left">
                            {badgeQrMap[m.id] ? (
                              <img
                                src={badgeQrMap[m.id]}
                                alt={`QR ${m.memberCode}`}
                                className="w-16 h-16 rounded border border-slate-200 bg-white p-0.5 shrink-0"
                              />
                            ) : (
                              <div className="w-16 h-16 rounded bg-slate-100 dark:bg-slate-800 shrink-0" />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="text-[10px] text-slate-500">លេខសម្គាល់សមាជិក</div>
                              <div className="font-mono font-bold text-xs text-slate-900 dark:text-white">
                                {m.memberCode}
                              </div>
                              <div className="text-[10px] text-slate-500 leading-tight mt-0.5">
                                ស្កែន QR ដើម្បីផ្ទៀងផ្ទាត់តួនាទីផ្លូវការ
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Card Footer Actions */}
                        <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => onPreviewCouncilMember(m.memberCode)}
                            className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline font-medium whitespace-nowrap"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            សាកល្បងស្កែន QR
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePrintBadges([m])}
                            className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 hover:text-slate-950 font-medium whitespace-nowrap"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            បោះពុម្ព
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ==================== TAB 5: 5-TIER ACTION PLANS (ផែនការសកម្មភាព) ==================== */}
          {subTab === 'plans' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              {/* 5-Cadence Segmented Selector */}
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {PLAN_PERIOD_TABS.map((t) => {
                      const active = planPeriod === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setPlanPeriod(t.id);
                            setPlanSubFilter('ALL');
                          }}
                          className={`px-3 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                            active
                              ? 'bg-blue-700 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          {t.shortLabel}{' '}
                          <span className="text-xs opacity-80 tabular-nums">
                            ({toKhmerNum(planPeriodCounts[t.id])})
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleExportPlanExcel}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <Download className="w-4 h-4" />
                      Excel
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        printYouthCouncilPlan(
                          plansFiltered,
                          activePeriodDef.label,
                          orgInfo,
                          data.academicYear
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <Printer className="w-4 h-4" />
                      បោះពុម្ព A4 ផ្តេក
                    </button>
                    <button
                      type="button"
                      onClick={openAddPlan}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-4 h-4" />
                      បន្ថែមសកម្មភាព
                    </button>
                  </div>
                </div>

                {/* Filters + Progress Summary */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-[180px]">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={planSearch}
                        onChange={(e) => setPlanSearch(e.target.value)}
                        placeholder="ស្វែងរកសកម្មភាព..."
                        className="pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                      />
                    </div>
                    <select
                      value={planSubFilter}
                      onChange={(e) => setPlanSubFilter(e.target.value)}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                    >
                      <option value="ALL">ដំណាក់កាលទាំងអស់</option>
                      {activePeriodDef.subPeriodOptions.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                    <select
                      value={planSectorFilter}
                      onChange={(e) => setPlanSectorFilter(e.target.value)}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                    >
                      <option value="ALL">ផ្នែកទាំងអស់</option>
                      {MOEYS_COUNCIL_SECTORS.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.code}៖ {s.shortName}
                        </option>
                      ))}
                    </select>
                    <select
                      value={planStatusFilter}
                      onChange={(e) => setPlanStatusFilter(e.target.value)}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                    >
                      <option value="ALL">ស្ថានភាពទាំងអស់</option>
                      {PLAN_STATUS_LIST.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                    សរុប <b className="text-slate-900 dark:text-white">{toKhmerNum(plansFiltered.length)}</b> ·
                    កំពុងអនុវត្ត <b className="text-amber-700 dark:text-amber-400">{toKhmerNum(planInProgressCount)}</b> ·
                    សម្រេចបាន <b className="text-emerald-700 dark:text-emerald-400">{toKhmerNum(planDoneCount)}</b>
                  </div>
                </div>
              </div>

              {/* Action Plan Table */}
              {plansFiltered.length === 0 ? (
                <div className="p-10 text-center">
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    មិនទាន់មានសកម្មភាពក្នុង «{activePeriodDef.label}» ត្រូវតាមតម្រងទេ។
                  </p>
                  <button
                    type="button"
                    onClick={openAddPlan}
                    className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 text-white text-sm font-medium"
                  >
                    <Plus className="w-4 h-4" /> បន្ថែមសកម្មភាពថ្មី
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                        <th className="py-2.5 px-3 text-center w-10">ល.រ</th>
                        <th className="py-2.5 px-3 w-36">ដំណាក់កាល / ម៉ោង</th>
                        <th className="py-2.5 px-3">សកម្មភាពគោល</th>
                        <th className="py-2.5 px-3">ផ្នែក & សាខា</th>
                        <th className="py-2.5 px-3">អ្នកទទួលខុសត្រូវ</th>
                        <th className="py-2.5 px-3">លទ្ធផលរំពឹងទុក</th>
                        <th className="py-2.5 px-3 text-center w-32">ស្ថានភាព</th>
                        <th className="py-2.5 px-3 text-right w-20">កែ/លុប</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {plansFiltered.map((p, idx) => {
                        const statusColor =
                          p.status === 'សម្រេចបាន'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : p.status === 'កំពុងអនុវត្ត'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400';
                        return (
                          <tr
                            key={p.id}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 align-top"
                          >
                            <td className="py-2.5 px-3 text-center text-slate-500 tabular-nums">
                              {toKhmerNum(idx + 1)}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="font-semibold text-slate-900 dark:text-white text-xs">
                                {p.subPeriod}
                              </div>
                              {p.dateRange && (
                                <div className="text-[11px] text-slate-500 mt-0.5">{p.dateRange}</div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 min-w-[220px]">
                              <div className="font-semibold text-slate-900 dark:text-white leading-snug">
                                {p.title}
                              </div>
                              {p.resources && (
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  ធនធាន៖ {p.resources}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-xs whitespace-nowrap">
                              <div className="text-slate-800 dark:text-slate-200 font-medium">
                                {p.sectorId ? getSectorName(p.sectorId) : 'រួមទាំង ៨ ផ្នែក'}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {getBranchShortLabel(p.branch)}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-xs text-slate-700 dark:text-slate-300">
                              {p.responsible || '-'}
                            </td>
                            <td className="py-2.5 px-3 text-xs text-slate-600 dark:text-slate-400 min-w-[180px]">
                              {p.expectedOutput || '-'}
                            </td>
                            <td className="py-2.5 px-3 text-center whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => handleCyclePlanStatus(p)}
                                title="ចុចដើម្បីប្ដូរស្ថានភាព"
                                className={`inline-flex items-center gap-1 text-xs font-semibold hover:underline ${statusColor}`}
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {p.status}
                              </button>
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditPlan(p)}
                                  className="p-1.5 rounded-md text-slate-500 hover:text-blue-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeletePlan(p)}
                                  className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* ==================== TAB 6: LEADERBOARD (តារាងពិន្ទុ) ==================== */}
          {subTab === 'leaderboard' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {/* Leaderboard Header & Controls */}
                <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Trophy className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">
                        តារាងពិន្ទុសកម្មភាពសិស្សឆ្នើម (Leaderboard)
                      </h2>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      គណនាស្វ័យប្រវត្តិពីទិន្នន័យពិតក្នុងប្រព័ន្ធ៖ ក្រុមប្រឹក្សាកុមារ-យុវជន · ក្រុមប្រឹក្សាថ្នាក់ (១៥+៥) · អំពើល្អ · បណ្ណាល័យ
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={leaderboardRefreshing}
                      onClick={() => void fetchYouthCouncilData(false)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
                    >
                      <RefreshCw className={`w-4 h-4 ${leaderboardRefreshing ? 'animate-spin' : ''}`} />
                      ធ្វើបច្ចុប្បន្នភាព
                    </button>
                    <button
                      type="button"
                      disabled={leaderboardFiltered.length === 0}
                      onClick={handleExportLeaderboardExcel}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50 whitespace-nowrap"
                    >
                      <Download className="w-4 h-4" />
                      ទាញយក Excel
                    </button>
                  </div>
                </div>

                {/* Inline Summary Strip */}
                <div className="px-4 py-3 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">សិស្សមានពិន្ទុសកម្មភាព</div>
                    <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                      {toKhmerNum(leaderboardSummary.totalStudents)} នាក់
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">ចំនួនសកម្មភាពសរុប</div>
                    <div className="text-lg font-bold text-blue-700 dark:text-blue-400 tabular-nums">
                      {toKhmerNum(leaderboardSummary.totalActivities)} លើក
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">ពិន្ទុសរុបរួម</div>
                    <div className="text-lg font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {toKhmerNum(leaderboardSummary.totalPoints)} ពិន្ទុ
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">សិស្សនាំមុខលេខ ១</div>
                    <div className="text-sm sm:text-base font-bold text-amber-700 dark:text-amber-400 truncate">
                      {leaderboardSummary.topStudent
                        ? `${leaderboardSummary.topStudent.studentName} (${toKhmerNum(leaderboardSummary.topStudent.totalPoints)} ពិន្ទុ)`
                        : '-'}
                    </div>
                  </div>
                </div>

                {/* Filters Bar */}
                <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'ALL', label: 'គ្រប់សាខា' },
                        { id: 'YOUTH', label: 'ក្រុមប្រឹក្សាយុវជន (១០–១២)' },
                        { id: 'CHILDREN', label: 'ក្រុមប្រឹក្សាកុមារ (៧–៩)' },
                      ] as const
                    ).map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setLbBranch(b.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                          lbBranch === b.id
                            ? 'bg-blue-700 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 flex-1 sm:flex-initial justify-end">
                    <div className="relative min-w-[200px] flex-1 sm:flex-initial">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={lbSearch}
                        onChange={(e) => setLbSearch(e.target.value)}
                        placeholder="ស្វែងរកឈ្មោះសិស្ស ឬថ្នាក់..."
                        className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                      />
                    </div>
                    <select
                      value={lbClassFilter}
                      onChange={(e) => setLbClassFilter(e.target.value)}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                    >
                      <option value="ALL">ថ្នាក់ទាំងអស់</option>
                      {leaderboardClasses.map((c) => (
                        <option key={c} value={c}>
                          ថ្នាក់ {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Top 3 Honor Podium */}
                {leaderboardFiltered.length > 0 && (
                  <div className="p-4 border-b border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-3 bg-slate-50/40 dark:bg-slate-900">
                    {leaderboardFiltered.slice(0, 3).map((item, idx) => {
                      const rankTitle =
                        idx === 0
                          ? 'ចំណាត់ថ្នាក់លេខ ១'
                          : idx === 1
                            ? 'ចំណាត់ថ្នាក់លេខ ២'
                            : 'ចំណាត់ថ្នាក់លេខ ៣';
                      const rankAccent =
                        idx === 0
                          ? 'text-amber-700 dark:text-amber-400 border-amber-300/80 dark:border-amber-700/60'
                          : idx === 1
                            ? 'text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                            : 'text-orange-700 dark:text-orange-400 border-orange-200 dark:border-orange-800/60';
                      return (
                        <div
                          key={item.key}
                          className={`rounded-xl border bg-white dark:bg-slate-800/60 p-4 flex flex-col justify-between gap-3 ${rankAccent}`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              {item.photo ? (
                                <img
                                  src={item.photo}
                                  alt={item.studentName}
                                  className="w-11 h-11 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                                />
                              ) : (
                                <div className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-sm font-bold text-slate-700 dark:text-slate-200 shrink-0">
                                  {item.studentName.slice(0, 2)}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="text-[11px] font-bold uppercase tracking-wide flex items-center gap-1">
                                  <Award className="w-3.5 h-3.5 shrink-0" />
                                  {rankTitle}
                                </div>
                                <div className="text-sm font-bold text-slate-900 dark:text-white truncate mt-0.5">
                                  {item.studentName}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                  ថ្នាក់ {item.className || '-'} ·{' '}
                                  {item.branch === 'CHILDREN' ? 'កុមារ' : 'យុវជន'}
                                  {item.councilRole ? ` · ${item.councilRole}` : ''}
                                </div>
                              </div>
                            </div>

                            <div className="text-right shrink-0">
                              <div className="text-xl font-extrabold tabular-nums text-slate-900 dark:text-white leading-none">
                                {toKhmerNum(item.totalPoints)}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                                ពិន្ទុ ({toKhmerNum(item.activitiesCount)} សកម្មភាព)
                              </div>
                            </div>
                          </div>

                          <div className="pt-2 border-t border-slate-100 dark:border-slate-700/60 grid grid-cols-4 gap-2 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                            <div>
                              <span className="text-slate-400 block">ក្រុមប្រឹក្សា</span>
                              <span className="font-semibold">{toKhmerNum(item.councilPoints)}</span>
                            </div>
                            <div>
                              <span className="text-slate-400 block">១៥+៥ ថ្នាក់</span>
                              <span className="font-semibold">{toKhmerNum(item.classCouncilPoints)}</span>
                            </div>
                            <div>
                              <span className="text-slate-400 block">អំពើល្អ</span>
                              <span className="font-semibold">{toKhmerNum(item.meritPoints)}</span>
                            </div>
                            <div>
                              <span className="text-slate-400 block">បណ្ណាល័យ</span>
                              <span className="font-semibold">{toKhmerNum(item.libraryPoints)}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Full Leaderboard Table */}
                {leaderboardFiltered.length === 0 ? (
                  <div className="p-10 text-center space-y-2">
                    <Trophy className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      មិនទាន់មានទិន្នន័យសកម្មភាពសិស្សសម្រាប់បង្ហាញក្នុងតារាងពិន្ទុទេ
                    </p>
                    <p className="text-xs text-slate-500 max-w-lg mx-auto leading-relaxed">
                      ពិន្ទុត្រូវបានគណនាដោយស្វ័យប្រវត្តិពីទិន្នន័យពិតក្នុងប្រព័ន្ធ (សមាជិក/ផែនការក្រុមប្រឹក្សាកុមារ-យុវជន, ក្រុមប្រឹក្សាថ្នាក់ ១៥+៥, កំណត់ត្រាអំពើល្អ និងការចូលអាន/ខ្ចីសៀវភៅបណ្ណាល័យ)។
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                          <th className="py-2.5 px-3 text-center w-14">ចំណាត់ថ្នាក់</th>
                          <th className="py-2.5 px-3">គោត្តនាម-នាម / តួនាទី</th>
                          <th className="py-2.5 px-3">ថ្នាក់ / សាខា</th>
                          <th className="py-2.5 px-3 text-right">ក្រុមប្រឹក្សា-ផែនការ</th>
                          <th className="py-2.5 px-3 text-right">១៥+៥ ថ្នាក់</th>
                          <th className="py-2.5 px-3 text-right">អំពើល្អ</th>
                          <th className="py-2.5 px-3 text-right">បណ្ណាល័យ</th>
                          <th className="py-2.5 px-3 text-right">សកម្មភាព</th>
                          <th className="py-2.5 px-3 text-right min-w-[140px]">ពិន្ទុសរុប</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {leaderboardFiltered.map((item, idx) => {
                          const pct = Math.max(
                            6,
                            Math.round((item.totalPoints / leaderboardSummary.maxScore) * 100)
                          );
                          return (
                            <tr
                              key={item.key}
                              className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                            >
                              <td className="py-2.5 px-3 text-center tabular-nums font-bold">
                                <span
                                  className={
                                    idx === 0
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : idx === 1
                                        ? 'text-slate-700 dark:text-slate-200'
                                        : idx === 2
                                          ? 'text-orange-700 dark:text-orange-400'
                                          : 'text-slate-500'
                                  }
                                >
                                  #{toKhmerNum(idx + 1)}
                                </span>
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-2.5">
                                  {item.photo ? (
                                    <img
                                      src={item.photo}
                                      alt={item.studentName}
                                      className="w-8 h-8 rounded-md object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                                    />
                                  ) : (
                                    <div className="w-8 h-8 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-xs font-bold text-slate-600 dark:text-slate-300 shrink-0">
                                      {item.studentName.slice(0, 2)}
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <div className="font-semibold text-slate-900 dark:text-white truncate">
                                      {item.studentName}
                                    </div>
                                    <div className="text-[11px] text-slate-500 truncate">
                                      {item.councilRole || 'សិស្សចូលរួមសកម្មភាព'}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap text-xs">
                                <div className="font-semibold text-slate-800 dark:text-slate-200">
                                  {item.className || '-'}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {item.branch === 'CHILDREN'
                                    ? 'ក្រុមប្រឹក្សាកុមារ (៧–៩)'
                                    : 'ក្រុមប្រឹក្សាយុវជន (១០–១២)'}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums text-xs">
                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                  {toKhmerNum(item.councilPoints)}
                                </span>
                                {item.planActivities > 0 && (
                                  <div className="text-[11px] text-slate-400">
                                    ({toKhmerNum(item.planActivities)} ផែនការ)
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums text-xs">
                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                  {toKhmerNum(item.classCouncilPoints)}
                                </span>
                                {item.classCouncilCount > 0 && (
                                  <div className="text-[11px] text-slate-400">
                                    ({toKhmerNum(item.classCouncilCount)} មុខងារ)
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums text-xs">
                                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                  {toKhmerNum(item.meritPoints)}
                                </span>
                                {item.meritCount > 0 && (
                                  <div className="text-[11px] text-slate-400">
                                    ({toKhmerNum(item.meritCount)} លើក)
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums text-xs">
                                <span className="font-semibold text-blue-700 dark:text-blue-400">
                                  {toKhmerNum(item.libraryPoints)}
                                </span>
                                {(item.libraryVisits > 0 || item.libraryBookTxns > 0) && (
                                  <div className="text-[11px] text-slate-400">
                                    ({toKhmerNum(item.libraryVisits)} អាន · {toKhmerNum(item.libraryBookTxns)} ខ្ចី)
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums font-medium text-slate-700 dark:text-slate-300">
                                {toKhmerNum(item.activitiesCount)}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <div className="flex flex-col items-end gap-1">
                                  <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                                    {toKhmerNum(item.totalPoints)} ពិន្ទុ
                                  </span>
                                  <div className="w-24 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                    <div
                                      className="h-full bg-blue-600 dark:bg-blue-500"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Scoring Formula Legend */}
                <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/50 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 flex flex-wrap gap-x-5 gap-y-1">
                  <span>
                    <strong className="text-slate-800 dark:text-slate-200">គោលការណ៍គណនាពិន្ទុ៖</strong>
                  </span>
                  <span>ក្រុមប្រឹក្សាសាលា (ប្រធាន ១៥ · អនុ ១២ · សមាជិក ១០)</span>
                  <span>ផែនការសកម្មភាព (សម្រេច +១០ · កំពុងអនុវត្ត +៥)</span>
                  <span>ក្រុមប្រឹក្សាថ្នាក់ ១៥+៥ (+៣ ដល់ +១០)</span>
                  <span>អំពើល្អ (តាមពិន្ទុជាក់ស្តែង)</span>
                  <span>បណ្ណាល័យ (ចូលអាន +៣ · ខ្ចី-សង +២)</span>
                </div>
              </div>
            </div>
          )}
        </>
      )}
        </>
      )}

      {/* ==================== MODAL: ADD / EDIT MEMBER ==================== */}
      {memberModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl w-full max-w-xl shadow-xl overflow-hidden my-4">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingMemberId ? 'កែប្រែព័ត៌មានសមាជិក' : 'បន្ថែមសមាជិកក្រុមប្រឹក្សាកុមារ-យុវជន'}
              </h3>
              <button
                type="button"
                onClick={() => setMemberModalOpen(false)}
                className="p-1 rounded text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveMember} className="p-5 space-y-3.5 max-h-[82vh] overflow-y-auto">
              {/* Source selector + Quick Search from existing school database */}
              <div className="space-y-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-600 dark:text-slate-400">
                    ប្រភពទិន្នន័យ៖
                  </span>
                  {(
                    [
                      { id: 'STUDENT', label: 'ជ្រើសពីបញ្ជីសិស្សសាលា' },
                      { id: 'STAFF', label: 'ជ្រើសពីបញ្ជីបុគ្គលិក/គ្រូ' },
                      { id: 'MANUAL', label: 'បញ្ចូលដោយផ្ទាល់' },
                    ] as const
                  ).map((src) => (
                    <button
                      key={src.id}
                      type="button"
                      onClick={() => {
                        setMemberForm((prev) => ({
                          ...prev,
                          sourceType: src.id,
                          branch: src.id === 'STAFF' ? 'ADVISORY' : prev.branch === 'ADVISORY' ? 'YOUTH' : prev.branch,
                          role: src.id === 'STAFF' ? 'គ្រូទទួលបន្ទុកកុមារ' : prev.role,
                        }));
                        setPickerSearch('');
                      }}
                      className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
                        memberForm.sourceType === src.id
                          ? 'bg-blue-700 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {src.label}
                    </button>
                  ))}
                </div>

                {memberForm.sourceType !== 'MANUAL' && (
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={pickerSearch}
                      onChange={(e) => setPickerSearch(e.target.value)}
                      placeholder={
                        memberForm.sourceType === 'STAFF'
                          ? 'វាយឈ្មោះគ្រូ ឬបុគ្គលិកដើម្បីជ្រើសរើស...'
                          : 'វាយឈ្មោះសិស្ស ឬថ្នាក់ (ឧ. 10A) ដើម្បីជ្រើសរើស...'
                      }
                      className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                    />
                    {pickerCandidates.length > 0 && (
                      <div className="mt-1 border border-slate-200 dark:border-slate-700 rounded-lg divide-y divide-slate-100 dark:divide-slate-800 max-h-44 overflow-y-auto bg-white dark:bg-slate-900">
                        {pickerCandidates.map((cand) => {
                          if ('studentName' in cand) {
                            return (
                              <button
                                key={cand.id}
                                type="button"
                                onClick={() => {
                                  setMemberForm((prev) => ({
                                    ...prev,
                                    sourceId: cand.id,
                                    fullName: cand.studentName,
                                    gender: cand.gender || 'ប្រុស',
                                    className: cand.className,
                                    branch: inferBranchFromClass(cand.className),
                                    phone: cand.phone || '',
                                    photo: cand.photo || prev.photo,
                                  }));
                                  setPickerSearch('');
                                }}
                                className="w-full px-3 py-2 text-left text-xs hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between"
                              >
                                <span className="font-semibold text-slate-900 dark:text-white">
                                  {cand.studentName} ({cand.gender})
                                </span>
                                <span className="text-slate-500">ថ្នាក់ {cand.className}</span>
                              </button>
                            );
                          }
                          return (
                            <button
                              key={cand.id}
                              type="button"
                              onClick={() => {
                                setMemberForm((prev) => ({
                                  ...prev,
                                  sourceId: cand.id,
                                  fullName: cand.nameKh,
                                  gender: cand.gender || 'ប្រុស',
                                  className: cand.duty || 'គ្រូបង្រៀន',
                                  branch: 'ADVISORY',
                                  roleTier: 'ADVISORY',
                                  role: /នាយករង/.test(cand.duty || '')
                                    ? 'នាយករង'
                                    : /នាយក/.test(cand.duty || '')
                                      ? 'នាយក'
                                      : /បច្ចេកទេស/.test(cand.duty || '')
                                        ? 'ប្រធានក្រុមបច្ចេកទេស'
                                        : 'គ្រូទទួលបន្ទុកកុមារ',
                                  sectorId: 0,
                                  phone: cand.phone || '',
                                  photo: cand.photo || prev.photo,
                                }));
                                setPickerSearch('');
                              }}
                              className="w-full px-3 py-2 text-left text-xs hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between"
                            >
                              <span className="font-semibold text-slate-900 dark:text-white">
                                {cand.nameKh}
                              </span>
                              <span className="text-slate-500">{cand.duty}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    គោត្តនាម-នាម *
                  </label>
                  <input
                    type="text"
                    required
                    value={memberForm.fullName}
                    onChange={(e) => setMemberForm((prev) => ({ ...prev, fullName: e.target.value }))}
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    លេខកូដសមាជិក (QR ID)
                  </label>
                  <input
                    type="text"
                    value={memberForm.memberCode}
                    onChange={(e) =>
                      setMemberForm((prev) => ({ ...prev, memberCode: e.target.value }))
                    }
                    className="w-full px-3 py-1.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ភេទ
                  </label>
                  <select
                    value={memberForm.gender}
                    onChange={(e) => setMemberForm((prev) => ({ ...prev, gender: e.target.value }))}
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    <option value="ប្រុស">ប្រុស</option>
                    <option value="ស្រី">ស្រី</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ថ្នាក់ / មុខងារ
                  </label>
                  <input
                    type="text"
                    value={memberForm.className}
                    onChange={(e) =>
                      setMemberForm((prev) => ({ ...prev, className: e.target.value }))
                    }
                    placeholder="ឧ. 11A ឬ គ្រូទីប្រឹក្សា"
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    សាខាក្រុមប្រឹក្សា
                  </label>
                  <select
                    value={memberForm.branch}
                    onChange={(e) =>
                      setMemberForm((prev) => ({
                        ...prev,
                        branch: e.target.value as YouthCouncilBranch,
                      }))
                    }
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    {COUNCIL_BRANCHES.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ថ្នាក់តួនាទី (ប្រធាន · អនុប្រធាន · សមាជិក)
                  </label>
                  <select
                    value={resolveMemberRoleTier(memberForm)}
                    onChange={(e) => {
                      const nextTier = e.target.value as YouthCouncilRoleTier;
                      setMemberForm((prev) => ({
                        ...prev,
                        roleTier: nextTier,
                        role: defaultRoleForTier(nextTier),
                        branch: nextTier === 'ADVISORY' ? 'ADVISORY' : prev.branch === 'ADVISORY' ? 'YOUTH' : prev.branch,
                        sectorId: nextTier === 'MEMBER' ? prev.sectorId : 0,
                      }));
                    }}
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    {ROLE_TIERS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    តួនាទីលម្អិតក្នុងក្រុមប្រឹក្សា
                  </label>
                  <select
                    value={memberForm.role}
                    onChange={(e) => {
                      const nextRole = e.target.value;
                      const matched = COUNCIL_ROLES.find((r) => r.value === nextRole);
                      setMemberForm((prev) => ({
                        ...prev,
                        role: nextRole,
                        roleTier: matched?.tier || prev.roleTier,
                      }));
                    }}
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    {COUNCIL_ROLES.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.value}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ផ្នែកជំនាញ (៨ ផ្នែក MoEYS)
                  </label>
                  <select
                    value={memberForm.sectorId}
                    onChange={(e) =>
                      setMemberForm((prev) => ({ ...prev, sectorId: Number(e.target.value) }))
                    }
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    <option value={0}>គណៈកម្មាធិការប្រតិបត្តិ / គ្រូទីប្រឹក្សា (មិនចំណុះផ្នែក)</option>
                    {MOEYS_COUNCIL_SECTORS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code}៖ {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2 p-2.5 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={memberForm.includeInDirective !== false}
                      onChange={(e) =>
                        setMemberForm((prev) => ({
                          ...prev,
                          includeInDirective: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 text-blue-700"
                    />
                    ភ្ជាប់ឈ្មោះសមាជិកចូលឯកសារ PDF លិខិតបង្គាប់ការដោយស្វ័យប្រវត្តិ
                  </label>
                  <select
                    disabled={memberForm.includeInDirective === false}
                    value={memberForm.linkedDirectiveId || ''}
                    onChange={(e) =>
                      setMemberForm((prev) => ({ ...prev, linkedDirectiveId: e.target.value }))
                    }
                    className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 disabled:opacity-50"
                  >
                    <option value="">ភ្ជាប់ដោយស្វ័យប្រវត្តិតាមសាខា</option>
                    {data.directives.map((d) => (
                      <option key={d.id} value={d.id}>
                        លិខិតលេខ {d.docNumber} ({d.academicYear})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    លេខទូរស័ព្ទ
                  </label>
                  <input
                    type="text"
                    value={memberForm.phone || ''}
                    onChange={(e) => setMemberForm((prev) => ({ ...prev, phone: e.target.value }))}
                    placeholder="012 345 678"
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    រូបថត (សម្រាប់ផ្លាកឈ្មោះ QR)
                  </label>
                  <div className="flex items-center gap-2">
                    {memberForm.photo && (
                      <img
                        src={memberForm.photo}
                        alt=""
                        className="w-9 h-10 rounded object-cover border border-slate-300 shrink-0"
                      />
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      className="text-xs text-slate-600 dark:text-slate-300 w-full"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMemberModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                >
                  បោះបង់
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
                >
                  {editingMemberId ? 'រក្សាទុកការកែប្រែ' : 'បន្ថែមចូលបញ្ជី'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: ADD / EDIT ACTION PLAN ==================== */}
      {planModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl w-full max-w-xl shadow-xl overflow-hidden my-4">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingPlanId ? 'កែប្រែផែនការសកម្មភាព' : `បន្ថែមសកម្មភាព (${activePeriodDef.label})`}
              </h3>
              <button
                type="button"
                onClick={() => setPlanModalOpen(false)}
                className="p-1 rounded text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePlan} className="p-5 space-y-3 max-h-[82vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    កម្រិតផែនការ
                  </label>
                  <select
                    value={planForm.periodType}
                    onChange={(e) => {
                      const nextP = e.target.value as YouthCouncilPlanPeriod;
                      const def = PLAN_PERIOD_TABS.find((t) => t.id === nextP);
                      setPlanForm((prev) => ({
                        ...prev,
                        periodType: nextP,
                        subPeriod: def?.subPeriodOptions[0] || '',
                      }));
                    }}
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    {PLAN_PERIOD_TABS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ដំណាក់កាល / ថ្ងៃ
                  </label>
                  <select
                    value={planForm.subPeriod}
                    onChange={(e) => setPlanForm((prev) => ({ ...prev, subPeriod: e.target.value }))}
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    {(
                      PLAN_PERIOD_TABS.find((t) => t.id === planForm.periodType)?.subPeriodOptions ||
                      []
                    ).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    សកម្មភាពគោល *
                  </label>
                  <input
                    type="text"
                    required
                    value={planForm.title}
                    onChange={(e) => setPlanForm((prev) => ({ ...prev, title: e.target.value }))}
                    placeholder="ឧ. រៀបចំយុទ្ធនាការដាំកូនឈើ និងសម្អាតបរិស្ថានសាលា"
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    កាលបរិច្ឆេទ / ម៉ោងអនុវត្ត
                  </label>
                  <input
                    type="text"
                    value={planForm.dateRange || ''}
                    onChange={(e) => setPlanForm((prev) => ({ ...prev, dateRange: e.target.value }))}
                    placeholder="ឧ. វិច្ឆិកា – មករា ឬ ០៦:៤០–០៧:១៥"
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    សាខាអនុវត្ត
                  </label>
                  <select
                    value={planForm.branch}
                    onChange={(e) =>
                      setPlanForm((prev) => ({
                        ...prev,
                        branch: e.target.value as 'ALL' | 'CHILDREN' | 'YOUTH',
                      }))
                    }
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    <option value="ALL">រួមទាំងសាលា (កុមារ + យុវជន)</option>
                    <option value="YOUTH">ក្រុមប្រឹក្សាយុវជន (១០–១២)</option>
                    <option value="CHILDREN">ក្រុមប្រឹក្សាកុមារ (៧–៩)</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ផ្នែកជំនាញទទួលបន្ទុក
                  </label>
                  <select
                    value={planForm.sectorId}
                    onChange={(e) =>
                      setPlanForm((prev) => ({ ...prev, sectorId: Number(e.target.value) }))
                    }
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    <option value={0}>រួមទាំង ៨ ផ្នែក</option>
                    {MOEYS_COUNCIL_SECTORS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code}៖ {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    អ្នកទទួលខុសត្រូវ
                  </label>
                  <input
                    type="text"
                    value={planForm.responsible}
                    onChange={(e) =>
                      setPlanForm((prev) => ({ ...prev, responsible: e.target.value }))
                    }
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ស្ថានភាពអនុវត្ត
                  </label>
                  <select
                    value={planForm.status}
                    onChange={(e) =>
                      setPlanForm((prev) => ({
                        ...prev,
                        status: e.target.value as YouthCouncilPlanItem['status'],
                      }))
                    }
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    {PLAN_STATUS_LIST.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    លទ្ធផលរំពឹងទុក (KPI)
                  </label>
                  <textarea
                    rows={2}
                    value={planForm.expectedOutput}
                    onChange={(e) =>
                      setPlanForm((prev) => ({ ...prev, expectedOutput: e.target.value }))
                    }
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ធនធាន / ថវិកា / សម្ភារៈ
                  </label>
                  <input
                    type="text"
                    value={planForm.resources}
                    onChange={(e) => setPlanForm((prev) => ({ ...prev, resources: e.target.value }))}
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPlanModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                >
                  បោះបង់
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
                >
                  {editingPlanId ? 'រក្សាទុកការកែប្រែ' : 'បន្ថែមសកម្មភាព'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
