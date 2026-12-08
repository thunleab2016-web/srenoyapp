import type { AppSettings, UserSession } from '../types.ts';
import { isLeadershipOrAdmin } from './khmer.ts';

export type SystemFeatureCategory = 'daily' | 'academic' | 'management' | 'system';

export type SystemFeatureAccessMode = 'always' | 'role_assignable' | 'super_admin_only';

export interface SystemFeatureDef {
  id: string;
  label: string;
  category: SystemFeatureCategory;
  accessMode: SystemFeatureAccessMode;
  alwaysVisibleToStaff?: boolean;
  description?: string;
}

/**
 * Single Source of Truth for ALL system modules/features.
 * Whenever a new feature/tab is added here in the future, it automatically
 * appears in the Admin "Role -> Feature Permissions" matrix and works with
 * custom additional roles without requiring manual wiring.
 */
export const SYSTEM_FEATURE_CATALOG: readonly SystemFeatureDef[] = [
  {
    id: 'attendance',
    label: 'ចុះវត្តមាន',
    category: 'daily',
    accessMode: 'always',
    description: 'ចុះវត្តមានប្រចាំថ្ងៃរបស់បុគ្គលិក',
  },
  {
    id: 'announcements',
    label: 'ប្រកាស & ប្រតិទិន',
    category: 'daily',
    accessMode: 'role_assignable',
    description: 'បង្កើត និងគ្រប់គ្រងសេចក្ដីប្រកាស/ប្រតិទិនសាលា',
  },
  {
    id: 'schedule',
    label: 'កាលវិភាគ',
    category: 'daily',
    accessMode: 'always',
    description: 'កាលវិភាគបុគ្គលិក និងថ្នាក់រៀន',
  },
  {
    id: 'workhours',
    label: 'ម៉ោងធ្វើការ',
    category: 'daily',
    accessMode: 'always',
    description: 'ម៉ោងធ្វើការប្រចាំថ្ងៃ និងរបាយការណ៍ម៉ោង',
  },
  {
    id: 'leave',
    label: 'សុំច្បាប់',
    category: 'daily',
    accessMode: 'always',
    description: 'ស្នើសុំច្បាប់ឈប់សម្រាក',
  },
  {
    id: 'mission',
    label: 'បេសកកម្ម',
    category: 'daily',
    accessMode: 'always',
    description: 'កត់ត្រាបេសកកម្មបុគ្គលិក',
  },
  {
    id: 'homeroom',
    label: 'គ្រូបន្ទុកថ្នាក់',
    category: 'academic',
    accessMode: 'role_assignable',
    description: 'ព័ត៌មានសិស្ស វត្តមាន សុខភាព និងវិន័យសិស្ស',
  },
  {
    id: 'youthcouncil',
    label: 'ក្រុមប្រឹក្សាកុមារ-យុវជន',
    category: 'academic',
    accessMode: 'role_assignable',
    description: 'គ្រប់គ្រងរចនាសម្ព័ន្ធ បញ្ជីឈ្មោះ និងផ្លាក QR ក្រុមប្រឹក្សា',
  },
  {
    id: 'secschool',
    label: 'តារាង SEC_School',
    category: 'academic',
    accessMode: 'role_assignable',
    description: 'ទិន្នន័យ និងរបាយការណ៍ SEC_School',
  },
  {
    id: 'scholarship',
    label: 'សិស្សអាហារូបករណ៍',
    category: 'academic',
    accessMode: 'role_assignable',
    description: 'គ្រប់គ្រងបញ្ជីឈ្មោះសិស្សអាហារូបករណ៍ និងបណ្ណក្រីក្រ',
  },
  {
    id: 'library',
    label: 'បណ្ណាល័យ (សិទ្ធិបណ្ណារក្ស)',
    category: 'academic',
    accessMode: 'role_assignable',
    alwaysVisibleToStaff: true,
    description: 'បើកសិទ្ធិគ្រប់គ្រងបណ្ណាល័យ ខ្ចី-សង និងអនុម័តសំណើ',
  },
  {
    id: 'techinspect',
    label: 'បច្ចេកទេស/អធិការកិច្ច',
    category: 'academic',
    accessMode: 'role_assignable',
    description: 'លិខិតបង្គាប់ការ ផែនការ និងឧបករណ៍អធិការកិច្ច ៨៩ សូចនាករ',
  },
  {
    id: 'teacherinspect',
    label: 'កំណត់ត្រាអធិការកិច្ច',
    category: 'academic',
    accessMode: 'always',
    description: 'កំណត់ត្រា និងលទ្ធផលអធិការកិច្ចផ្ទាល់ខ្លួន',
  },
  {
    id: 'requests',
    label: 'ស្នើសុំថវិកា / សម្ភារៈ',
    category: 'management',
    accessMode: 'always',
    description: 'ពាក្យស្នើសុំថវិកា ឬសម្ភារៈ',
  },
  {
    id: 'finance',
    label: 'គណនេយ្យ & ហិរញ្ញវត្ថុ',
    category: 'management',
    accessMode: 'role_assignable',
    description: 'ផែនការចំណាយ សៀវភៅសាច់ប្រាក់ និងរបាយការណ៍ MEF/MoEYS',
  },
  {
    id: 'stateproperty',
    label: 'ទ្រព្យសម្បត្តិរដ្ឋ',
    category: 'management',
    accessMode: 'role_assignable',
    description: 'សៀវភៅបញ្ជីសារពើភណ្ឌទ្រព្យសម្បត្តិរដ្ឋ & QR',
  },
  {
    id: 'reports',
    label: 'រាយការណ៍',
    category: 'management',
    accessMode: 'always',
    description: 'របាយការណ៍ការងារប្រចាំខែ',
  },
  {
    id: 'suggestions',
    label: 'សំណូមពរ',
    category: 'management',
    accessMode: 'always',
    description: 'ផ្ញើសំណូមពរ និងមតិយោបល់',
  },
  {
    id: 'infor',
    label: 'ព័ត៌មានបុគ្គលិក',
    category: 'management',
    accessMode: 'always',
    description: 'មើល និងបំពេញប្រវត្តិរូបបុគ្គលិក',
  },
  {
    id: 'gsheets',
    label: 'Google Sheets',
    category: 'system',
    accessMode: 'role_assignable',
    description: 'ភ្ជាប់ និងធ្វើសមកាលកម្មទិន្នន័យជាមួយ Google Sheets',
  },
  {
    id: 'gslides',
    label: 'Google Slides',
    category: 'system',
    accessMode: 'super_admin_only',
    description: 'បង្កើតស្លាយរបាយការណ៍សាលា (Super Admin)',
  },
  {
    id: 'attreport',
    label: 'របាយការណ៍វត្តមាន',
    category: 'system',
    accessMode: 'role_assignable',
    description: 'របាយការណ៍វត្តមានផ្លូវការ និងច្រោះទិន្នន័យបុគ្គលិកសរុប',
  },
  {
    id: 'meetings',
    label: 'កំណត់ប្រជុំ',
    category: 'system',
    accessMode: 'role_assignable',
    description: 'បង្កើតកិច្ចប្រជុំ បញ្ជីវត្តមាន និងកំណត់ហេតុប្រជុំ',
  },
  {
    id: 'usagelogs',
    label: 'តាមដានប្រើប្រាស់',
    category: 'system',
    accessMode: 'super_admin_only',
    description: 'កំណត់ត្រាការប្រើប្រាស់ប្រព័ន្ធ (Super Admin)',
  },
  {
    id: 'masterdata',
    label: 'Master Data',
    category: 'system',
    accessMode: 'super_admin_only',
    description: 'គ្រប់គ្រងទិន្នន័យស្នូលប្រព័ន្ធ (Super Admin)',
  },
] as const;

export const FEATURE_CATEGORY_LABELS: Record<SystemFeatureCategory, string> = {
  daily: 'ការងារប្រចាំថ្ងៃ',
  academic: 'សិក្សាធិការ សិស្ស & បច្ចេកទេស',
  management: 'ហិរញ្ញវត្ថុ សម្ភារៈ & រដ្ឋបាល',
  system: 'របាយការណ៍ កិច្ចប្រជុំ & ប្រព័ន្ធ',
};

export const VALID_SYSTEM_FEATURE_IDS = new Set<string>(
  SYSTEM_FEATURE_CATALOG.map((f) => f.id)
);

export const ASSIGNABLE_SYSTEM_FEATURES: readonly SystemFeatureDef[] =
  SYSTEM_FEATURE_CATALOG.filter((f) => f.accessMode === 'role_assignable');

export const ALWAYS_PUBLIC_FEATURES: readonly SystemFeatureDef[] =
  SYSTEM_FEATURE_CATALOG.filter((f) => f.accessMode === 'always');

export const DEFAULT_ADDITIONAL_ROLES = [
  'ប្រធានក្រុមបច្ចេកទេស',
  'អនុប្រធានក្រុមបច្ចេកទេស',
  'ទទួលបន្ទុកក្រុមប្រឹក្សាកុមារ-យុវជន',
  'ទទួលបន្ទុក សសយក',
  'ទទួលបន្ទុកកាកបាទក្រហម',
  'ទទួលបន្ទុកការងារគ្រប់គ្រង និងបង្រៀនកុំព្យូទ័រ',
  'ទទួលបន្ទុកបណ្ណាល័យ',
  'ទទួលបន្ទុកការងារបន្ទប់ពិសោធន៍(រូប,គីមី,ជីវៈ)',
  'ទទួលបន្ទុកការងារសុខភាព',
  'ទទួលបន្ទុកការងារពិគ្រោះយោបល់',
  'ទទួលបន្ទុកការងារវិន័យ និងសណ្ដាប់ធ្នាប់',
  'ទទួលបន្ទុកការងារអនាម័យ និងបរិស្ថាន',
  'ទទួលបន្ទុកការងារអប់រំកាយនិងកីឡា',
  'ទទួលបន្ទុកការងារអប់រំបំណិនជីវិត',
  'ទទួលបន្ទុកការងារកសិកម្ម',
] as const;

export const DEFAULT_ADDITIONAL_ROLE_PERMISSIONS: Record<string, string[]> = {
  'ប្រធានក្រុមបច្ចេកទេស': ['techinspect', 'meetings', 'homeroom', 'announcements'],
  'អនុប្រធានក្រុមបច្ចេកទេស': ['techinspect', 'meetings', 'homeroom'],
  'ទទួលបន្ទុកក្រុមប្រឹក្សាកុមារ-យុវជន': ['youthcouncil', 'announcements'],
  'ទទួលបន្ទុក សសយក': ['youthcouncil', 'announcements'],
  'ទទួលបន្ទុកកាកបាទក្រហម': ['youthcouncil', 'announcements'],
  'ទទួលបន្ទុកការងារគ្រប់គ្រង និងបង្រៀនកុំព្យូទ័រ': ['secschool', 'gsheets'],
  'ទទួលបន្ទុកបណ្ណាល័យ': ['library'],
  'ទទួលបន្ទុកការងារបន្ទប់ពិសោធន៍(រូប,គីមី,ជីវៈ)': ['stateproperty'],
  'ទទួលបន្ទុកការងារសុខភាព': ['homeroom'],
  'ទទួលបន្ទុកការងារពិគ្រោះយោបល់': ['homeroom', 'scholarship', 'announcements'],
  'ទទួលបន្ទុកការងារវិន័យ និងសណ្ដាប់ធ្នាប់': ['homeroom', 'announcements'],
  'ទទួលបន្ទុកការងារអនាម័យ និងបរិស្ថាន': ['announcements'],
  'ទទួលបន្ទុកការងារអប់រំកាយនិងកីឡា': ['announcements'],
  'ទទួលបន្ទុកការងារអប់រំបំណិនជីវិត': ['announcements'],
  'ទទួលបន្ទុកការងារកសិកម្ម': ['announcements'],
};

const ASSIGNABLE_ID_SET = new Set<string>(ASSIGNABLE_SYSTEM_FEATURES.map((f) => f.id));

export type RoleSettingsSlice = Pick<
  AppSettings,
  'customAdditionalRoles' | 'additionalRolePermissions'
>;

export function normalizeRoleName(role: string): string {
  return String(role || '').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
}

export function getAllAdditionalRoles(settings?: RoleSettingsSlice | null): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const pushRole = (raw: string) => {
    const clean = normalizeRoleName(raw);
    if (!clean || clean === 'ផ្សេងៗ' || seen.has(clean)) return;
    seen.add(clean);
    out.push(clean);
  };

  for (const r of DEFAULT_ADDITIONAL_ROLES) pushRole(r);
  if (Array.isArray(settings?.customAdditionalRoles)) {
    for (const r of settings.customAdditionalRoles) pushRole(r);
  }
  if (settings?.additionalRolePermissions && typeof settings.additionalRolePermissions === 'object') {
    for (const r of Object.keys(settings.additionalRolePermissions)) pushRole(r);
  }
  return out;
}

export function getEffectiveRolePermissionsMap(
  settings?: RoleSettingsSlice | null
): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  const allRoles = getAllAdditionalRoles(settings);
  const saved = settings?.additionalRolePermissions;

  for (const role of allRoles) {
    if (saved && Object.prototype.hasOwnProperty.call(saved, role) && Array.isArray(saved[role])) {
      result[role] = Array.from(
        new Set(saved[role].map((id) => String(id || '').trim()).filter((id) => ASSIGNABLE_ID_SET.has(id)))
      );
    } else if (DEFAULT_ADDITIONAL_ROLE_PERMISSIONS[role]) {
      result[role] = DEFAULT_ADDITIONAL_ROLE_PERMISSIONS[role].filter((id) => ASSIGNABLE_ID_SET.has(id));
    } else {
      result[role] = [];
    }
  }
  return result;
}

export function resolveAllowedTabsForRoles(
  roles: string[] | undefined,
  settings?: RoleSettingsSlice | null,
  additionalRoleOther?: string
): string[] {
  const permMap = getEffectiveRolePermissionsMap(settings);
  const roleSet = new Set<string>();

  for (const r of roles || []) {
    const clean = normalizeRoleName(r);
    if (clean && clean !== 'ផ្សេងៗ') roleSet.add(clean);
  }

  if (additionalRoleOther) {
    const tokens = String(additionalRoleOther)
      .split(/[,;\n]+/)
      .map((s) => normalizeRoleName(s))
      .filter(Boolean);
    for (const tok of tokens) {
      if (permMap[tok]) roleSet.add(tok);
    }
  }

  const tabs = new Set<string>();
  for (const roleName of roleSet) {
    const granted = permMap[roleName];
    if (!granted) continue;
    for (const tabId of granted) {
      if (ASSIGNABLE_ID_SET.has(tabId)) {
        tabs.add(tabId);
      }
    }
  }
  return Array.from(tabs);
}

export function hasGrantedTab(user: UserSession | null | undefined, tabId: string): boolean {
  return Boolean(user && Array.isArray(user.allowedTabs) && user.allowedTabs.includes(tabId));
}

export function canAccessSystemFeature(
  user: UserSession | null | undefined,
  featureId: string
): boolean {
  if (!user) return false;
  const isSuperAdmin = Boolean(user.isSuperAdmin || user.nameKh === 'Admin');
  if (isSuperAdmin) return true;

  const def = SYSTEM_FEATURE_CATALOG.find((f) => f.id === featureId);
  if (!def) return false;
  if (def.accessMode === 'super_admin_only') return false;
  if (def.accessMode === 'always' || def.alwaysVisibleToStaff) return true;

  if (hasGrantedTab(user, featureId)) return true;

  switch (featureId) {
    case 'announcements':
    case 'youthcouncil':
    case 'secschool':
    case 'scholarship':
    case 'finance':
    case 'stateproperty':
      return isLeadershipOrAdmin(user);
    case 'homeroom':
      return Boolean(
        user.isAdmin ||
          (user.assignedClasses?.length ?? 0) > 0 ||
          (user.teachingClasses?.length ?? 0) > 0
      );
    case 'techinspect':
      return Boolean(user.isAdmin || user.canTechInspect || user.canInspect);
    case 'meetings':
      return Boolean(user.isAdmin || user.canMeetings);
    case 'gsheets':
    case 'attreport':
      return Boolean(user.isAdmin);
    default:
      return Boolean(user.isAdmin);
  }
}

export function getFeatureLabelById(featureId: string): string {
  return SYSTEM_FEATURE_CATALOG.find((f) => f.id === featureId)?.label || featureId;
}
