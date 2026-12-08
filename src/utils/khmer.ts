export const KH_DIGITS = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];

export const KH_MONTHS = [
  'មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា',
  'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ',
];

export const KH_DAYS = ['អាទិត្យ', 'ចន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍'];

export const WORK_DAYS = ['ចន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍', 'អាទិត្យ'];

export const HOUR_SLOTS = [
  '7-8', '8-9', '9-10', '10-11', '11-12',
  '12-13', '13-14', '14-15', '15-16', '16-17',
];

export const TT_DAYS = [
  { k: 'ចន្ទ', dayIdx: '1', n: 'ចន្ទ' },
  { k: 'អង្គារ', dayIdx: '2', n: 'អង្គារ' },
  { k: 'ពុធ', dayIdx: '3', n: 'ពុធ' },
  { k: 'ព្រហស្បតិ៍', dayIdx: '4', n: 'ព្រហស្បតិ៍' },
  { k: 'សុក្រ', dayIdx: '5', n: 'សុក្រ' },
  { k: 'សៅរ៍', dayIdx: '6', n: 'សៅរ៍' },
  { k: 'អាទិត្យ', dayIdx: '0', n: 'អាទិត្យ' },
];

export const TT_SUBJECTS = [
  'ភាសាខ្មែរ',
  'គណិតវិទ្យា',
  'រូបវិទ្យា',
  'គីមីវិទ្យា',
  'ជីវៈវិទ្យា',
  'ផែនដី-បរិស្ថាន',
  'ភូមិវិទ្យា',
  'ប្រវត្តិវិទ្យា',
  'សីលធម៌-ពលរដ្ឋ',
  'ភាសាអង់គ្លេស',
  'ICT',
  'កីឡា',
  'បំណិនជីវិត',
  'សុខភាពសិក្សា',
  'កសិកម្ម',
  'រដ្ឋបាល',
  'ប្រចាំការ',
  'ផ្សេងៗ',
];

export const TT_CLASSES = [
  '7A', '7B', '7C', '7D', '7E', '7F', '7G',
  '8A', '8B', '8C', '8D', '8E', '8F',
  '9A', '9B', '9C', '9D',
  '10A', '10B', '10C', '10D',
  '11A', '11B', '11C',
  '12A', '12B', '12C',
];

export function normalizeClassCode(raw?: string | null): string {
  if (!raw) return '';
  const khToEn = String(raw).replace(/[០-៩]/g, (ch) => {
    const idx = KH_DIGITS.indexOf(ch);
    return idx >= 0 ? String(idx) : ch;
  });
  return khToEn.replace(/\s+/g, '').toUpperCase();
}

export function formatClassKhDisplay(raw?: string | null): string {
  const norm = normalizeClassCode(raw);
  if (!norm) return '';
  return norm.replace(/\d/g, (d) => KH_DIGITS[Number(d)] ?? d);
}

export const SESSION_OPTIONS: Array<{ value: 'ពេលព្រឹក' | 'ពេលរសៀល' | 'ពេញមួយថ្ងៃ'; label: string }> = [
  { value: 'ពេលព្រឹក', label: '🌅 ពេលព្រឹក (គិតស្មើ ១ ថ្ងៃ)' },
  { value: 'ពេលរសៀល', label: '☀️ ពេលរសៀល (គិតស្មើ ១ ថ្ងៃ)' },
  { value: 'ពេញមួយថ្ងៃ', label: '📅 ពេញមួយថ្ងៃ (១ ថ្ងៃ)' },
];

export const HM_FAM_TYPES = [
  'គ្រួសារទើបផ្លាស់ទីលំនៅ',
  'គ្រួសារលែងលះ នៅជាមួយឪពុក',
  'គ្រួសារលែងលះ នៅជាមួយម្ដាយ',
  'គ្រួសារលែងលះ នៅជាមួយសាច់ញាតិ',
  'ឪពុកធ្វើចំណាកស្រុក',
  'ម្ដាយធ្វើចំណាកស្រុក',
  'ឪពុកម្ដាយចំណាកស្រុក',
  'ជាគ្រួសារមានផ្ទុកមេរោគ HIV',
  'គ្រួសារមានអំពើហឹង្សារញឹកញាប់',
];

export const HM_GRADES = ['A', 'B', 'C', 'D', 'E', 'F', 'X'];

export const TI_45_INDICATORS = [
  {
    sec: 1,
    title: '១. រដ្ឋបាលថ្នាក់រៀន (១០ ពិន្ទុ)',
    items: [
      'ការតុបតែង', 'អនាម័យថ្នាក់', 'តារាងផ្សេងៗ', 'ការរៀបចំតុបង្គុយ',
      'សៀវភៅសម្រង់វត្តមានសិស្ស', 'សៀវភៅសម្រង់អត្ថបទ', 'សៀវភៅវេន',
      'បញ្ជីពិន្ទុសិស្ស', 'បញ្ជីហៅឈ្មោះសិស្ស', 'សៀវភៅតាមដានការសិក្សា',
    ],
  },
  {
    sec: 2,
    title: '២. រដ្ឋបាលគ្រូ (១៣ ពិន្ទុ)',
    items: [
      'សៀវភៅសេវា ឬកាលវិភាគ', 'សៀវភៅប្រជុំក្រុមបច្ចេកទេស', 'សៀវភៅប្រគល់ទទួលសម្ភារៈ',
      'សៀវភៅអនុសាសន៍', 'សៀវភៅផែនការបង្រៀន', 'សៀវភៅទំនាក់ទំនងមាតាបិតាសិស្ស',
      'កិច្ចតែងការបង្រៀនរៀបចំដោយខ្លួនឯង', 'ចំណងជើង និងខ្លឹមសារមេរៀន',
      'ការកំណត់វត្ថុបំណងមេរៀន', 'ការកំណត់រយៈពេលច្បាស់លាស់',
      'ការត្រៀមសម្ភារឧបទ្ទេស', 'ការចុះទិដ្ឋការបស់នាយកលើគ្រប់ឯកសារ',
      'ការគោរពម៉ោងចូល ម៉ោងចេញច្បាស់លាស់',
    ],
  },
  {
    sec: 3,
    title: '៣. ដំណើរការមេរៀន (២២ ពិន្ទុ)',
    items: [
      'ការពង្រឹងលំនឹងថ្នាក់', 'ការកែសន្លឹកកិច្ចស្វ័យសិក្សាមេរៀនចាស់', 'ការសួរសំណួររំឮកមេរៀនចាស់',
      'ទំនាក់ទំនងមេរៀនប្រចាំថ្ងៃ', 'ដំណើរការមេរៀនប្រចាំថ្ងៃ', 'សកម្មភាពអន្តរកម្មរវាងគ្រូ និងសិស្ស',
      'សកម្មភាពអន្តរកម្មរវាងសិស្ស និងសិស្ស', 'សំណួរបំផុសគំនិត', 'កម្រិតពុទ្ធិនៃសំណួរ (Bloom)',
      'ការបង្រៀនផ្សារភ្ជាប់ទៅនឹងជីវភាពរស់នៅ', 'ការប្រើប្រាស់សម្ភារឧបទេស',
      'ការបង្រៀនស្របតាមតម្រូវការសិស្ស', 'ការពង្រឹងពុទ្ធិ', 'កិច្ចការផ្ទះដោយប្រើសន្លឹកកិច្ចការស្វ័យសិក្សា',
      'ការបញ្ចប់មេរៀនទាន់ពេលវេលា', 'ការសម្រេចវត្ថុបំណងយ៉ាងតិច ៨០%',
      'គោលវិធីសិស្សមជ្ឈមណ្ឌល (ថ្នាក់សកម្ម)', 'ការឆ្លើយតបនឹងបំណែងចែកកម្មវិធីសិក្សា',
      'ឯកសណ្ឋាន និងឥរិយាបថគ្រូ', 'ឯកសណ្ឋាន និងឥរិយាបថសិស្ស',
      'សិស្សមានសៀវភៅសិក្សាគោលគ្រប់គ្នា', 'សិស្សមានសន្លឹកកិច្ចការស្វ័យសិក្សាគ្រប់គ្នា',
    ],
  },
];

export const KH_ANIMALS = ['ជូត', 'ឆ្លូវ', 'ខាល', 'ថោះ', 'រោង', 'ម្សាញ់', 'មមី', 'មមែ', 'វក', 'រកា', 'ច', 'កុរ'];
export const KH_SAKS = ['សំរឹទ្ធិស័ក', 'ឯកស័ក', 'ទោស័ក', 'ត្រីស័ក', 'ចត្វាស័ក', 'បញ្ចស័ក', 'ឆស័ក', 'សប្តស័ក', 'អដ្ឋស័ក', 'នព្វស័ក'];

export function toKhmerNum(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\d/g, (d) => KH_DIGITS[Number(d)] ?? d);
}

export function getCambodiaNowParts(date: Date = new Date()): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
  ymd: string;
  hhmm: string;
  hhmmss: string;
  mins: number;
} {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Phnom_Penh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
      hour12: false,
    }).formatToParts(date);
    const map: Record<string, string> = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    const wkMap: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    };
    const year = parseInt(map.year, 10) || date.getFullYear();
    const month = parseInt(map.month, 10) || date.getMonth() + 1;
    const day = parseInt(map.day, 10) || date.getDate();
    const hourRaw = parseInt(map.hour, 10);
    const hour = Number.isNaN(hourRaw) ? date.getHours() : hourRaw === 24 ? 0 : hourRaw;
    const minute = parseInt(map.minute, 10) || 0;
    const second = parseInt(map.second, 10) || 0;
    const weekday = wkMap[map.weekday] ?? date.getDay();
    const hh = String(hour).padStart(2, '0');
    const mm = String(minute).padStart(2, '0');
    const ss = String(second).padStart(2, '0');
    return {
      year,
      month,
      day,
      hour,
      minute,
      second,
      weekday,
      ymd: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      hhmm: `${hh}:${mm}`,
      hhmmss: `${hh}:${mm}:${ss}`,
      mins: hour * 60 + minute,
    };
  } catch {
    const hour = date.getHours();
    const minute = date.getMinutes();
    const second = date.getSeconds();
    const hh = String(hour).padStart(2, '0');
    const mm = String(minute).padStart(2, '0');
    const ss = String(second).padStart(2, '0');
    return {
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
      hour,
      minute,
      second,
      weekday: date.getDay(),
      ymd: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`,
      hhmm: `${hh}:${mm}`,
      hhmmss: `${hh}:${mm}:${ss}`,
      mins: hour * 60 + minute,
    };
  }
}

export function extractQrToken(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    if (/^https?:\/\//i.test(s) || s.includes('?qr=') || s.includes('&qr=')) {
      const url = new URL(s.startsWith('http') ? s : `https://local.app/${s.replace(/^\//, '')}`);
      const q = url.searchParams.get('qr');
      if (q && q.trim()) return q.trim();
    }
  } catch {
    // fallback to raw token
  }
  return s;
}

export function getTodayYMDLocal(): string {
  return getCambodiaNowParts().ymd;
}

export function formatKhmerDate(ymd: string): string {
  if (!ymd) return '';
  const parts = ymd.split('-').map((n) => parseInt(n, 10));
  if (parts.length !== 3 || parts.some(Number.isNaN)) return ymd;
  const [y, m, d] = parts;
  return `ថ្ងៃទី${toKhmerNum(d)} ខែ${KH_MONTHS[m - 1] || m} ឆ្នាំ${toKhmerNum(y)}`;
}

export function formatDateKhLocal(ymd: string): string {
  if (!ymd) return '';
  const parts = String(ymd).slice(0, 10).split('-').map((n) => parseInt(n, 10));
  if (parts.length !== 3 || parts.some(Number.isNaN)) return ymd;
  const [y, m, d] = parts;
  return `ទី${toKhmerNum(String(d).padStart(2, '0'))} ខែ${KH_MONTHS[m - 1] || m} ឆ្នាំ${toKhmerNum(y)}`;
}

export function computeEndDateKh(startYmd: string, returnYmd: string): string {
  if (!startYmd) return '';
  if (!returnYmd || returnYmd <= startYmd) return formatDateKhLocal(startYmd);
  const p = returnYmd.slice(0, 10).split('-').map(Number);
  if (p.length !== 3 || p.some(Number.isNaN)) return formatDateKhLocal(startYmd);
  const d = new Date(p[0], p[1] - 1, p[2] - 1);
  const endYmd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return formatDateKhLocal(endYmd);
}

export function calcLeaveDays(startYmd: string, returnYmd: string): number {
  if (!startYmd || !returnYmd) return 1;
  if (startYmd === returnYmd) return 1; // v6: same-day 1 session = 1 day
  const d1 = new Date(`${startYmd}T00:00:00`);
  const d2 = new Date(`${returnYmd}T00:00:00`);
  if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime())) return 1;
  const diff = Math.round((d2.getTime() - d1.getTime()) / 86400000);
  return diff >= 1 ? diff : 1;
}

export function formatDistrictAdmin(district?: string): string {
  const s = String(district || '').trim();
  if (!s) return 'រដ្ឋបាលស្រុក';
  if (s.startsWith('រដ្ឋបាល')) return s;
  if (/^(ស្រុក|ក្រុង|ខណ្ឌ)/.test(s)) return `រដ្ឋបាល${s}`;
  return `រដ្ឋបាលស្រុក${s}`;
}

export function getParentOrgWithDistrict(info?: { parentOrg?: string; district?: string }): string {
  const p = String(info?.parentOrg || '').trim();
  const d = String(info?.district || '').trim();
  if (!d) return p;
  return p.includes(d) ? p : `${p} ${d}`;
}

function khAharkun(be: number): number {
  return Math.floor((be * 292207 + 499) / 800) + 4;
}
function khKromathupol(be: number): number {
  return 800 - ((be * 292207 + 499) % 800);
}
function khAvaman(be: number): number {
  return (khAharkun(be) * 11 + 25) % 692;
}
function khBodithey(be: number): number {
  const a = khAharkun(be);
  return (a + Math.floor((a * 11 + 25) / 692)) % 30;
}
function khIsLeapMonth(be: number): boolean {
  const b = khBodithey(be);
  const nb = khBodithey(be + 1);
  if (b === 24 && nb === 6) return true;
  if (b === 25 && nb === 5) return false;
  return b > 24 || b < 6;
}
function khIsBoditheyLeapDay(be: number): boolean {
  const k = khKromathupol(be) <= 207;
  const av = khAvaman(be);
  return k ? av < 127 : av < 138;
}
function khYearLeapType(be: number): 'leapMonth' | 'leapDay' | 'normal' {
  if (khIsLeapMonth(be)) return 'leapMonth';
  if (khIsBoditheyLeapDay(be) || (khIsLeapMonth(be - 1) && khIsBoditheyLeapDay(be - 1))) return 'leapDay';
  return 'normal';
}
function khGetYearMonths(be: number): Array<{ n: string; d: number }> {
  const lt = khYearLeapType(be);
  if (lt === 'leapMonth') {
    return [
      { n: 'មិគសិរ', d: 29 }, { n: 'បុស្ស', d: 30 }, { n: 'មាឃ', d: 29 }, { n: 'ផល្គុន', d: 30 },
      { n: 'ចេត្រ', d: 29 }, { n: 'ពិសាខ', d: 30 }, { n: 'ជេស្ឋ', d: 29 }, { n: 'បឋមាសាឍ', d: 30 },
      { n: 'ទុតិយាសាឍ', d: 30 }, { n: 'ស្រាពណ៍', d: 29 }, { n: 'ភទ្របទ', d: 30 }, { n: 'អស្សុជ', d: 29 },
      { n: 'កត្តិក', d: 30 },
    ];
  }
  return [
    { n: 'មិគសិរ', d: 29 }, { n: 'បុស្ស', d: 30 }, { n: 'មាឃ', d: 29 }, { n: 'ផល្គុន', d: 30 },
    { n: 'ចេត្រ', d: 29 }, { n: 'ពិសាខ', d: 30 }, { n: 'ជេស្ឋ', d: lt === 'leapDay' ? 30 : 29 },
    { n: 'អាសាឍ', d: 30 }, { n: 'ស្រាពណ៍', d: 29 }, { n: 'ភទ្របទ', d: 30 }, { n: 'អស្សុជ', d: 29 },
    { n: 'កត្តិក', d: 30 },
  ];
}
function khYearTotalDays(be: number): number {
  return khGetYearMonths(be).reduce((s, m) => s + m.d, 0);
}

export function getKhmerFormattedDates(
  dateInput?: string | Date,
  placeOverride?: string
): { lunarLine: string; solarLine: string } {
  let adY: number;
  let adM: number; // 0-indexed (0..11)
  let adD: number;
  let weekday: number;

  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateInput.trim())) {
    const p = dateInput.trim().slice(0, 10).split('-').map(Number);
    adY = p[0];
    adM = p[1] - 1;
    adD = p[2];
    weekday = new Date(Date.UTC(adY, adM, adD)).getUTCDay();
  } else {
    const baseDate =
      dateInput instanceof Date && !Number.isNaN(dateInput.getTime()) ? dateInput : new Date();
    const kh = getCambodiaNowParts(baseDate);
    adY = kh.year;
    adM = kh.month - 1;
    adD = kh.day;
    weekday = kh.weekday;
  }

  const targetDayIdx = Math.floor(Date.UTC(adY, adM, adD) / 86400000);
  let cursorDay = Math.floor(Date.UTC(2024, 11, 1) / 86400000);
  let beVisakha = 2569;
  while (targetDayIdx < cursorDay && beVisakha > 2500) {
    beVisakha--;
    cursorDay -= khYearTotalDays(beVisakha);
  }
  while (targetDayIdx >= cursorDay + khYearTotalDays(beVisakha) && beVisakha < 2650) {
    cursorDay += khYearTotalDays(beVisakha);
    beVisakha++;
  }
  let offset = targetDayIdx - cursorDay;
  const months = khGetYearMonths(beVisakha);
  let mObj = months[0];
  for (let i = 0; i < months.length; i++) {
    if (offset < months[i].d) {
      mObj = months[i];
      break;
    }
    offset -= months[i].d;
  }
  const dayInMonth = offset + 1;
  const isKoeut = dayInMonth <= 15;
  const lunarDayNum = isKoeut ? dayInMonth : dayInMonth - 15;
  const phaseWord = isKoeut ? 'កើត' : 'រោច';
  const monthIdx = months.indexOf(mObj);
  const beYear = monthIdx > 5 || (monthIdx === 5 && dayInMonth >= 16) ? beVisakha : beVisakha - 1;
  const isAfterNewYear = adM > 3 || (adM === 3 && adD >= 14);
  const isAfterSak = adM > 3 || (adM === 3 && adD >= 16);
  const animalYear = isAfterNewYear ? adY : adY - 1;
  // Sak is determined by Chula Sakaraj (JS = AD - 638 after Thngai Laeung Sak / Apr 16)
  // e.g. 2024 -> JS 1386 (ឆស័ក), 2025 -> JS 1387 (សប្តស័ក), 2026 -> JS 1388 (អដ្ឋស័ក)
  const chulaSakaraj = isAfterSak ? adY - 638 : adY - 639;
  const animal = KH_ANIMALS[((animalYear - 4) % 12 + 12) % 12];
  const sak = KH_SAKS[((chulaSakaraj % 10) + 10) % 10];
  const dayNameKh = KH_DAYS[weekday];
  const place = placeOverride || 'ស្រែណូយ';

  return {
    lunarLine: `ថ្ងៃ${dayNameKh} ${toKhmerNum(lunarDayNum)} ${phaseWord} ខែ${mObj.n} ឆ្នាំ${animal} ${sak} ព.ស.${toKhmerNum(beYear)}`,
    solarLine: `${place}, ថ្ងៃទី${toKhmerNum(String(adD).padStart(2, '0'))} ខែ${KH_MONTHS[adM]} ឆ្នាំ${toKhmerNum(adY)}`,
  };
}

export function getDayNameFromYMD(ymd: string): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(ymd.trim())) {
    return KH_DAYS[getCambodiaNowParts().weekday];
  }
  const [y, m, d] = ymd.trim().slice(0, 10).split('-').map(Number);
  if ([y, m, d].some(Number.isNaN)) return KH_DAYS[getCambodiaNowParts().weekday];
  return KH_DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (v: number) => (v * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function timeToMins(str: string): number {
  if (!str) return 0;
  const [h, m] = str.split(':').map((x) => parseInt(x, 10));
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

export function normalizeGenderValue(raw?: string): 'ស្រី' | 'ប្រុស' {
  const clean = String(raw || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
  if (!clean) return 'ប្រុស';
  const low = clean.toLowerCase();
  if (
    low.includes('ស្រី') ||
    /^(?:female|fem|girl|woman|f)$/i.test(low) ||
    /^(?:2|២)$/i.test(low) ||
    /^ស(?:\.|[\s(/]|$)/.test(clean) ||
    /\((?:ស្រី|ស|f|female)\)/i.test(low) ||
    /^(?:កញ្ញា|លោកស្រី|អ្នកស្រី|នាង)(?:\s|$)/.test(clean)
  ) {
    return 'ស្រី';
  }
  return 'ប្រុស';
}

export function isFemStr(g?: string): boolean {
  return normalizeGenderValue(g) === 'ស្រី';
}

export function getDeviceSummary(): { deviceInfo: string; screenSize: string } {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  let os = 'Desktop';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  const screenSize =
    typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : '';

  return {
    deviceInfo: `${isMobile ? '📱 Mobile' : '💻 Computer'} • ${os} (${browser})`,
    screenSize,
  };
}

function normKhName(s?: string): string {
  return String(s || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function isThunLeabAccount(nameKh?: string): boolean {
  const compact = normKhName(nameKh).replace(/\s+/g, '');
  return compact === 'ធន់លាប';
}

export function isLeadershipOrAdmin(
  user?: { nameKh?: string; duty?: string; isSuperAdmin?: boolean } | null
): boolean {
  if (!user) return false;
  if (user.isSuperAdmin || normKhName(user.nameKh) === 'admin') return true;
  if (isThunLeabAccount(user.nameKh)) return true;
  if (/នាយក/.test(user.duty || '')) return true;
  return false;
}

export function canUserApproveLeave(
  user: { nameKh: string; duty?: string; isAdmin?: boolean; isSuperAdmin?: boolean; isApprover?: boolean } | null | undefined,
  applicantName: string,
  staffList: Array<{ nameKh: string; duty?: string }> = []
): boolean {
  if (!user || !user.isApprover) return false;
  const isSuperAdmin = Boolean(user.isSuperAdmin || normKhName(user.nameKh) === 'admin');
  if (isSuperAdmin) return true;

  const myDuty = user.duty || staffList.find((s) => normKhName(s.nameKh) === normKhName(user.nameKh))?.duty || '';
  const isDirector = /នាយក/.test(myDuty) && !/នាយករង/.test(myDuty);
  if (isDirector) return true;

  const isSelf = normKhName(user.nameKh) === normKhName(applicantName);
  if (isSelf) return false;

  const applicantDuty =
    staffList.find((s) => normKhName(s.nameKh) === normKhName(applicantName))?.duty || '';
  const applicantIsLeadership = /នាយក/.test(applicantDuty) || isThunLeabAccount(applicantName);
  if (applicantIsLeadership) return false;

  return true;
}

