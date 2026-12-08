import QRCode from 'qrcode';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import type {
  OrgInfo,
  YouthCouncilBranch,
  YouthCouncilDirective,
  YouthCouncilMember,
  YouthCouncilPlanItem,
  YouthCouncilPlanPeriod,
  YouthCouncilRoleTier,
} from '../types';
import { toKhmerNum } from '../utils/khmer';
import { toKhmerAcademicYear } from '../utils/academicYear';
import {
  rewriteExternalImagesToProxy,
  triggerSafeBlobDownload,
  waitForImagesAndPrewarmProxies,
} from '../utils/export';

export interface CouncilSectorDef {
  id: number;
  code: string;
  shortName: string;
  name: string;
  duties: string;
}

export interface OfficialChartColumnDef {
  id: string;
  sectorId: number;
  titleLines: string[];
  youthTitleLines?: string[];
}

export const OFFICIAL_CHART_COLUMNS: OfficialChartColumnDef[] = [
  {
    id: 'discipline',
    sectorId: 1,
    titleLines: ['ផ្នែកវិន័យ និង', 'ចលនាកុមារ ៣ល្អ'],
    youthTitleLines: ['ផ្នែកវិន័យ និង', 'ចលនាយុវជន ៣ល្អ'],
  },
  {
    id: 'study',
    sectorId: 2,
    titleLines: ['ផ្នែកការសិក្សា', 'និងបណ្ណាល័យ'],
  },
  {
    id: 'relief',
    sectorId: 3,
    titleLines: ['ផ្នែកសង្គ្រោះ', 'និងជួយសង្គម'],
  },
  {
    id: 'media',
    sectorId: 5,
    titleLines: ['ផ្នែក', 'ផ្សព្វផ្សាយ'],
  },
  {
    id: 'arts',
    sectorId: 6,
    titleLines: ['ផ្នែកសិល្បៈ', 'និង', 'កីឡាវប្បធម៌'],
  },
  {
    id: 'health',
    sectorId: 7,
    titleLines: ['ផ្នែកសុខភាព', 'អនាម័យ', 'បរិស្ថាន', 'បំណិនជីវិត'],
  },
];

export function splitVicePresidents(vicePresidents: YouthCouncilMember[]): {
  vp1: YouthCouncilMember[];
  vp2: YouthCouncilMember[];
} {
  const vp1 = vicePresidents.filter((m) => /១|1/.test(m.role));
  const vp2 = vicePresidents.filter((m) => /២|2/.test(m.role) && !/១|1/.test(m.role));
  const rest = vicePresidents.filter((m) => !/១|1|២|2/.test(m.role));
  rest.forEach((m) => {
    if (vp1.length <= vp2.length) vp1.push(m);
    else vp2.push(m);
  });
  return { vp1, vp2 };
}

export const MOEYS_COUNCIL_SECTORS: CouncilSectorDef[] = [
  {
    id: 1,
    code: 'ផ្នែកទី ១',
    shortName: 'វិន័យ និងកុមារបីល្អ',
    name: 'ផ្នែកវិន័យ សណ្តាប់ធ្នាប់ និងចលនាកុមារបីល្អ',
    duties:
      'តាមដានវិន័យ ឯកសណ្ឋាន ការគោរពទង់ជាតិ សណ្តាប់ធ្នាប់ខ្លោងទ្វារសាលា និងជំរុញចលនា «កូនល្អ សិស្សល្អ មិត្តល្អ»។',
  },
  {
    id: 2,
    code: 'ផ្នែកទី ២',
    shortName: 'សិក្សា និងបណ្ណាល័យ',
    name: 'ផ្នែកសិក្សា និងបណ្ណាល័យ',
    duties:
      'ជំរុញចលនាអំណាន ជួយរៀបចំសណ្តាប់ធ្នាប់បណ្ណាល័យ ដឹកនាំការប្រកួតសំណួរ-ចម្លើយ និងលើកទឹកចិត្តការសិក្សា។',
  },
  {
    id: 3,
    code: 'ផ្នែកទី ៣',
    shortName: 'សង្គ្រោះ និងជួយសង្គម',
    name: 'ផ្នែកសង្គ្រោះ និងជួយសង្គម',
    duties:
      'ជួយសង្គ្រោះបឋម កៀរគរមូលនិធិមនុស្សធម៌ សួរសុខទុក្ខសិស្សមានជំងឺ ឬគ្រួសារជួបការលំបាក និងការងារសង្គម។',
  },
  {
    id: 4,
    code: 'ផ្នែកទី ៤',
    shortName: 'រដ្ឋបាល និងហិរញ្ញវត្ថុ',
    name: 'ផ្នែករដ្ឋបាល និងហិរញ្ញវត្ថុ',
    duties:
      'កត់ត្រាកំណត់ហេតុប្រជុំ គ្រប់គ្រងឯកសារ បញ្ជីសមាជិក និងកត់ត្រាចំណូល-ចំណាយមូលនិធិក្រុមប្រឹក្សាដោយតម្លាភាព។',
  },
  {
    id: 5,
    code: 'ផ្នែកទី ៥',
    shortName: 'ផ្សព្វផ្សាយ',
    name: 'ផ្នែកផ្សព្វផ្សាយ',
    duties:
      'ផ្សព្វផ្សាយព័ត៌មានសាលា ខ្លឹមសារអប់រំ ការបង្ការគ្រឿងញៀន សុវត្ថិភាពចរាចរណ៍ និងស្នាដៃសិស្សលើក្ដារព័ត៌មាន។',
  },
  {
    id: 6,
    code: 'ផ្នែកទី ៦',
    shortName: 'សិល្បៈ កីឡា និងវប្បធម៌',
    name: 'ផ្នែកសិល្បៈ កីឡា និងវប្បធម៌',
    duties:
      'រៀបចំសកម្មភាពសិល្បៈ ល្ខោនអប់រំ ល្បែងប្រជាប្រិយ និងការប្រកួតកីឡាសិស្សក្នុងពិធីបុណ្យជាតិ និងសាលា។',
  },
  {
    id: 7,
    code: 'ផ្នែកទី ៧',
    shortName: 'សុខភាព អនាម័យ និងបរិស្ថាន',
    name: 'ផ្នែកសុខភាព អនាម័យ បរិស្ថាន និងបំណិនជីវិត',
    duties:
      'ដឹកនាំសកម្មភាពសម្អាតទីធ្លា បន្ទប់រៀន ដាំកូនឈើ សួនជីវៈចម្រុះ ញែកសំរាម និងអនុវត្តបំណិនជីវិតមូលដ្ឋាន។',
  },
  {
    id: 8,
    code: 'ផ្នែកទី ៨',
    shortName: 'ក្លឹបសិក្សាតាមភូមិ-សហគមន៍',
    name: 'ផ្នែកក្លឹបសិក្សាតាមផ្ទះ ភូមិ និងសហគមន៍',
    duties:
      'សម្របសម្រួលក្រុមមិត្តជួយមិត្តតាមភូមិ ជួយសិស្សរៀនយឺត និងតាមដានសិស្សប្រឈមបោះបង់ការសិក្សា។',
  },
];

export const ADVISORY_BOARD_ROLES = [
  'នាយក/នាយករង',
  'គ្រូទទួលបន្ទុកកុមារ',
  'ប្រធានក្រុមបច្ចេកទេស',
  'គ្រូ(សកម្មជនសិទ្ធិកុមារ)',
  'តំណាងសហគមន៍',
] as const;

export function matchAdvisoryBoardRole(
  member: Pick<YouthCouncilMember, 'role' | 'className'>
): (typeof ADVISORY_BOARD_ROLES)[number] | null {
  const role = String(member.role || '').trim();
  const duty = String(member.className || '').trim();
  if (
    role === 'នាយក/នាយករង' ||
    role === 'នាយក' ||
    role === 'នាយករង' ||
    role === 'ប្រធានកិត្តិយស' ||
    role === 'អនុប្រធានកិត្តិយស'
  ) {
    return 'នាយក/នាយករង';
  }
  if (role === 'គ្រូទទួលបន្ទុកកុមារ' || role === 'គ្រូទីប្រឹក្សា') {
    return 'គ្រូទទួលបន្ទុកកុមារ';
  }
  if (role === 'ប្រធានក្រុមបច្ចេកទេស') {
    return 'ប្រធានក្រុមបច្ចេកទេស';
  }
  if (role === 'គ្រូ(សកម្មជនសិទ្ធិកុមារ)') {
    return 'គ្រូ(សកម្មជនសិទ្ធិកុមារ)';
  }
  if (role === 'តំណាងសហគមន៍') {
    return 'តំណាងសហគមន៍';
  }
  if (/នាយក/.test(role) || /នាយក/.test(duty)) {
    return 'នាយក/នាយករង';
  }
  if (/បច្ចេកទេស/.test(role) || /បច្ចេកទេស/.test(duty)) {
    return 'ប្រធានក្រុមបច្ចេកទេស';
  }
  if (/សកម្មជន|សិទ្ធិកុមារ/.test(role)) {
    return 'គ្រូ(សកម្មជនសិទ្ធិកុមារ)';
  }
  if (/សហគមន៍/.test(role) || /សហគមន៍/.test(duty)) {
    return 'តំណាងសហគមន៍';
  }
  if (/ទីប្រឹក្សា|ទទួលបន្ទុកកុមារ/.test(role)) {
    return 'គ្រូទទួលបន្ទុកកុមារ';
  }
  return null;
}

export function pickSingleAdvisoryLeader(
  members: YouthCouncilMember[]
): YouthCouncilMember | null {
  if (members.length === 0) return null;
  return (
    members.find((m) => m.role === 'នាយក' || m.role === 'នាយករង') ||
    members.find((m) => /នាយក/.test(m.className || '') && !/នាយករង/.test(m.className || '')) ||
    members[0]
  );
}

export function formatAdvisoryBoardDisplayRole(
  boardRole: (typeof ADVISORY_BOARD_ROLES)[number],
  primaryMember?: Pick<YouthCouncilMember, 'role' | 'className'> | null
): string {
  if (boardRole !== 'នាយក/នាយករង' || !primaryMember) return boardRole;
  const roleText = String(primaryMember.role || '').trim();
  const dutyText = String(primaryMember.className || '').trim();
  if (roleText === 'នាយករង' || (/នាយករង/.test(dutyText) && roleText !== 'នាយក')) {
    return 'នាយករង';
  }
  if (roleText === 'នាយក' || (/នាយក/.test(dutyText) && !/នាយករង/.test(dutyText))) {
    return 'នាយក';
  }
  return 'នាយក/នាយករង';
}

export const COUNCIL_BRANCHES: Array<{
  id: YouthCouncilBranch;
  label: string;
  shortLabel: string;
  gradeRange: string;
}> = [
  {
    id: 'ADVISORY',
    label: 'ក្រុមប្រឹក្សាភិបាល (គណៈគ្រប់គ្រង គ្រូ និងសហគមន៍)',
    shortLabel: 'ក្រុមប្រឹក្សាភិបាល',
    gradeRange: 'ក្រុមប្រឹក្សាភិបាល',
  },
  {
    id: 'YOUTH',
    label: 'ក្រុមប្រឹក្សាយុវជនកម្ពុជា (ថ្នាក់ទី ១០–១២)',
    shortLabel: 'ក្រុមប្រឹក្សាយុវជន',
    gradeRange: 'ថ្នាក់ទី ១០–១២',
  },
  {
    id: 'CHILDREN',
    label: 'ក្រុមប្រឹក្សាកុមារកម្ពុជា (ថ្នាក់ទី ៧–៩)',
    shortLabel: 'ក្រុមប្រឹក្សាកុមារ',
    gradeRange: 'ថ្នាក់ទី ៧–៩',
  },
];

export const ROLE_TIERS: Array<{
  id: YouthCouncilRoleTier;
  label: string;
  shortLabel: string;
  description: string;
  order: number;
  defaultRole: string;
}> = [
  {
    id: 'ADVISORY',
    label: 'ក្រុមប្រឹក្សាភិបាល (គណៈគ្រប់គ្រង · គ្រូ · សហគមន៍)',
    shortLabel: 'ក្រុមប្រឹក្សាភិបាល',
    description: 'នាយក/នាយករង, គ្រូទទួលបន្ទុកកុមារ, ប្រធានក្រុមបច្ចេកទេស, គ្រូ(សកម្មជនសិទ្ធិកុមារ), តំណាងសហគមន៍',
    order: 0,
    defaultRole: 'នាយក/នាយករង',
  },
  {
    id: 'PRESIDENT',
    label: 'ថ្នាក់ប្រធាន',
    shortLabel: 'ប្រធាន',
    description: 'ប្រធានក្រុមប្រឹក្សាកុមារ-យុវជន',
    order: 1,
    defaultRole: 'ប្រធាន',
  },
  {
    id: 'VICE_PRESIDENT',
    label: 'ថ្នាក់អនុប្រធាន',
    shortLabel: 'អនុប្រធាន',
    description: 'អនុប្រធានទី ១ និងអនុប្រធានទី ២',
    order: 2,
    defaultRole: 'អនុប្រធានទី ១',
  },
  {
    id: 'MEMBER',
    label: 'ថ្នាក់សមាជិក និងផ្នែកជំនាញ',
    shortLabel: 'សមាជិក',
    description: 'លេខាធិការ ហេរញ្ញិក ប្រធានផ្នែក និងសមាជិកទាំង ៨ ផ្នែក',
    order: 3,
    defaultRole: 'សមាជិក',
  },
];

export const COUNCIL_ROLES: Array<{
  value: string;
  group: 'ADVISORY' | 'EXEC' | 'SECTOR';
  tier: YouthCouncilRoleTier;
  order: number;
}> = [
  { value: 'នាយក/នាយករង', group: 'ADVISORY', tier: 'ADVISORY', order: 1 },
  { value: 'នាយក', group: 'ADVISORY', tier: 'ADVISORY', order: 1 },
  { value: 'នាយករង', group: 'ADVISORY', tier: 'ADVISORY', order: 1 },
  { value: 'គ្រូទទួលបន្ទុកកុមារ', group: 'ADVISORY', tier: 'ADVISORY', order: 2 },
  { value: 'ប្រធានក្រុមបច្ចេកទេស', group: 'ADVISORY', tier: 'ADVISORY', order: 3 },
  { value: 'គ្រូ(សកម្មជនសិទ្ធិកុមារ)', group: 'ADVISORY', tier: 'ADVISORY', order: 4 },
  { value: 'តំណាងសហគមន៍', group: 'ADVISORY', tier: 'ADVISORY', order: 5 },
  { value: 'ប្រធានកិត្តិយស', group: 'ADVISORY', tier: 'ADVISORY', order: 6 },
  { value: 'អនុប្រធានកិត្តិយស', group: 'ADVISORY', tier: 'ADVISORY', order: 7 },
  { value: 'គ្រូទីប្រឹក្សា', group: 'ADVISORY', tier: 'ADVISORY', order: 8 },
  { value: 'ប្រធាន', group: 'EXEC', tier: 'PRESIDENT', order: 10 },
  { value: 'អនុប្រធាន', group: 'EXEC', tier: 'VICE_PRESIDENT', order: 11 },
  { value: 'អនុប្រធានទី ១', group: 'EXEC', tier: 'VICE_PRESIDENT', order: 12 },
  { value: 'អនុប្រធានទី ២', group: 'EXEC', tier: 'VICE_PRESIDENT', order: 13 },
  { value: 'លេខាធិការ', group: 'EXEC', tier: 'MEMBER', order: 14 },
  { value: 'ហេរញ្ញិក', group: 'EXEC', tier: 'MEMBER', order: 15 },
  { value: 'ប្រធានផ្នែក', group: 'SECTOR', tier: 'MEMBER', order: 20 },
  { value: 'អនុប្រធានផ្នែក', group: 'SECTOR', tier: 'MEMBER', order: 21 },
  { value: 'សមាជិក', group: 'SECTOR', tier: 'MEMBER', order: 22 },
];

export const PLAN_PERIOD_TABS: Array<{
  id: YouthCouncilPlanPeriod;
  label: string;
  shortLabel: string;
  subPeriodOptions: string[];
}> = [
  {
    id: 'annual',
    label: 'ផែនការប្រចាំឆ្នាំ',
    shortLabel: 'ប្រចាំឆ្នាំ',
    subPeriodOptions: ['ពេញមួយឆ្នាំសិក្សា', 'ដើមឆ្នាំសិក្សា', 'ពាក់កណ្តាលឆ្នាំសិក្សា', 'ចុងឆ្នាំសិក្សា'],
  },
  {
    id: 'semester',
    label: 'ផែនការប្រចាំឆមាស',
    shortLabel: 'ប្រចាំឆមាស',
    subPeriodOptions: ['ឆមាសទី ១', 'ឆមាសទី ២'],
  },
  {
    id: 'quarterly',
    label: 'ផែនការប្រចាំត្រីមាស',
    shortLabel: 'ប្រចាំត្រីមាស',
    subPeriodOptions: ['ត្រីមាសទី ១', 'ត្រីមាសទី ២', 'ត្រីមាសទី ៣', 'ត្រីមាសទី ៤'],
  },
  {
    id: 'weekly',
    label: 'ផែនការប្រចាំសប្ដាហ៍',
    shortLabel: 'ប្រចាំសប្ដាហ៍',
    subPeriodOptions: ['សប្ដាហ៍ទី ១', 'សប្ដាហ៍ទី ២', 'សប្ដាហ៍ទី ៣', 'សប្ដាហ៍ទី ៤', 'រៀងរាល់សប្ដាហ៍'],
  },
  {
    id: 'daily',
    label: 'ផែនការប្រចាំថ្ងៃ',
    shortLabel: 'ប្រចាំថ្ងៃ',
    subPeriodOptions: [
      'ថ្ងៃចន្ទ',
      'ថ្ងៃអង្គារ',
      'ថ្ងៃពុធ',
      'ថ្ងៃព្រហស្បតិ៍',
      'ថ្ងៃសុក្រ',
      'ថ្ងៃសៅរ៍',
      'រៀងរាល់ថ្ងៃសិក្សា',
    ],
  },
];

export function getBranchLabel(branch: YouthCouncilBranch | 'ALL'): string {
  if (branch === 'ALL') return 'ក្រុមប្រឹក្សាកុមារ និងយុវជន (ទាំងអស់)';
  return COUNCIL_BRANCHES.find((b) => b.id === branch)?.label || branch;
}

export function getBranchShortLabel(branch: YouthCouncilBranch | 'ALL'): string {
  if (branch === 'ALL') return 'រួមទាំងសាលា';
  return COUNCIL_BRANCHES.find((b) => b.id === branch)?.shortLabel || branch;
}

export function getSectorName(sectorId: number): string {
  if (!sectorId) return 'គណៈកម្មាធិការប្រតិបត្តិ / ទីប្រឹក្សា';
  const s = MOEYS_COUNCIL_SECTORS.find((x) => x.id === sectorId);
  return s ? `${s.code}៖ ${s.shortName}` : `ផ្នែកទី ${toKhmerNum(sectorId)}`;
}

export function getSectorFullName(sectorId: number): string {
  if (!sectorId) return 'គណៈកម្មាធិការប្រតិបត្តិ';
  const s = MOEYS_COUNCIL_SECTORS.find((x) => x.id === sectorId);
  return s ? s.name : `ផ្នែកទី ${toKhmerNum(sectorId)}`;
}

export function getRoleOrder(role: string): number {
  return COUNCIL_ROLES.find((r) => r.value === role)?.order ?? 50;
}

export function resolveMemberRoleTier(
  member: Pick<YouthCouncilMember, 'branch' | 'role' | 'roleTier'>
): YouthCouncilRoleTier {
  if (member.roleTier) return member.roleTier;
  if (member.branch === 'ADVISORY') return 'ADVISORY';
  const matched = COUNCIL_ROLES.find((r) => r.value === member.role);
  if (matched) return matched.tier;
  if (
    /នាយក|ទទួលបន្ទុកកុមារ|បច្ចេកទេស|សកម្មជនសិទ្ធិកុមារ|តំណាងសហគមន៍|ទីប្រឹក្សា|កិត្តិយស/.test(
      member.role || ''
    )
  ) {
    return 'ADVISORY';
  }
  if (member.role.includes('អនុប្រធាន')) return 'VICE_PRESIDENT';
  if (member.role === 'ប្រធាន') return 'PRESIDENT';
  return 'MEMBER';
}

export function getRoleTierLabel(tier: YouthCouncilRoleTier): string {
  return ROLE_TIERS.find((t) => t.id === tier)?.shortLabel || 'សមាជិក';
}

export function getRoleTierOrder(tier: YouthCouncilRoleTier): number {
  return ROLE_TIERS.find((t) => t.id === tier)?.order ?? 3;
}

export function defaultRoleForTier(tier: YouthCouncilRoleTier): string {
  return ROLE_TIERS.find((t) => t.id === tier)?.defaultRole || 'សមាជិក';
}

export function isMemberLinkedToDirective(
  member: YouthCouncilMember,
  directive: YouthCouncilDirective
): boolean {
  if (member.includeInDirective === false) return false;
  if (member.linkedDirectiveId) {
    return member.linkedDirectiveId === directive.id;
  }
  return (
    directive.branchScope === 'ALL' ||
    member.branch === 'ADVISORY' ||
    member.branch === directive.branchScope
  );
}

export function getDirectiveLinkedMembers(
  directive: YouthCouncilDirective,
  members: YouthCouncilMember[]
): YouthCouncilMember[] {
  return members
    .filter((m) => isMemberLinkedToDirective(m, directive))
    .sort((a, b) => {
      const tDiff =
        getRoleTierOrder(resolveMemberRoleTier(a)) -
        getRoleTierOrder(resolveMemberRoleTier(b));
      if (tDiff !== 0) return tDiff;
      const rDiff = getRoleOrder(a.role) - getRoleOrder(b.role);
      if (rDiff !== 0) return rDiff;
      if (a.sectorId !== b.sectorId) return a.sectorId - b.sectorId;
      return a.fullName.localeCompare(b.fullName, 'km');
    });
}

export function inferBranchFromClass(className: string): YouthCouncilBranch {
  const normalized = String(className || '')
    .replace(/[០-៩]/g, (d) => String('០១២៣៤៥៦៧៨៩'.indexOf(d)))
    .trim();
  const match = normalized.match(/\d+/);
  const grade = match ? Number(match[0]) : 0;
  if (grade >= 10) return 'YOUTH';
  return 'CHILDREN';
}

export function createDefaultDirective(
  orgInfo: OrgInfo,
  academicYear: string,
  principalName = ''
): YouthCouncilDirective {
  const khYear = toKhmerAcademicYear(academicYear);
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const d = now.getDate();
  const khMonths = [
    'មករា',
    'កុម្ភៈ',
    'មីនា',
    'មេសា',
    'ឧសភា',
    'មិថុនា',
    'កក្កដា',
    'សីហា',
    'កញ្ញា',
    'តុលា',
    'វិច្ឆិកា',
    'ធ្នូ',
  ];
  return {
    id: `YC-DIR-${Date.now()}`,
    docNumber: `........../លបក`,
    academicYear,
    title: `ស្តីពីការតែងតាំងគណៈកម្មាធិការក្រុមប្រឹក្សាកុមារ និងយុវជនកម្ពុជាប្រចាំ${orgInfo.orgName || 'សាលារៀន'} ឆ្នាំសិក្សា ${khYear}`,
    branchScope: 'ALL',
    refLines: [
      '- យោងច្បាប់ស្តីពីការអប់រំ ប្រកាសឱ្យប្រើដោយព្រះរាជក្រមលេខ នស/រកម/១២០៧/០៣២ ចុះថ្ងៃទី០៨ ខែធ្នូ ឆ្នាំ២០០៧',
      '- យោងប្រកាសលេខ ២៥២០ អយក.ប្រក ចុះថ្ងៃទី១៥ ខែតុលា ឆ្នាំ២០០៩ របស់ក្រសួងអប់រំ យុវជន និងកីឡា ស្តីពីការបង្កើតក្រុមប្រឹក្សាកុមារកម្ពុជា និងក្រុមប្រឹក្សាយុវជនកម្ពុជា តាមគ្រឹះស្ថានសិក្សា',
      '- យោងសេចក្តីណែនាំរបស់ក្រសួងអប់រំ យុវជន និងកីឡា ស្តីពីការពង្រឹងដំណើរការក្រុមប្រឹក្សាកុមារ និងក្រុមប្រឹក្សាយុវជនកម្ពុជា',
      `- យោងលទ្ធផលនៃការបោះឆ្នោតជ្រើសតាំងក្រុមប្រឹក្សាកុមារ និងយុវជន ឆ្នាំសិក្សា ${khYear} និងតាមតម្រូវការចាំបាច់របស់អង្គភាព`,
    ].join('\n'),
    article1Intro: `ត្រូវបានតែងតាំងសមាសភាពគណៈគ្រប់គ្រង គ្រូទីប្រឹក្សា និងគណៈកម្មាធិការក្រុមប្រឹក្សាកុមារ និងយុវជនកម្ពុជាប្រចាំ${orgInfo.orgName || 'សាលារៀន'} សម្រាប់ឆ្នាំសិក្សា ${khYear} ដែលមានរាយនាមដូចខាងក្រោម៖`,
    article2Duties: [
      'គណៈកម្មាធិការ និងសមាជិកក្រុមប្រឹក្សាកុមារ-យុវជនទាំង ៨ ផ្នែក មានភារកិច្ចដូចខាងក្រោម៖',
      '១. ផ្នែកវិន័យ សណ្តាប់ធ្នាប់ និងចលនាកុមារបីល្អ៖ តាមដានវិន័យ ឯកសណ្ឋាន ការគោរពទង់ជាតិ និងជំរុញចលនា «កូនល្អ សិស្សល្អ មិត្តល្អ»។',
      '២. ផ្នែកសិក្សា និងបណ្ណាល័យ៖ ជំរុញការអានសៀវភៅ ជួយរៀបចំបណ្ណាល័យ និងរៀបចំការប្រកួតសំណួរ-ចម្លើយ។',
      '៣. ផ្នែកសង្គ្រោះ និងជួយសង្គម៖ ជួយសង្គ្រោះបឋម កៀរគរមូលនិធិមនុស្សធម៌ និងជួយសិស្សជួបការលំបាក។',
      '៤. ផ្នែករដ្ឋបាល និងហិរញ្ញវត្ថុ៖ កត់ត្រាកំណត់ហេតុប្រជុំ បញ្ជីវត្តមាន និងរបាយការណ៍ហិរញ្ញវត្ថុប្រចាំខែ។',
      '៥. ផ្នែកផ្សព្វផ្សាយ៖ ផ្សព្វផ្សាយព័ត៌មានអប់រំ ការបង្ការគ្រឿងញៀន សុវត្ថិភាពចរាចរណ៍ និងសកម្មភាពសាលា។',
      '៦. ផ្នែកសិល្បៈ កីឡា និងវប្បធម៌៖ រៀបចំការប្រកួតកីឡា សិល្បៈ និងល្បែងប្រជាប្រិយ។',
      '៧. ផ្នែកសុខភាព អនាម័យ បរិស្ថាន និងបំណិនជីវិត៖ ដឹកនាំការសម្អាតទីធ្លា ដាំកូនឈើ និងសួនបៃតងសាលារៀន។',
      '៨. ផ្នែកក្លឹបសិក្សាតាមផ្ទះ ភូមិ និងសហគមន៍៖ សម្របសម្រួលក្រុមមិត្តជួយមិត្ត និងតាមដានសិស្សប្រឈមបោះបង់ការសិក្សា។',
    ].join('\n'),
    article3Effect: `សមាជិកដែលមានឈ្មោះក្នុងប្រការ ១ ត្រូវអនុវត្តតាមលិខិតបង្គាប់ការនេះឱ្យមានប្រសិទ្ធភាពខ្ពស់ ចាប់ពីថ្ងៃចុះហត្ថលេខានេះតទៅ។`,
    copyToLines: [
      `- ${orgInfo.parentOrg || 'ការិយាល័យអប់រំ យុវជន និងកីឡា'} ${orgInfo.district || ''} «ដើម្បីជូនជ្រាប»`,
      '- គណៈកម្មការគ្រប់គ្រងសាលារៀន «ដើម្បីជ្រាប»',
      '- សាមីជន និងគ្រូបន្ទុកថ្នាក់ «ដើម្បីអនុវត្ត»',
      '- ឯកសារ-កាលប្បវត្តិ',
    ].join('\n'),
    lunarDate: `ថ្ងៃ............ ខែ............ ឆ្នាំ............ ព.ស. ២៥៦៩`,
    solarDate: `${orgInfo.placeShort || 'ស្រែណូយ'}, ថ្ងៃទី ${toKhmerNum(d)} ខែ ${khMonths[m - 1]} ឆ្នាំ ${toKhmerNum(y)}`,
    signTitle: `នាយក${orgInfo.orgName || 'សាលា'}`,
    signName: principalName,
    createdAt: new Date().toISOString().slice(0, 10),
  };
}

export function createDefaultYouthCouncilPlans(): YouthCouncilPlanItem[] {
  return [
    // ---- ANNUAL (ប្រចាំឆ្នាំ) ----
    {
      id: 'YCP-ANN-1',
      periodType: 'annual',
      subPeriod: 'ដើមឆ្នាំសិក្សា',
      dateRange: 'វិច្ឆិកា',
      title: 'រៀបចំការបោះឆ្នោតជ្រើសតាំងគណៈកម្មាធិការក្រុមប្រឹក្សាកុមារ-យុវជន និងចេញលិខិតបង្គាប់ការ',
      sectorId: 4,
      branch: 'ALL',
      responsible: 'គ្រូទីប្រឹក្សា និងគណៈកម្មាធិការប្រតិបត្តិ',
      expectedOutput: 'ជ្រើសរើសបានសមាសភាពគ្រប់ ៨ ផ្នែក និងមានផ្លាកឈ្មោះ QR សម្គាល់ផ្លូវការ',
      resources: 'ថវិកាសាលា និងសម្ភារៈការិយាល័យ',
      status: 'កំពុងអនុវត្ត',
    },
    {
      id: 'YCP-ANN-2',
      periodType: 'annual',
      subPeriod: 'ពេញមួយឆ្នាំសិក្សា',
      dateRange: 'វិច្ឆិកា – សីហា',
      title: 'ជំរុញចលនា «កូនល្អ សិស្សល្អ មិត្តល្អ» និងត្រួតពិនិត្យវិន័យ សណ្ដាប់ធ្នាប់ប្រចាំសាលា',
      sectorId: 1,
      branch: 'ALL',
      responsible: 'ផ្នែកវិន័យ និងសណ្តាប់ធ្នាប់',
      expectedOutput: 'សិស្សគោរពវិន័យ ឯកសណ្ឋាន និងម៉ោងសិក្សាល្អប្រសើរជាង ៩៥%',
      resources: 'សៀវភៅកត់ត្រាវិន័យ និងផ្លាកវេន',
      status: 'កំពុងអនុវត្ត',
    },
    {
      id: 'YCP-ANN-3',
      periodType: 'annual',
      subPeriod: 'ពេញមួយឆ្នាំសិក្សា',
      dateRange: 'ធ្នូ – កក្កដា',
      title: 'កម្មវិធីប្រកួតអំណាន សំណួរ-ចម្លើយ និងចលនាចូលអានបណ្ណាល័យសាលា',
      sectorId: 2,
      branch: 'ALL',
      responsible: 'ផ្នែកសិក្សា និងបណ្ណាល័យ',
      expectedOutput: 'កើនឡើងចំនួនសិស្សចូលអាន និងខ្ចីសៀវភៅបណ្ណាល័យ ៣០% ក្នុងឆ្នាំសិក្សា',
      resources: 'សៀវភៅបណ្ណាល័យ និងរង្វាន់លើកទឹកចិត្ត',
      status: 'មិនទាន់អនុវត្ត',
    },
    {
      id: 'YCP-ANN-4',
      periodType: 'annual',
      subPeriod: 'ពាក់កណ្តាលឆ្នាំសិក្សា',
      dateRange: 'មីនា – មិថុនា',
      title: 'យុទ្ធនាការសាលារៀនបៃតង ដាំកូនឈើ សួនជីវៈចម្រុះ និងការញែកសំរាមតាមថ្នាក់',
      sectorId: 7,
      branch: 'ALL',
      responsible: 'ផ្នែកសុខភាព អនាម័យ និងបរិស្ថាន',
      expectedOutput: 'ដាំកូនឈើបានយ៉ាងតិច ១០០ ដើម និងបរិវេណសាលាស្អាតគ្មានសំរាមប្លាស្ទិក',
      resources: 'កូនឈើ ធុងសំរាមញែកប្រភេទ និងឧបករណ៍សម្អាត',
      status: 'មិនទាន់អនុវត្ត',
    },
    {
      id: 'YCP-ANN-5',
      periodType: 'annual',
      subPeriod: 'ពេញមួយឆ្នាំសិក្សា',
      dateRange: 'មករា – សីហា',
      title: 'យុទ្ធនាការផ្សព្វផ្សាយគ្មានគ្រឿងញៀន បារីអេឡិចត្រូនិក និងសុវត្ថិភាពចរាចរណ៍',
      sectorId: 5,
      branch: 'YOUTH',
      responsible: 'ផ្នែកផ្សព្វផ្សាយ (ក្រុមប្រឹក្សាយុវជន)',
      expectedOutput: 'ផ្សព្វផ្សាយបានយ៉ាងតិច ៤ លើកក្នុងឆ្នាំ និងមានផ្ទាំងព័ត៌មានអប់រំប្រចាំសាលា',
      resources: 'ផ្ទាំងប៉ាណូ មេក្រូ និងខិត្តប័ណ្ណអប់រំ',
      status: 'មិនទាន់អនុវត្ត',
    },
    {
      id: 'YCP-ANN-6',
      periodType: 'annual',
      subPeriod: 'ពាក់កណ្តាលឆ្នាំសិក្សា',
      dateRange: 'កុម្ភៈ – មេសា',
      title: 'រៀបចំការប្រកួតកីឡាសិស្ស (បាល់ទាត់ បាល់ទះ) និងសិល្បៈវប្បធម៌អបអរចូលឆ្នាំខ្មែរ',
      sectorId: 6,
      branch: 'ALL',
      responsible: 'ផ្នែកសិល្បៈ កីឡា និងវប្បធម៌',
      expectedOutput: 'សិស្សចូលរួមប្រកួតកីឡា និងល្បែងប្រជាប្រិយយ៉ាងសប្បាយរីករាយប្រកបដោយសាមគ្គីភាព',
      resources: 'ឧបករណ៍កីឡា និងថវិកាសប្បុរសជន',
      status: 'មិនទាន់អនុវត្ត',
    },
    {
      id: 'YCP-ANN-7',
      periodType: 'annual',
      subPeriod: 'ពេញមួយឆ្នាំសិក្សា',
      dateRange: 'ធ្នូ – កក្កដា',
      title: 'បង្កើតក្លឹបមិត្តជួយមិត្តតាមភូមិ ជួយសិស្សរៀនយឺត និងទប់ស្កាត់ការបោះបង់ការសិក្សា',
      sectorId: 8,
      branch: 'CHILDREN',
      responsible: 'ផ្នែកក្លឹបសិក្សាតាមភូមិ និងគ្រូបន្ទុកថ្នាក់',
      expectedOutput: 'កាត់បន្ថយអត្រាសិស្សអវត្តមាន និងបោះបង់ការសិក្សានៅកម្រិតមធ្យមសិក្សាបឋមភូមិ',
      resources: 'សៀវភៅកត់ត្រាក្លឹបសិក្សា និងការសម្របសម្រួលអាណាព្យាបាល',
      status: 'មិនទាន់អនុវត្ត',
    },
    {
      id: 'YCP-ANN-8',
      periodType: 'annual',
      subPeriod: 'ចុងឆ្នាំសិក្សា',
      dateRange: 'សីហា',
      title: 'សន្និបាតបូកសរុបលទ្ធផលការងារប្រចាំឆ្នាំ និងជូនប័ណ្ណសរសើរសមាជិកក្រុមប្រឹក្សាឆ្នើម',
      sectorId: 3,
      branch: 'ALL',
      responsible: 'គណៈកម្មាធិការប្រតិបត្តិ និងគណៈគ្រប់គ្រងសាលា',
      expectedOutput: 'របាយការណ៍វាយតម្លៃ ១៥+៥ ប្រចាំឆ្នាំ និងលើកទឹកចិត្តសមាជិកសកម្ម',
      resources: 'ប័ណ្ណសរសើរ និងរង្វាន់អនុស្សាវរីយ៍',
      status: 'មិនទាន់អនុវត្ត',
    },

    // ---- SEMESTER (ប្រចាំឆមាស) ----
    {
      id: 'YCP-SEM-1',
      periodType: 'semester',
      subPeriod: 'ឆមាសទី ១',
      dateRange: 'វិច្ឆិកា – មីនា',
      title: 'បង្កើតរចនាសម្ព័ន្ធក្រុមប្រឹក្សាថ្នាក់ (១៥+៥) និងបណ្ដុះបណ្ដាលតួនាទីទាំង ៨ ផ្នែក',
      sectorId: 4,
      branch: 'ALL',
      responsible: 'គ្រូទីប្រឹក្សា និងប្រធានក្រុមប្រឹក្សា',
      expectedOutput: 'គ្រប់ថ្នាក់មានគណៈកម្មាធិការ ១៥+៥ ពេញលេញ និងយល់ដឹងពីភារកិច្ច',
      resources: 'ឯកសារណែនាំ MoEYS',
      status: 'កំពុងអនុវត្ត',
    },
    {
      id: 'YCP-SEM-2',
      periodType: 'semester',
      subPeriod: 'ឆមាសទី ១',
      dateRange: 'មករា – មីនា',
      title: 'រៀបចំទិវាសម្អាតបរិស្ថានទ្រង់ទ្រាយធំ និងកៀរគរមូលនិធិមនុស្សធម៌ឆមាសទី ១',
      sectorId: 3,
      branch: 'ALL',
      responsible: 'ផ្នែកសង្គ្រោះ និងផ្នែកបរិស្ថាន',
      expectedOutput: 'ជួយឧបត្ថម្ភសម្ភារៈសិក្សាដល់សិស្សក្រីក្រ និងបរិស្ថានសាលាស្អាត',
      resources: 'ប្រអប់មូលនិធិមិត្តជួយមិត្ត',
      status: 'មិនទាន់អនុវត្ត',
    },
    {
      id: 'YCP-SEM-3',
      periodType: 'semester',
      subPeriod: 'ឆមាសទី ២',
      dateRange: 'មេសា – សីហា',
      title: 'ជំរុញក្រុមស្វ័យសិក្សាត្រៀមប្រឡងឌីប្លូម (ថ្នាក់ទី៩) និងបាក់ឌុប (ថ្នាក់ទី១២)',
      sectorId: 2,
      branch: 'YOUTH',
      responsible: 'ផ្នែកសិក្សា និងបណ្ណាល័យ',
      expectedOutput: 'សិស្សថ្នាក់ទី៩ និងទី១២ មានក្រុមរៀនត្រៀមប្រឡងរៀងរាល់សប្ដាហ៍',
      resources: 'វិញ្ញាសាចាស់ៗ និងបន្ទប់បណ្ណាល័យ',
      status: 'មិនទាន់អនុវត្ត',
    },
    {
      id: 'YCP-SEM-4',
      periodType: 'semester',
      subPeriod: 'ឆមាសទី ២',
      dateRange: 'មិថុនា – សីហា',
      title: 'វាយតម្លៃសមិទ្ធផលក្រុមប្រឹក្សាតាមថ្នាក់ និងបូកសរុបរបាយការណ៍ឆមាសទី ២',
      sectorId: 4,
      branch: 'ALL',
      responsible: 'លេខាធិការ និងប្រធានផ្នែកទាំង ៨',
      expectedOutput: 'បញ្ចប់របាយការណ៍វាយតម្លៃប្រចាំឆ្នាំជូនគណៈគ្រប់គ្រងសាលា',
      resources: 'សៀវភៅតាមដានសកម្មភាព',
      status: 'មិនទាន់អនុវត្ត',
    },

    // ---- QUARTERLY (ប្រចាំត្រីមាស) ----
    {
      id: 'YCP-QTR-1',
      periodType: 'quarterly',
      subPeriod: 'ត្រីមាសទី ១',
      dateRange: 'វិច្ឆិកា – មករា',
      title: 'រៀបចំបញ្ជីសមាជិក ផ្លាកឈ្មោះ QR និងដាក់វេនប្រចាំការខ្លោងទ្វារសាលា',
      sectorId: 1,
      branch: 'ALL',
      responsible: 'ផ្នែកវិន័យ និងផ្នែករដ្ឋបាល',
      expectedOutput: 'សមាជិកមានផ្លាក QR ពាក់ពេលបំពេញភារកិច្ច និងតារាងវេនច្បាស់លាស់',
      resources: 'ផ្លាកឈ្មោះ QR និងតារាងវេន',
      status: 'កំពុងអនុវត្ត',
    },
    {
      id: 'YCP-QTR-2',
      periodType: 'quarterly',
      subPeriod: 'ត្រីមាសទី ២',
      dateRange: 'កុម្ភៈ – មេសា',
      title: 'ប្រកួតស្នាដៃតែងសេចក្តី គំនូរអប់រំ និងរៀបចំសង្ក្រាន្តសាលារៀន',
      sectorId: 6,
      branch: 'ALL',
      responsible: 'ផ្នែកសិល្បៈ កីឡា និងផ្នែកផ្សព្វផ្សាយ',
      expectedOutput: 'ជ្រើសរើសបានស្នាដៃសិស្សឆ្នើម ១០ រូប និងកម្មវិធីសង្ក្រាន្តជោគជ័យ',
      resources: 'ក្រដាសគំនូរ និងសម្ភារៈតុបតែង',
      status: 'មិនទាន់អនុវត្ត',
    },
    {
      id: 'YCP-QTR-3',
      periodType: 'quarterly',
      subPeriod: 'ត្រីមាសទី ៣',
      dateRange: 'ឧសភា – កក្កដា',
      title: 'យុទ្ធនាការដាំកូនឈើរដូវវស្សា និងបង្ការជំងឺគ្រុនឈាមក្នុងបរិវេណសាលា',
      sectorId: 7,
      branch: 'CHILDREN',
      responsible: 'ផ្នែកសុខភាព អនាម័យ និងបរិស្ថាន',
      expectedOutput: 'គ្មានទឹកដក់កើតមូសខ្លា និងដាំកូនឈើតាមប្លង់បៃតងសាលា',
      resources: 'កូនឈើ និងសម្ភារៈសម្អាត',
      status: 'មិនទាន់អនុវត្ត',
    },
    {
      id: 'YCP-QTR-4',
      periodType: 'quarterly',
      subPeriod: 'ត្រីមាសទី ៤',
      dateRange: 'សីហា',
      title: 'ពិនិត្យបញ្ជីហិរញ្ញវត្ថុ សម្ភារៈបណ្ណាល័យ និងសរុបលទ្ធផលត្រីមាសចុងក្រោយ',
      sectorId: 4,
      branch: 'ALL',
      responsible: 'ហេរញ្ញិក និងលេខាធិការ',
      expectedOutput: 'របាយការណ៍ហិរញ្ញវត្ថុតម្លាភាព ១០០%',
      resources: 'សៀវភៅបញ្ជីហិរញ្ញវត្ថុ',
      status: 'មិនទាន់អនុវត្ត',
    },

    // ---- WEEKLY (ប្រចាំសប្ដាហ៍) ----
    {
      id: 'YCP-WK-1',
      periodType: 'weekly',
      subPeriod: 'សប្ដាហ៍ទី ១',
      dateRange: 'រៀងរាល់ដើមខែ',
      title: 'ប្រជុំគណៈកម្មាធិការប្រតិបត្តិ និងប្រធានផ្នែកទាំង ៨ ដើម្បីដាក់ផែនការប្រចាំខែ',
      sectorId: 4,
      branch: 'ALL',
      responsible: 'ប្រធាន អនុប្រធាន និងលេខាធិការ',
      expectedOutput: 'កំណត់ហេតុប្រជុំ និងផែនការសកម្មភាពប្រចាំខែ',
      resources: 'បន្ទប់ប្រជុំ និងសៀវភៅកំណត់ហេតុ',
      status: 'កំពុងអនុវត្ត',
    },
    {
      id: 'YCP-WK-2',
      periodType: 'weekly',
      subPeriod: 'សប្ដាហ៍ទី ២',
      dateRange: 'រៀងរាល់សប្ដាហ៍ទី ២',
      title: 'ត្រួតពិនិត្យអនាម័យថ្នាក់រៀន បង្គន់អនាម័យ និងដាក់ពិន្ទុថ្នាក់ស្អាតប្រចាំសប្ដាហ៍',
      sectorId: 7,
      branch: 'ALL',
      responsible: 'ផ្នែកសុខភាព អនាម័យ និងបរិស្ថាន',
      expectedOutput: 'ប្រកាសថ្នាក់រៀនស្អាតប្រចាំសប្ដាហ៍ពេលគោរពទង់ជាតិ',
      resources: 'តារាងដាក់ពិន្ទុអនាម័យ',
      status: 'កំពុងអនុវត្ត',
    },
    {
      id: 'YCP-WK-3',
      periodType: 'weekly',
      subPeriod: 'សប្ដាហ៍ទី ៣',
      dateRange: 'រៀងរាល់សប្ដាហ៍ទី ៣',
      title: 'សកម្មភាពក្លឹបអំណាន បង្ហាញសៀវភៅថ្មី និងជួយរៀបចំធ្នើរសៀវភៅបណ្ណាល័យ',
      sectorId: 2,
      branch: 'CHILDREN',
      responsible: 'ផ្នែកសិក្សា និងបណ្ណាល័យ',
      expectedOutput: 'ធ្នើរសៀវភៅមានសណ្ដាប់ធ្នាប់ និងសិស្សស្គាល់សៀវភៅថ្មីៗ',
      resources: 'បណ្ណាល័យសាលា',
      status: 'មិនទាន់អនុវត្ត',
    },
    {
      id: 'YCP-WK-4',
      periodType: 'weekly',
      subPeriod: 'សប្ដាហ៍ទី ៤',
      dateRange: 'រៀងរាល់ចុងខែ',
      title: 'បូកសរុបវិន័យ វត្តមានក្រុមប្រឹក្សា និងផ្លាស់ប្ដូរព័ត៌មានលើក្ដារផ្សព្វផ្សាយ',
      sectorId: 5,
      branch: 'ALL',
      responsible: 'ផ្នែកផ្សព្វផ្សាយ និងផ្នែកវិន័យ',
      expectedOutput: 'របាយការណ៍សង្ខេបប្រចាំខែ និងក្ដារព័ត៌មានថ្មី',
      resources: 'ក្ដារព័ត៌មានសាលា',
      status: 'មិនទាន់អនុវត្ត',
    },

    // ---- DAILY (ប្រចាំថ្ងៃ) ----
    {
      id: 'YCP-DAY-1',
      periodType: 'daily',
      subPeriod: 'រៀងរាល់ថ្ងៃសិក្សា',
      dateRange: '០៦:៤០ – ០៧:១៥',
      title: 'ប្រចាំការខ្លោងទ្វារសាលា ស្វាគមន៍សិស្ស ពិនិត្យឯកសណ្ឋាន និងសណ្តាប់ធ្នាប់ម៉ូតូ-កង់',
      sectorId: 1,
      branch: 'ALL',
      responsible: 'ក្រុមវេនផ្នែកវិន័យប្រចាំថ្ងៃ',
      expectedOutput: 'សិស្សស្លៀកពាក់ស្អាតបាត និងចតយានយន្តមានរបៀបរៀបរយ',
      resources: 'ផ្លាកឈ្មោះ QR វេនប្រចាំការ',
      status: 'កំពុងអនុវត្ត',
    },
    {
      id: 'YCP-DAY-2',
      periodType: 'daily',
      subPeriod: 'ថ្ងៃចន្ទ',
      dateRange: '០៧:០០ – ០៧:៣០',
      title: 'រៀបចំជួរគោរពទង់ជាតិ សម្របសម្រួលមេក្រូ និងផ្សព្វផ្សាយសារអប់រំដើមសប្ដាហ៍',
      sectorId: 5,
      branch: 'YOUTH',
      responsible: 'ផ្នែកវិន័យ និងផ្នែកផ្សព្វផ្សាយ',
      expectedOutput: 'ពិធីគោរពទង់ជាតិប្រព្រឹត្តទៅយ៉ាងម៉ឺងម៉ាត់ និងទាន់ពេលវេលា',
      resources: 'ប្រព័ន្ធសំឡេងសាលា',
      status: 'កំពុងអនុវត្ត',
    },
    {
      id: 'YCP-DAY-3',
      periodType: 'daily',
      subPeriod: 'ថ្ងៃអង្គារ',
      dateRange: 'ម៉ោងសម្រាក',
      title: 'ជួយសម្របសម្រួលសិស្សចូលអាន និងស្កែនខ្ចី-សងសៀវភៅក្នុងបណ្ណាល័យ',
      sectorId: 2,
      branch: 'CHILDREN',
      responsible: 'ក្រុមវេនផ្នែកសិក្សា និងបណ្ណាល័យ',
      expectedOutput: 'កាត់បន្ថយភាពកកស្ទះ និងរក្សាភាពស្ងៀមស្ងាត់ក្នុងបណ្ណាល័យ',
      resources: 'បណ្ណាល័យសាលា',
      status: 'កំពុងអនុវត្ត',
    },
    {
      id: 'YCP-DAY-4',
      periodType: 'daily',
      subPeriod: 'ថ្ងៃពុធ',
      dateRange: '១៦:៣០ – ១៧:០០',
      title: 'ស្រោចទឹកផ្កា សួនបៃតង និងពិនិត្យការញែកសំរាមតាមធុងនីមួយៗ',
      sectorId: 7,
      branch: 'ALL',
      responsible: 'ក្រុមវេនផ្នែកបរិស្ថាន',
      expectedOutput: 'សួនផ្កាស្រស់បំព្រង និងធុងសំរាមមានសណ្ដាប់ធ្នាប់',
      resources: 'ធុងស្រោចទឹក និងសម្ភារៈសម្អាត',
      status: 'មិនទាន់អនុវត្ត',
    },
    {
      id: 'YCP-DAY-5',
      periodType: 'daily',
      subPeriod: 'ថ្ងៃព្រហស្បតិ៍',
      dateRange: 'ម៉ោងសម្រាក',
      title: 'ពិនិត្យប្រអប់ថ្នាំសង្គ្រោះបឋម និងតាមដានសិស្សឈឺ ឬជួបបញ្ហាសុខភាព',
      sectorId: 3,
      branch: 'YOUTH',
      responsible: 'ក្រុមវេនផ្នែកសង្គ្រោះ និងជួយសង្គម',
      expectedOutput: 'ថ្នាំសង្គ្រោះបឋមគ្រប់គ្រាន់ និងជួយសិស្សទាន់ពេលវេលា',
      resources: 'ទូថ្នាំសង្គ្រោះបឋម',
      status: 'មិនទាន់អនុវត្ត',
    },
    {
      id: 'YCP-DAY-6',
      periodType: 'daily',
      subPeriod: 'ថ្ងៃសុក្រ',
      dateRange: '១៦:០០ – ១៧:០០',
      title: 'សម្អាតបរិវេណសាលារួម និងសកម្មភាពក្លឹបកីឡា-សិល្បៈចុងសប្ដាហ៍',
      sectorId: 6,
      branch: 'ALL',
      responsible: 'ផ្នែកបរិស្ថាន និងផ្នែកកីឡា-សិល្បៈ',
      expectedOutput: 'សាលាស្អាតស្អំមុនចុងសប្ដាហ៍ និងសិស្សមានសុខភាពមាំមួន',
      resources: 'ឧបករណ៍សម្អាត និងកីឡា',
      status: 'មិនទាន់អនុវត្ត',
    },
  ];
}

// ---------------- SAFE HTML & HIDDEN IFRAME PRINTING ----------------
export function escapeHtml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function printHtmlViaHiddenIframe(html: string): void {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.left = '-9999px';
  iframe.style.top = '0';
  iframe.style.width = '297mm';
  iframe.style.height = '210mm';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    try {
      iframe.contentWindow?.removeEventListener('afterprint', cleanup);
    } catch {
      // ignore
    }
    try {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    } catch {
      // ignore
    }
  };

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    cleanup();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.addEventListener('afterprint', cleanup, { once: true });
      setTimeout(cleanup, 15000);
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      cleanup();
    }
  };

  const fontsReady = (doc as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready;
  if (fontsReady) {
    fontsReady.then(() => setTimeout(triggerPrint, 300)).catch(() => setTimeout(triggerPrint, 450));
  } else {
    setTimeout(triggerPrint, 450);
  }
}

const COMMON_PRINT_HEAD = `
  <meta charset="UTF-8" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap" rel="stylesheet" />
`;

export function printYouthCouncilRoster(
  members: YouthCouncilMember[],
  orgInfo: OrgInfo,
  academicYear: string,
  titleLabel: string
): void {
  const khYear = toKhmerAcademicYear(academicYear);
  const total = members.length;
  const female = members.filter((m) => ['ស្រី', 'ស', 'F', 'Female'].includes(m.gender)).length;
  const rowsHtml = members
    .map(
      (m, idx) => `
      <tr>
        <td style="text-align:center;">${toKhmerNum(idx + 1)}</td>
        <td style="font-family:monospace;font-size:10px;text-align:center;">${escapeHtml(m.memberCode)}</td>
        <td style="font-weight:700;">${escapeHtml(m.fullName)}</td>
        <td style="text-align:center;">${escapeHtml(m.gender || '-')}</td>
        <td style="text-align:center;">${escapeHtml(m.className || '-')}</td>
        <td>${escapeHtml(getBranchShortLabel(m.branch))}</td>
        <td style="font-weight:700;">${escapeHtml(m.role)}</td>
        <td>${escapeHtml(getSectorName(m.sectorId))}</td>
        <td style="text-align:center;">${escapeHtml(m.phone || '-')}</td>
      </tr>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html lang="km">
<head>
  ${COMMON_PRINT_HEAD}
  <title>បញ្ជីឈ្មោះក្រុមប្រឹក្សាកុមារ-យុវជន</title>
  <style>
    @page { size: A4 portrait; margin: 12mm 12mm 14mm 12mm; }
    body { font-family: 'Khmer OS Siemreap', 'Siemreap', serif; color: #0f172a; font-size: 11px; line-height: 1.5; margin: 0; }
    .moul { font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif; }
    .hdr-top { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 10px; }
    .hdr-right { text-align: center; }
    .hdr-left { text-align: center; font-size: 10.5px; }
    .doc-title { text-align: center; margin: 10px 0 12px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border: 1px solid #334155; padding: 4px 6px; vertical-align: middle; }
    th { background: #f1f5f9; font-weight: 700; text-align: center; font-size: 10.5px; }
    .summary { margin-top: 10px; font-size: 11px; }
    .sigs { display: flex; justify-content: space-between; margin-top: 24px; page-break-inside: avoid; }
    .sig-box { width: 42%; text-align: center; }
  </style>
</head>
<body>
  <div class="hdr-top">
    <div class="hdr-left">
      <div class="moul" style="font-size:10.5px;">ក្រសួងអប់រំ យុវជន និងកីឡា</div>
      <div>${escapeHtml(orgInfo.parentOrg)} ${escapeHtml(orgInfo.district)}</div>
      <div style="font-weight:700;">${escapeHtml(orgInfo.orgName)}</div>
    </div>
    <div class="hdr-right">
      <div class="moul" style="font-size:11.5px;">ព្រះរាជាណាចក្រកម្ពុជា</div>
      <div class="moul" style="font-size:10.5px;">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
      <div style="font-size:11px;letter-spacing:3px;margin-top:2px;">───────</div>
    </div>
  </div>
  <div class="doc-title">
    <div class="moul" style="font-size:13px;">${escapeHtml(titleLabel)}</div>
    <div style="font-size:11.5px;font-weight:700;margin-top:3px;">ឆ្នាំសិក្សា ${escapeHtml(khYear)}</div>
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:32px;">ល.រ</th>
        <th style="width:76px;">លេខកូដ</th>
        <th>គោត្តនាម-នាម</th>
        <th style="width:36px;">ភេទ</th>
        <th style="width:56px;">ថ្នាក់/មុខងារ</th>
        <th style="width:96px;">សាខា</th>
        <th style="width:82px;">តួនាទី</th>
        <th>ផ្នែកជំនាញ</th>
        <th style="width:76px;">ទូរស័ព្ទ</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="9" style="text-align:center;padding:16px;">មិនទាន់មានទិន្នន័យ</td></tr>'}
    </tbody>
  </table>
  <div class="summary">
    បញ្ឈប់បញ្ជីត្រឹមលេខរៀងទី <b>${toKhmerNum(total)}</b> នាក់ (ស្រី <b>${toKhmerNum(female)}</b> នាក់)។
  </div>
  <div class="sigs">
    <div class="sig-box">
      <div style="margin-top:18px;">បានឃើញ និងឯកភាព</div>
      <div class="moul" style="font-size:10.5px;margin-top:4px;">នាយក${escapeHtml(orgInfo.orgName)}</div>
    </div>
    <div class="sig-box">
      <div>${escapeHtml(orgInfo.placeShort)}, ថ្ងៃទី...... ខែ............ ឆ្នាំ២០២....</div>
      <div style="font-weight:700;margin-top:4px;">គ្រូទីប្រឹក្សាក្រុមប្រឹក្សាកុមារ-យុវជន</div>
    </div>
  </div>
</body>
</html>`;
  printHtmlViaHiddenIframe(html);
}

function buildOrgChartBodyInnerHtml(
  members: YouthCouncilMember[],
  orgInfo: OrgInfo,
  academicYear: string,
  scope: 'ALL' | 'YOUTH' | 'CHILDREN' = 'ALL'
): string {
  const khYear = toKhmerAcademicYear(academicYear);
  const advisory = members
    .filter((m) => resolveMemberRoleTier(m) === 'ADVISORY')
    .sort((a, b) => getRoleOrder(a.role) - getRoleOrder(b.role));
  const presidents = members
    .filter((m) => resolveMemberRoleTier(m) === 'PRESIDENT')
    .sort((a, b) => getRoleOrder(a.role) - getRoleOrder(b.role));
  const vicePresidents = members
    .filter((m) => resolveMemberRoleTier(m) === 'VICE_PRESIDENT')
    .sort((a, b) => getRoleOrder(a.role) - getRoleOrder(b.role));
  const { vp1, vp2 } = splitVicePresidents(vicePresidents);

  const scopeOrgLabel =
    scope === 'YOUTH'
      ? 'ក្រុមប្រឹក្សាយុវជនកម្ពុជា'
      : scope === 'CHILDREN'
        ? 'ក្រុមប្រឹក្សាកុមារកម្ពុជា'
        : 'ក្រុមប្រឹក្សាកុមារ និងយុវជនកម្ពុជា';

  const renderSlotLines = (list: YouthCouncilMember[], minSlots: number, showClass = true) => {
    const rows: string[] = [];
    list.forEach((m, idx) => {
      const cls = showClass && m.className ? ` (${escapeHtml(m.className)})` : '';
      rows.push(
        `<div style="font-size:10.5px;line-height:1.45;padding:3px 2px;border-bottom:1.5px dotted #334155;font-weight:700;color:#0f172a;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${toKhmerNum(idx + 1)}. ${escapeHtml(m.fullName)}<span style="font-weight:400;font-size:9.5px;color:#334155;">${cls}</span></div>`
      );
    });
    for (let i = list.length; i < minSlots; i++) {
      rows.push(
        `<div style="height:22px;border-bottom:1.5px dotted #334155;"></div>`
      );
    }
    return rows.join('');
  };

  const columnsHtml = OFFICIAL_CHART_COLUMNS.map((col, colIdx) => {
    const colMembers = members
      .filter((m) => resolveMemberRoleTier(m) !== 'ADVISORY' && m.sectorId === col.sectorId)
      .sort(
        (a, b) =>
          getRoleTierOrder(resolveMemberRoleTier(a)) - getRoleTierOrder(resolveMemberRoleTier(b)) ||
          getRoleOrder(a.role) - getRoleOrder(b.role)
      );
    const lines =
      scope === 'YOUTH' && col.youthTitleLines ? col.youthTitleLines : col.titleLines;
    const titleHtml = lines.map((l) => `<div>${escapeHtml(l)}</div>`).join('');

    return `
      <div style="position:relative;flex:1;min-width:0;display:flex;flex-direction:column;">
        <div style="width:2.5px;height:18px;background:#0f172a;margin:0 auto;"></div>
        <div style="border:2.5px solid #0f172a;background:#fff;padding:10px 7px 12px;flex:1;display:flex;flex-direction:column;min-height:245px;">
          <div style="font-family:'Moul',serif;font-size:10.5px;line-height:1.55;text-align:center;color:#0f172a;min-height:76px;display:flex;flex-direction:column;justify-content:center;">
            ${titleHtml}
          </div>
          <div style="margin-top:6px;flex:1;">
            ${renderSlotLines(colMembers, 6, true)}
          </div>
        </div>
        ${colIdx >= 0 ? '' : ''}
      </div>`;
  }).join('');

  const extraExecMembers = members.filter(
    (m) =>
      resolveMemberRoleTier(m) === 'MEMBER' &&
      (m.sectorId === 0 || m.sectorId === 4 || m.sectorId === 8)
  );
  const extraHtml =
    extraExecMembers.length > 0
      ? `<div style="margin-top:8px;padding:5px 10px;border:1.5px solid #475569;background:#f8fafc;font-size:9.5px;display:flex;flex-wrap:wrap;gap:4px 14px;">
          <b>ផ្នែករដ្ឋបាល-ហិរញ្ញវត្ថុ / លេខាធិការ / ក្លឹបសិក្សា៖</b>
          ${extraExecMembers
            .map(
              (m) =>
                `<span>${escapeHtml(m.role)}៖ <b>${escapeHtml(m.fullName)}</b>${m.className ? ` (${escapeHtml(m.className)})` : ''}</span>`
            )
            .join('')}
        </div>`
      : '';

  return `
    <div style="width:100%;color:#0f172a;">
      <!-- Top Institutional Header -->
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:6px;">
        <div style="width:28%;text-align:left;font-size:10px;line-height:1.45;padding-top:4px;">
          <div style="font-weight:700;">${escapeHtml(orgInfo.parentOrg || 'ការិយាល័យអប់រំ យុវជន និងកីឡា')} ${escapeHtml(orgInfo.district || '')}</div>
          <div style="font-weight:700;">${escapeHtml(scopeOrgLabel)}</div>
          <div style="font-weight:700;">${escapeHtml(orgInfo.orgName || '')}</div>
        </div>

        <div style="width:44%;text-align:center;padding-top:2px;">
          <div style="font-family:'Moul',serif;font-size:12.5px;">ព្រះរាជាណាចក្រកម្ពុជា</div>
          <div style="font-family:'Moul',serif;font-size:11px;margin-top:2px;">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
          <div style="font-size:10px;letter-spacing:2px;margin:2px 0 4px;">──────❖──────</div>
          <div style="font-family:'Moul',serif;font-size:11.5px;line-height:1.55;">
            រចនាសម្ព័ន្ធគណៈកម្មាធិការប្រតិបត្តិ${escapeHtml(scopeOrgLabel)}
          </div>
          <div style="font-weight:700;font-size:11px;margin-top:2px;">ឆ្នាំសិក្សា ${escapeHtml(khYear)}</div>
        </div>

        <div style="width:28%;"></div>
      </div>

      <!-- Row 1: ក្រុមប្រឹក្សាភិបាល <===> ប្រធាន -->
      <div style="display:flex;align-items:center;justify-content:flex-start;margin-top:4px;">
        <!-- ក្រុមប្រឹក្សាភិបាល Box -->
        <div style="width:26%;border:2.5px solid #0f172a;background:#fff;padding:7px 10px 9px;min-height:112px;">
          <div style="font-family:'Moul',serif;font-size:11.5px;text-align:center;text-decoration:underline;margin-bottom:4px;">ក្រុមប្រឹក្សាភិបាល</div>
          ${ADVISORY_BOARD_ROLES.map((boardRole) => {
            const matched = advisory.filter((m) => matchAdvisoryBoardRole(m) === boardRole);
            const displayMembers =
              boardRole === 'នាយក/នាយករង'
                ? (() => {
                    const one = pickSingleAdvisoryLeader(matched);
                    return one ? [one] : [];
                  })()
                : matched;
            const roleLabel = formatAdvisoryBoardDisplayRole(boardRole, displayMembers[0]);
            if (displayMembers.length > 0) {
              const namesHtml = `<span style="font-weight:700;color:#1e3a8a;">-${displayMembers
                .map((m) => escapeHtml(m.fullName))
                .join(', ')}</span>`;
              return `<div style="font-size:10px;line-height:1.45;color:#0f172a;text-align:left;padding:1px 0;">${namesHtml} <span style="color:#334155;">(${escapeHtml(roleLabel)})</span></div>`;
            }
            return `<div style="font-size:10px;line-height:1.45;color:#0f172a;text-align:left;padding:1px 0;">-${escapeHtml(roleLabel)}</div>`;
          }).join('')}
        </div>

        <!-- Bidirectional Arrows -->
        <div style="width:12%;padding:0 6px;display:flex;flex-direction:column;justify-content:center;gap:10px;">
          <div style="display:flex;align-items:center;">
            <div style="flex:1;height:2.5px;background:#0f172a;"></div>
            <div style="width:0;height:0;border-top:5px solid transparent;border-bottom:5px solid transparent;border-left:8px solid #0f172a;"></div>
          </div>
          <div style="display:flex;align-items:center;">
            <div style="width:0;height:0;border-top:5px solid transparent;border-bottom:5px solid transparent;border-right:8px solid #0f172a;"></div>
            <div style="flex:1;height:2.5px;background:#0f172a;"></div>
          </div>
        </div>

        <!-- ប្រធាន Box (Centered in full sheet: 24% + 14% = 38%, center of 24% is 50%) -->
        <div style="width:24%;border:2.5px solid #0f172a;background:#fff;padding:7px 10px 10px;min-height:92px;">
          <div style="font-family:'Moul',serif;font-size:11.5px;text-align:center;margin-bottom:4px;">ប្រធាន</div>
          ${renderSlotLines(presidents, 2, true)}
        </div>
      </div>

      <!-- Connector from ប្រធាន (center 50%) splitting to អនុប្រធានទី១ (25%) & អនុប្រធានទី២ (75%) -->
      <div style="position:relative;height:28px;">
        <div style="position:absolute;left:50%;top:0;width:2.5px;height:14px;background:#0f172a;transform:translateX(-50%);"></div>
        <div style="position:absolute;left:25%;right:25%;top:14px;height:2.5px;background:#0f172a;"></div>
        <div style="position:absolute;left:25%;top:14px;width:2.5px;height:14px;background:#0f172a;transform:translateX(-50%);"></div>
        <div style="position:absolute;left:75%;top:14px;width:2.5px;height:14px;background:#0f172a;transform:translateX(-50%);"></div>
      </div>

      <!-- Row 2: អនុប្រធានទី១ & អនុប្រធានទី២ -->
      <div style="display:flex;align-items:stretch;">
        <div style="width:50%;display:flex;justify-content:center;">
          <div style="width:56%;border:2.5px solid #0f172a;background:#fff;padding:7px 10px 10px;min-height:82px;">
            <div style="font-family:'Moul',serif;font-size:11px;text-align:center;margin-bottom:4px;">អនុប្រធានទី១</div>
            ${renderSlotLines(vp1, 1, true)}
          </div>
        </div>
        <div style="width:50%;display:flex;justify-content:center;">
          <div style="width:56%;border:2.5px solid #0f172a;background:#fff;padding:7px 10px 10px;min-height:82px;">
            <div style="font-family:'Moul',serif;font-size:11px;text-align:center;margin-bottom:4px;">អនុប្រធានទី២</div>
            ${renderSlotLines(vp2, 1, true)}
          </div>
        </div>
      </div>

      <!-- Connector from VPs (25% and 75%) joining into 6-Column Distributor Bar -->
      <div style="position:relative;height:22px;">
        <div style="position:absolute;left:25%;top:0;width:2.5px;height:22px;background:#0f172a;transform:translateX(-50%);"></div>
        <div style="position:absolute;left:75%;top:0;width:2.5px;height:22px;background:#0f172a;transform:translateX(-50%);"></div>
        <div style="position:absolute;left:8%;right:8%;bottom:0;height:2.5px;background:#0f172a;"></div>
      </div>

      <!-- Row 3: 6 Official Columns -->
      <div style="display:flex;gap:10px;align-items:stretch;">
        ${columnsHtml}
      </div>

      ${extraHtml}
    </div>
  `;
}

export function printYouthCouncilOrgChart(
  members: YouthCouncilMember[],
  orgInfo: OrgInfo,
  academicYear: string,
  _scopeLabel: string,
  scope: 'ALL' | 'YOUTH' | 'CHILDREN' = 'ALL'
): void {
  const inner = buildOrgChartBodyInnerHtml(members, orgInfo, academicYear, scope);
  const html = `<!DOCTYPE html>
<html lang="km">
<head>
  ${COMMON_PRINT_HEAD}
  <title>រចនាសម្ព័ន្ធក្រុមប្រឹក្សាកុមារ-យុវជន</title>
  <style>
    @page { size: A4 landscape; margin: 8mm 10mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'Khmer OS Siemreap', 'Siemreap', serif;
      color: #0f172a;
      margin: 0;
      background: #fff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
  </style>
</head>
<body>
  ${inner}
</body>
</html>`;
  printHtmlViaHiddenIframe(html);
}

export async function exportYouthCouncilOrgChartPdf(
  members: YouthCouncilMember[],
  orgInfo: OrgInfo,
  academicYear: string,
  scope: 'ALL' | 'YOUTH' | 'CHILDREN' = 'ALL'
): Promise<void> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore
    }
  }

  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-10000px';
  host.style.top = '0';
  host.style.width = '1120px';
  host.style.background = '#ffffff';
  host.style.color = '#0f172a';
  host.style.padding = '26px 32px';
  host.style.boxSizing = 'border-box';
  host.style.fontFamily = "'Khmer OS Siemreap', 'Siemreap', serif";
  host.innerHTML = buildOrgChartBodyInnerHtml(members, orgInfo, academicYear, scope);

  document.body.appendChild(host);
  try {
    await waitForImagesAndPrewarmProxies(host);
    const canvas = await html2canvas(host, {
      scale: 2,
      useCORS: true,
      allowTaint: false,
      backgroundColor: '#ffffff',
      logging: false,
      width: 1120,
      windowWidth: 1160,
      onclone: (_doc, clonedEl) => {
        rewriteExternalImagesToProxy(clonedEl);
      },
    });

    const pdf = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const margin = 6;
    const availW = pageWidth - margin * 2;
    const availH = pageHeight - margin * 2;
    const imgRatio = canvas.width / canvas.height;
    let renderW = availW;
    let renderH = renderW / imgRatio;
    if (renderH > availH) {
      renderH = availH;
      renderW = renderH * imgRatio;
    }
    const x = (pageWidth - renderW) / 2;
    const y = (pageHeight - renderH) / 2;

    pdf.addImage(
      canvas.toDataURL('image/jpeg', 0.95),
      'JPEG',
      x,
      y,
      renderW,
      renderH
    );

    const scopeSuffix = scope === 'YOUTH' ? 'យុវជន' : scope === 'CHILDREN' ? 'កុមារ' : 'កុមារ_យុវជន';
    triggerSafeBlobDownload(pdf.output('blob'), `រចនាសម្ព័ន្ធក្រុមប្រឹក្សា_${scopeSuffix}_${academicYear}.pdf`);
  } finally {
    if (host.parentNode) host.parentNode.removeChild(host);
  }
}

function buildDirectiveBodyInnerHtml(
  directive: YouthCouncilDirective,
  members: YouthCouncilMember[],
  orgInfo: OrgInfo,
  highlightMemberId?: string
): string {
  const scopedMembers = getDirectiveLinkedMembers(directive, members);

  const refHtml = directive.refLines
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => `<div style="text-indent:24px;margin-bottom:3px;">${escapeHtml(l)}</div>`)
    .join('');

  const dutiesHtml = directive.article2Duties
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => `<div style="margin-bottom:3px;text-indent:16px;">${escapeHtml(l)}</div>`)
    .join('');

  const copyHtml = directive.copyToLines
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => `<div>${escapeHtml(l)}</div>`)
    .join('');

  const memberRows = scopedMembers
    .map((m, idx) => {
      const tierLabel = getRoleTierLabel(resolveMemberRoleTier(m));
      const isHighlighted = Boolean(highlightMemberId && m.id === highlightMemberId);
      const rowBg = isHighlighted ? 'background:#eff6ff;' : '';
      const tdBase = 'border:1px solid #334155;padding:4px 5px;';
      return `
      <tr style="${rowBg}">
        <td style="${tdBase}text-align:center;">${toKhmerNum(idx + 1)}</td>
        <td style="${tdBase}font-weight:700;">${escapeHtml(m.fullName)}</td>
        <td style="${tdBase}text-align:center;">${escapeHtml(m.gender || '-')}</td>
        <td style="${tdBase}text-align:center;">${escapeHtml(m.className || '-')}</td>
        <td style="${tdBase}text-align:center;font-weight:700;">${escapeHtml(tierLabel)}</td>
        <td style="${tdBase}font-weight:700;">${escapeHtml(m.role)}</td>
        <td style="${tdBase}">${escapeHtml(m.sectorId ? getSectorFullName(m.sectorId) : getBranchShortLabel(m.branch))}</td>
      </tr>`;
    })
    .join('');

  return `
  <div class="top-grid" style="display:flex;justify-content:space-between;align-items:flex-start;">
    <div class="top-left" style="text-align:center;width:46%;font-size:11px;">
      <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10.5px;">ក្រសួងអប់រំ យុវជន និងកីឡា</div>
      <div>${escapeHtml(orgInfo.parentOrg)} ${escapeHtml(orgInfo.district)}</div>
      <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10.5px;">${escapeHtml(orgInfo.orgName)}</div>
      <div class="doc-num" style="margin-top:6px;font-size:11px;">លេខ៖ ${escapeHtml(directive.docNumber)}</div>
    </div>
    <div class="top-right" style="text-align:center;width:46%;">
      <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:12px;">ព្រះរាជាណាចក្រកម្ពុជា</div>
      <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:11px;">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
      <div style="letter-spacing:3px;font-size:11px;margin-top:2px;">────────</div>
    </div>
  </div>

  <div class="title-block" style="text-align:center;margin:12px 0;">
    <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:13px;">លិខិតបង្គាប់ការ</div>
    <div style="font-weight:700;margin-top:4px;">${escapeHtml(directive.title)}</div>
  </div>

  <div style="margin-bottom:8px;">${refHtml}</div>

  <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;text-align:center;font-size:11.5px;margin:10px 0 6px;">សម្រេច</div>

  <div>
    <span class="article-hdr" style="font-weight:700;">ប្រការ ១.- </span>${escapeHtml(directive.article1Intro)}
  </div>
  <table style="width:100%;border-collapse:collapse;margin:8px 0 10px;font-size:10.5px;">
    <thead>
      <tr>
        <th style="border:1px solid #334155;padding:4px 5px;background:#f1f5f9;text-align:center;font-weight:700;width:30px;">ល.រ</th>
        <th style="border:1px solid #334155;padding:4px 6px;background:#f1f5f9;text-align:center;font-weight:700;">គោត្តនាម-នាម</th>
        <th style="border:1px solid #334155;padding:4px 5px;background:#f1f5f9;text-align:center;font-weight:700;width:36px;">ភេទ</th>
        <th style="border:1px solid #334155;padding:4px 5px;background:#f1f5f9;text-align:center;font-weight:700;width:64px;">ថ្នាក់/មុខងារ</th>
        <th style="border:1px solid #334155;padding:4px 5px;background:#f1f5f9;text-align:center;font-weight:700;width:72px;">ថ្នាក់តួនាទី</th>
        <th style="border:1px solid #334155;padding:4px 5px;background:#f1f5f9;text-align:center;font-weight:700;width:82px;">តួនាទី</th>
        <th style="border:1px solid #334155;padding:4px 6px;background:#f1f5f9;text-align:center;font-weight:700;">ផ្នែកទទួលបន្ទុក</th>
      </tr>
    </thead>
    <tbody>
      ${
        memberRows ||
        '<tr><td colspan="7" style="border:1px solid #334155;text-align:center;padding:12px;">មិនទាន់មានសមាជិកភ្ជាប់ក្នុងលិខិតបង្គាប់ការ</td></tr>'
      }
    </tbody>
  </table>

  <div style="margin-top:8px;">
    <div class="article-hdr" style="font-weight:700;">ប្រការ ២.- តួនាទី និងភារកិច្ច</div>
    ${dutiesHtml}
  </div>

  <div style="margin-top:8px;">
    <span class="article-hdr" style="font-weight:700;">ប្រការ ៣.- </span>${escapeHtml(directive.article3Effect)}
  </div>

  <div class="footer-grid" style="display:flex;justify-content:space-between;align-items:flex-start;margin-top:20px;page-break-inside:avoid;">
    <div class="copy-box" style="width:48%;font-size:10px;line-height:1.5;">
      <div style="font-weight:700;text-decoration:underline;margin-bottom:3px;">ចម្លងជូន៖</div>
      ${copyHtml}
    </div>
    <div class="sig-box" style="width:48%;text-align:center;">
      <div style="font-size:10.5px;">${escapeHtml(directive.lunarDate)}</div>
      <div style="font-size:10.5px;margin-top:2px;">${escapeHtml(directive.solarDate)}</div>
      <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:11px;margin-top:6px;">${escapeHtml(directive.signTitle)}</div>
      <div style="height:54px;"></div>
      <div style="font-weight:700;font-size:11.5px;">${escapeHtml(directive.signName)}</div>
    </div>
  </div>`;
}

export function printYouthCouncilDirective(
  directive: YouthCouncilDirective,
  members: YouthCouncilMember[],
  orgInfo: OrgInfo,
  highlightMemberId?: string
): void {
  const inner = buildDirectiveBodyInnerHtml(directive, members, orgInfo, highlightMemberId);
  const html = `<!DOCTYPE html>
<html lang="km">
<head>
  ${COMMON_PRINT_HEAD}
  <title>លិខិតបង្គាប់ការ — ${escapeHtml(directive.docNumber)}</title>
  <style>
    @page { size: A4 portrait; margin: 14mm 15mm 16mm 18mm; }
    body { font-family: 'Khmer OS Siemreap', 'Siemreap', serif; color: #0f172a; font-size: 11.5px; line-height: 1.6; margin: 0; }
    .moul { font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #334155; padding: 4px 6px; }
  </style>
</head>
<body>
  ${inner}
</body>
</html>`;
  printHtmlViaHiddenIframe(html);
}

export async function exportYouthCouncilDirectivePdf(
  directive: YouthCouncilDirective,
  members: YouthCouncilMember[],
  orgInfo: OrgInfo,
  options?: { highlightMemberId?: string; filename?: string }
): Promise<void> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore
    }
  }

  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-10000px';
  host.style.top = '0';
  host.style.width = '794px';
  host.style.background = '#ffffff';
  host.style.color = '#0f172a';
  host.style.padding = '36px 42px';
  host.style.boxSizing = 'border-box';
  host.style.fontFamily = "'Khmer OS Siemreap', 'Siemreap', serif";
  host.style.fontSize = '12px';
  host.style.lineHeight = '1.65';
  host.innerHTML = buildDirectiveBodyInnerHtml(
    directive,
    members,
    orgInfo,
    options?.highlightMemberId
  );

  // Ensure every table cell preserves border styling in html2canvas-pro
  host.querySelectorAll<HTMLElement>('td, th').forEach((cell) => {
    cell.style.border = '1px solid #334155';
    cell.style.padding = '5px 6px';
  });

  document.body.appendChild(host);
  try {
    await waitForImagesAndPrewarmProxies(host);
    const canvas = await html2canvas(host, {
      scale: 2,
      useCORS: true,
      allowTaint: false,
      backgroundColor: '#ffffff',
      logging: false,
      width: 794,
      windowWidth: 860,
      onclone: (_doc, clonedEl) => {
        rewriteExternalImagesToProxy(clonedEl);
      },
    });

    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const margin = 8;
    const usableWidth = pageWidth - margin * 2;
    const usableHeight = pageHeight - margin * 2;
    const pxPerMm = canvas.width / usableWidth;
    const sliceHeightPx = Math.max(1, Math.floor(usableHeight * pxPerMm));

    let offsetY = 0;
    let pageIndex = 0;
    while (offsetY < canvas.height) {
      const currentSliceH = Math.min(sliceHeightPx, canvas.height - offsetY);
      const sliceCanvas = document.createElement('canvas');
      sliceCanvas.width = canvas.width;
      sliceCanvas.height = currentSliceH;
      const ctx = sliceCanvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
        ctx.drawImage(
          canvas,
          0,
          offsetY,
          canvas.width,
          currentSliceH,
          0,
          0,
          canvas.width,
          currentSliceH
        );
      }
      if (pageIndex > 0) pdf.addPage();
      const renderH = currentSliceH / pxPerMm;
      pdf.addImage(
        sliceCanvas.toDataURL('image/jpeg', 0.94),
        'JPEG',
        margin,
        margin,
        usableWidth,
        renderH
      );
      offsetY += currentSliceH;
      pageIndex++;
    }

    const safeDocNum = (directive.docNumber || 'directive')
      .replace(/[\\/:*?"<>|\s.]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const fileName =
      options?.filename ||
      `លិខិតបង្គាប់ការ_ក្រុមប្រឹក្សាកុមារ-យុវជន_${safeDocNum || directive.academicYear}.pdf`;
    pdf.save(fileName);
  } finally {
    if (host.parentNode) host.parentNode.removeChild(host);
  }
}

export async function printYouthCouncilBadgesA4(
  members: YouthCouncilMember[],
  orgInfo: OrgInfo,
  academicYear: string,
  baseUrl: string
): Promise<void> {
  const khYear = toKhmerAcademicYear(academicYear);
  const itemsWithQr = await Promise.all(
    members.map(async (m) => {
      const verifyUrl = `${baseUrl.replace(/\/$/, '')}/?councilMember=${encodeURIComponent(m.memberCode)}`;
      const qrDataUrl = await QRCode.toDataURL(verifyUrl, {
        width: 240,
        margin: 1,
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      return { member: m, qrDataUrl };
    })
  );

  const pages: Array<typeof itemsWithQr> = [];
  for (let i = 0; i < itemsWithQr.length; i += 6) {
    pages.push(itemsWithQr.slice(i, i + 6));
  }

  const renderCard = (item: (typeof itemsWithQr)[number]) => {
    const { member: m, qrDataUrl } = item;
    const isYouth = m.branch === 'YOUTH';
    const isAdv = m.branch === 'ADVISORY';
    const accent = isAdv ? '#0f172a' : isYouth ? '#1e3a8a' : '#0f766e';
    const branchBanner = isAdv
      ? 'ក្រុមប្រឹក្សាភិបាល'
      : isYouth
        ? 'ក្រុមប្រឹក្សាយុវជនកម្ពុជា'
        : 'ក្រុមប្រឹក្សាកុមារកម្ពុជា';
    const initials = (m.fullName || 'ស').trim().slice(0, 2);

    return `
    <div class="badge-card">
      <div class="lanyard-slot"></div>
      <div class="badge-header" style="background:${accent};">
        <div class="org-sub">${escapeHtml(orgInfo.orgName)}</div>
        <div class="branch-title moul">${escapeHtml(branchBanner)}</div>
        <div class="yr-label">ឆ្នាំសិក្សា ${escapeHtml(khYear)}</div>
      </div>
      <div class="badge-body">
        <div class="photo-wrap">
          ${
            m.photo
              ? `<img src="${escapeHtml(m.photo)}" alt="" class="photo-img" />`
              : `<div class="photo-fallback" style="color:${accent};border-color:${accent};">${escapeHtml(initials)}</div>`
          }
        </div>
        <div class="member-name">${escapeHtml(m.fullName)}</div>
        <div class="member-role" style="color:${accent};">${escapeHtml(m.role)}</div>
        <div class="member-meta">
          ${escapeHtml(m.className || '-')}${m.sectorId ? ` · ${escapeHtml(getSectorName(m.sectorId))}` : ''}
        </div>
        <div class="qr-row">
          <img src="${qrDataUrl}" alt="QR" class="qr-img" />
          <div class="qr-info">
            <div class="code-lbl">លេខសម្គាល់សមាជិក</div>
            <div class="code-val">${escapeHtml(m.memberCode)}</div>
            <div class="scan-hint">ស្កែន QR ដើម្បីផ្ទៀងផ្ទាត់តួនាទីផ្លូវការ</div>
          </div>
        </div>
      </div>
    </div>`;
  };

  const pagesHtml = pages
    .map(
      (page) => `
      <div class="a4-page">
        ${page.map(renderCard).join('')}
      </div>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html lang="km">
<head>
  ${COMMON_PRINT_HEAD}
  <title>ផ្លាកឈ្មោះសមាជិកក្រុមប្រឹក្សាកុមារ-យុវជន (QR)</title>
  <style>
    @page { size: A4 portrait; margin: 8mm; }
    * { box-sizing: border-box; }
    body { font-family: 'Khmer OS Siemreap', 'Siemreap', serif; margin: 0; color: #0f172a; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .moul { font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif; }
    .a4-page {
      display: grid;
      grid-template-columns: repeat(3, 61mm);
      grid-template-rows: repeat(2, 92mm);
      gap: 4mm;
      justify-content: center;
      align-content: start;
      page-break-after: always;
    }
    .a4-page:last-child { page-break-after: auto; }
    .badge-card {
      width: 61mm;
      height: 92mm;
      border: 1px dashed #64748b;
      border-radius: 4mm;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      position: relative;
      background: #fff;
    }
    .lanyard-slot {
      position: absolute;
      top: 2.2mm;
      left: 50%;
      transform: translateX(-50%);
      width: 11mm;
      height: 2.2mm;
      border-radius: 2mm;
      background: rgba(255,255,255,0.85);
      z-index: 2;
    }
    .badge-header {
      color: #fff;
      text-align: center;
      padding: 5.5mm 2.5mm 3mm;
    }
    .org-sub { font-size: 7.5px; opacity: 0.92; }
    .branch-title { font-size: 8.5px; margin-top: 1px; line-height: 1.45; }
    .yr-label { font-size: 7px; opacity: 0.85; margin-top: 1px; }
    .badge-body {
      flex: 1;
      padding: 2.5mm 3mm 2.5mm;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
    }
    .photo-wrap { margin-top: 0.5mm; }
    .photo-img {
      width: 21mm;
      height: 25mm;
      object-fit: cover;
      border-radius: 2mm;
      border: 1px solid #cbd5e1;
    }
    .photo-fallback {
      width: 21mm;
      height: 25mm;
      border-radius: 2mm;
      border: 1.5px solid #1e3a8a;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 700;
      font-size: 16px;
      background: #f8fafc;
    }
    .member-name { font-weight: 700; font-size: 11px; margin-top: 1.8mm; line-height: 1.25; }
    .member-role { font-weight: 700; font-size: 9.5px; margin-top: 0.6mm; }
    .member-meta { font-size: 7.5px; color: #475569; margin-top: 0.6mm; line-height: 1.3; max-height: 7.5mm; overflow: hidden; }
    .qr-row {
      margin-top: auto;
      width: 100%;
      border-top: 1px solid #e2e8f0;
      padding-top: 2mm;
      display: flex;
      align-items: center;
      gap: 2.5mm;
      text-align: left;
    }
    .qr-img { width: 17mm; height: 17mm; flex-shrink: 0; }
    .qr-info { flex: 1; min-width: 0; }
    .code-lbl { font-size: 6.5px; color: #64748b; }
    .code-val { font-family: monospace; font-weight: 700; font-size: 8.5px; color: #0f172a; }
    .scan-hint { font-size: 6.5px; color: #475569; line-height: 1.25; margin-top: 1px; }
  </style>
</head>
<body>
  ${pagesHtml}
</body>
</html>`;
  printHtmlViaHiddenIframe(html);
}

export function printYouthCouncilPlan(
  plans: YouthCouncilPlanItem[],
  periodLabel: string,
  orgInfo: OrgInfo,
  academicYear: string
): void {
  const khYear = toKhmerAcademicYear(academicYear);
  const rowsHtml = plans
    .map(
      (p, idx) => `
      <tr>
        <td style="text-align:center;">${toKhmerNum(idx + 1)}</td>
        <td style="text-align:center;">
          <div style="font-weight:700;">${escapeHtml(p.subPeriod)}</div>
          ${p.dateRange ? `<div style="font-size:9.5px;color:#475569;">${escapeHtml(p.dateRange)}</div>` : ''}
        </td>
        <td style="font-weight:700;">${escapeHtml(p.title)}</td>
        <td>${escapeHtml(p.sectorId ? getSectorName(p.sectorId) : 'រួមទាំង ៨ ផ្នែក')}</td>
        <td>${escapeHtml(getBranchShortLabel(p.branch))}</td>
        <td>${escapeHtml(p.responsible)}</td>
        <td>${escapeHtml(p.expectedOutput)}</td>
        <td>${escapeHtml(p.resources || '-')}</td>
        <td style="text-align:center;font-weight:700;">${escapeHtml(p.status)}</td>
      </tr>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html lang="km">
<head>
  ${COMMON_PRINT_HEAD}
  <title>${escapeHtml(periodLabel)} — ក្រុមប្រឹក្សាកុមារ-យុវជន</title>
  <style>
    @page { size: A4 landscape; margin: 11mm; }
    body { font-family: 'Khmer OS Siemreap', 'Siemreap', serif; color: #0f172a; font-size: 10.5px; line-height: 1.45; margin: 0; }
    .moul { font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif; }
    .top-grid { display: flex; justify-content: space-between; margin-bottom: 8px; }
    .title-bar { text-align: center; margin: 6px 0 10px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #334155; padding: 4px 6px; vertical-align: top; }
    th { background: #f1f5f9; text-align: center; font-weight: 700; }
    .sigs { display: flex; justify-content: space-between; margin-top: 20px; page-break-inside: avoid; }
    .sig-box { width: 38%; text-align: center; }
  </style>
</head>
<body>
  <div class="top-grid">
    <div style="text-align:center;">
      <div class="moul" style="font-size:10px;">ក្រសួងអប់រំ យុវជន និងកីឡា</div>
      <div>${escapeHtml(orgInfo.parentOrg)} ${escapeHtml(orgInfo.district)}</div>
      <div style="font-weight:700;">${escapeHtml(orgInfo.orgName)}</div>
    </div>
    <div style="text-align:center;">
      <div class="moul" style="font-size:11px;">ព្រះរាជាណាចក្រកម្ពុជា</div>
      <div class="moul" style="font-size:10px;">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
    </div>
  </div>
  <div class="title-bar">
    <div class="moul" style="font-size:12.5px;">${escapeHtml(periodLabel)} ក្រុមប្រឹក្សាកុមារ និងយុវជនកម្ពុជា</div>
    <div style="font-weight:700;margin-top:2px;">ឆ្នាំសិក្សា ${escapeHtml(khYear)}</div>
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:28px;">ល.រ</th>
        <th style="width:88px;">កាលបរិច្ឆេទ / ដំណាក់កាល</th>
        <th>សកម្មភាពគោល</th>
        <th style="width:118px;">ផ្នែកជំនាញ</th>
        <th style="width:74px;">សាខា</th>
        <th style="width:110px;">អ្នកទទួលខុសត្រូវ</th>
        <th style="width:155px;">លទ្ធផលរំពឹងទុក</th>
        <th style="width:96px;">ធនធាន/ថវិកា</th>
        <th style="width:70px;">ស្ថានភាព</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="9" style="text-align:center;padding:16px;">មិនទាន់មានផែនការសកម្មភាព</td></tr>'}
    </tbody>
  </table>
  <div class="sigs">
    <div class="sig-box">
      <div style="margin-top:16px;">បានឃើញ និងឯកភាព</div>
      <div class="moul" style="font-size:10px;margin-top:4px;">នាយក${escapeHtml(orgInfo.orgName)}</div>
    </div>
    <div class="sig-box">
      <div>${escapeHtml(orgInfo.placeShort)}, ថ្ងៃទី...... ខែ............ ឆ្នាំ២០២....</div>
      <div style="font-weight:700;margin-top:4px;">ប្រធានក្រុមប្រឹក្សា / គ្រូទីប្រឹក្សា</div>
    </div>
  </div>
</body>
</html>`;
  printHtmlViaHiddenIframe(html);
}
