import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import type {
  FinanceBankWithdrawal,
  FinanceBudgetLine,
  FinanceBudgetNotice,
  FinanceBudgetSource,
  FinanceCashCount,
  FinanceCashScheduleRow,
  FinanceCommitteeMinute,
  FinanceLedgerEntry,
  FinanceMaterialDistribution,
  FinanceMaterialRequest,
  FinanceProcurementItem,
  FinanceProcurementPlanDoc,
  FinanceQuarter,
  FinanceQuotationComparison,
  FinanceSchoolConfig,
  FinanceSchoolLevel,
  FinanceTeacherRequest,
  OrgInfo,
  SchoolFinanceData,
} from '../types';
import { getKhmerFormattedDates, KH_MONTHS, toKhmerNum } from '../utils/khmer';
import {
  rewriteExternalImagesToProxy,
  triggerSafeBlobDownload,
  waitForImagesAndPrewarmProxies,
} from '../utils/export';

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
    if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
  };

  const doc = iframe.contentWindow?.document;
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

  setTimeout(() => {
    const fontsReady = (iframe.contentWindow?.document as any)?.fonts?.ready;
    if (fontsReady && typeof fontsReady.then === 'function') {
      fontsReady.then(triggerPrint, triggerPrint);
    } else {
      triggerPrint();
    }
  }, 450);
}

export interface MefAccountDef {
  chapterCode: string;
  chapterName: string;
  accountCode: string;
  accountName: string;
  shortName: string;
}

export const MEF_ACCOUNT_CODES: MefAccountDef[] = [
  {
    chapterCode: '60',
    chapterName: 'ជំពូក ៦០៖ ការទិញទំនិញ និងសម្ភារៈ',
    accountCode: '6001',
    accountName: 'សម្ភារៈការិយាល័យ និងរដ្ឋបាលទូទៅ',
    shortName: 'សម្ភារៈការិយាល័យ',
  },
  {
    chapterCode: '60',
    chapterName: 'ជំពូក ៦០៖ ការទិញទំនិញ និងសម្ភារៈ',
    accountCode: '6002',
    accountName: 'សម្ភារៈបង្រៀន-រៀន បណ្ណាល័យ និងពិសោធន៍',
    shortName: 'សម្ភារៈបង្រៀន-រៀន',
  },
  {
    chapterCode: '60',
    chapterName: 'ជំពូក ៦០៖ ការទិញទំនិញ និងសម្ភារៈ',
    accountCode: '6003',
    accountName: 'ប្រេងឥន្ធនៈ និងប្រេងរំអិល (ម៉ាស៊ីនភ្លើង/ម៉ាស៊ីនកាត់ស្មៅ)',
    shortName: 'ប្រេងឥន្ធនៈ',
  },
  {
    chapterCode: '60',
    chapterName: 'ជំពូក ៦០៖ ការទិញទំនិញ និងសម្ភារៈ',
    accountCode: '6004',
    accountName: 'ថ្លៃទឹកស្អាត អគ្គិសនី និងថាមពល',
    shortName: 'ទឹក និងអគ្គិសនី',
  },
  {
    chapterCode: '60',
    chapterName: 'ជំពូក ៦០៖ ការទិញទំនិញ និងសម្ភារៈ',
    accountCode: '6005',
    accountName: 'សម្ភារៈថែទាំ និងជួសជុលខ្នាតតូច',
    shortName: 'សម្ភារៈជួសជុល',
  },
  {
    chapterCode: '60',
    chapterName: 'ជំពូក ៦០៖ ការទិញទំនិញ និងសម្ភារៈ',
    accountCode: '6008',
    accountName: 'សម្ភារៈអនាម័យ សុខភាព និងបរិស្ថានសាលា',
    shortName: 'សម្ភារៈអនាម័យ/សុខភាព',
  },
  {
    chapterCode: '61',
    chapterName: 'ជំពូក ៦១៖ សេវាកម្ម និងថែទាំជួសជុល',
    accountCode: '6101',
    accountName: 'សេវាថែទាំ ជួសជុលអគារសិក្សា និងបរិក្ខារ',
    shortName: 'ជួសជុលអគារ/បរិក្ខារ',
  },
  {
    chapterCode: '61',
    chapterName: 'ជំពូក ៦១៖ សេវាកម្ម និងថែទាំជួសជុល',
    accountCode: '6102',
    accountName: 'សេវាប្រៃសណីយ៍ ទូរគមនាគមន៍ និងអ៊ីនធឺណិត',
    shortName: 'អ៊ីនធឺណិត/ទូរគមនាគមន៍',
  },
  {
    chapterCode: '61',
    chapterName: 'ជំពូក ៦១៖ សេវាកម្ម និងថែទាំជួសជុល',
    accountCode: '6104',
    accountName: 'សេវាបោះពុម្ព ថតចម្លង និងឯកសារប្រឡង',
    shortName: 'បោះពុម្ព/ប្រឡង',
  },
  {
    chapterCode: '61',
    chapterName: 'ជំពូក ៦១៖ សេវាកម្ម និងថែទាំជួសជុល',
    accountCode: '6105',
    accountName: 'សេវាបណ្តុះបណ្តាល ប្រជុំបច្ចេកទេស និងសិក្ខាសាលា',
    shortName: 'បណ្តុះបណ្តាល/ប្រជុំ',
  },
  {
    chapterCode: '61',
    chapterName: 'ជំពូក ៦១៖ សេវាកម្ម និងថែទាំជួសជុល',
    accountCode: '6108',
    accountName: 'សកម្មភាពកីឡា វប្បធម៌ និងក្រុមប្រឹក្សាកុមារ-យុវជន',
    shortName: 'កីឡា/វប្បធម៌/យុវជន',
  },
  {
    chapterCode: '62',
    chapterName: 'ជំពូក ៦២៖ សោហ៊ុយបេសកកម្ម',
    accountCode: '6201',
    accountName: 'សោហ៊ុយបេសកកម្ម និងការធ្វើដំណើរក្នុងប្រទេស',
    shortName: 'បេសកកម្មក្នុងប្រទេស',
  },
  {
    chapterCode: '64',
    chapterName: 'ជំពូក ៦៤៖ ឧបត្ថម្ភសង្គម និងលើកទឹកចិត្ត',
    accountCode: '6401',
    accountName: 'រង្វាន់សិស្សពូកែ និងឧបត្ថម្ភសិស្សក្រីក្រ',
    shortName: 'រង្វាន់/សិស្សក្រីក្រ',
  },
  {
    chapterCode: '60',
    chapterName: 'ជំពូក ៦០៖ ការទិញទំនិញ និងសម្ភារៈ',
    accountCode: '60028',
    accountName: 'កិច្ចដំណើរការរដ្ឋបាល និងសម្ភារៈបង្រៀន-រៀន (SOF)',
    shortName: 'រដ្ឋបាល (60028)',
  },
  {
    chapterCode: '60',
    chapterName: 'ជំពូក ៦០៖ ការទិញទំនិញ និងសម្ភារៈ',
    accountCode: '60158',
    accountName: 'ការថែទាំ និងជួសជុល (60158)',
    shortName: 'ការថែទាំ (60158)',
  },
  {
    chapterCode: '61',
    chapterName: 'ជំពូក ៦១៖ សេវាកម្ម និងថែទាំជួសជុល',
    accountCode: '61108',
    accountName: 'ការចូលរៀនដោយសមធម៌ និងសេវាគាំទ្រ (61108)',
    shortName: 'ការចូលរៀនដោយសមធម៌ (61108)',
  },
  {
    chapterCode: '61',
    chapterName: 'ជំពូក ៦១៖ សេវាកម្ម និងថែទាំជួសជុល',
    accountCode: '61058',
    accountName: 'សម្ភារៈបង្រៀន និងការកែលម្អបរិស្ថាន (61058)',
    shortName: 'បង្រៀន/បរិស្ថាន (61058)',
  },
  {
    chapterCode: '60',
    chapterName: 'ជំពូក ៦០៖ ការទិញទំនិញ និងសម្ភារៈ',
    accountCode: '60058',
    accountName: 'ការអប់រំបំណិនជីវិត និងសម្ភារៈសិក្សា (60058)',
    shortName: 'បំណិនជីវិត (60058)',
  },
  {
    chapterCode: '61',
    chapterName: 'ជំពូក ៦១៖ សេវាកម្ម និងថែទាំជួសជុល',
    accountCode: '61103',
    accountName: 'ប្រជុំបច្ចេកទេសប្រចាំខែ និងថវិកាអាហារូបករណ៍សិស្សក្រីក្រ (61103)',
    shortName: 'ប្រជុំ/អាហារូបករណ៍ (61103)',
  },
  {
    chapterCode: '61',
    chapterName: 'ជំពូក ៦១៖ សេវាកម្ម និងថែទាំជួសជុល',
    accountCode: '61052',
    accountName: 'ចំណាយលើការប្រឡងប្រជែង (61052)',
    shortName: 'ប្រឡងប្រជែង (61052)',
  },
  {
    chapterCode: '62',
    chapterName: 'ជំពូក ៦២៖ ចំណាយឧបត្ថម្ភ និងកម្មវិធីសាលារៀន',
    accountCode: '62028',
    accountName: 'រង្វាន់សិស្សពូកែ កម្មវិធីស្បៀងអាហារ និងអប់រំពិសេស (62028)',
    shortName: 'សិស្សពូកែ/ស្បៀង (62028)',
  },
  {
    chapterCode: '62',
    chapterName: 'ជំពូក ៦២៖ ចំណាយឧបត្ថម្ភ និងកម្មវិធីសាលារៀន',
    accountCode: '62061',
    accountName: 'បង្គន់អនាម័យ និងបរិក្ខារអនាម័យ (62061)',
    shortName: 'បង្គន់អនាម័យ (62061)',
  },
  {
    chapterCode: '62',
    chapterName: 'ជំពូក ៦២៖ ចំណាយឧបត្ថម្ភ និងកម្មវិធីសាលារៀន',
    accountCode: '62038',
    accountName: 'សាលារៀនគំរូ សាលារៀនជំនាន់ថ្មី និងគាំទ្រសាលារៀន (62038)',
    shortName: 'សាលាគំរូ/ជំនាន់ថ្មី (62038)',
  },
  {
    chapterCode: '65',
    chapterName: 'ជំពូក ៦៥៖ ចំណាយដំណើរការផ្សេងៗ',
    accountCode: '6501',
    accountName: 'ចំណាយរដ្ឋបាល និងប្រតិបត្តិការផ្សេងៗតាមគោលការណ៍អន្តរក្រសួង',
    shortName: 'ចំណាយផ្សេងៗ',
  },
];

export interface TeacherBudgetActivityDef {
  accountCode: string;
  activityCode: string;
  subActivityCode: string;
  title: string;
}

export const TEACHER_BUDGET_ACTIVITY_OPTIONS: TeacherBudgetActivityDef[] = [
  { accountCode: '60028', activityCode: '1', subActivityCode: '1.1', title: 'កិច្ចដំណើរការរដ្ឋបាល' },
  { accountCode: '60158', activityCode: '1', subActivityCode: '1.2', title: 'ការថែទាំ' },
  { accountCode: '61108', activityCode: '1', subActivityCode: '2.1', title: 'ការចូលរៀនដោយសមធម៌' },
  { accountCode: '61058', activityCode: '2', subActivityCode: '2.2', title: 'សម្ភារៈបង្រៀន' },
  { accountCode: '61058', activityCode: '2', subActivityCode: '2.3', title: 'ការកែលម្អបរិស្ថាន' },
  { accountCode: '60058', activityCode: '2', subActivityCode: '2.4', title: 'ការអប់រំបំណិនជីវិត' },
  { accountCode: '61103', activityCode: '3', subActivityCode: '3.1', title: 'ប្រជុំបច្ចេកទេសប្រចាំខែ' },
  { accountCode: '61103', activityCode: '3', subActivityCode: '3.2', title: 'ថវិកាអាហារូបករណ៍សិស្សក្រីក្រ' },
  { accountCode: '62028', activityCode: '3', subActivityCode: '3.3', title: 'រង្វាន់សិស្សពូកែ' },
  { accountCode: '62028', activityCode: '3', subActivityCode: '3.4', title: 'កម្មវិធីផ្តល់ស្បៀងអាហារតាមសាលារៀន' },
  { accountCode: '62028', activityCode: '3', subActivityCode: '3.5', title: 'វិទ្យាល័យអប់រំពិសេស' },
  { accountCode: '62061', activityCode: '3', subActivityCode: '3.6', title: 'បង្គន់អនាម័យ' },
  { accountCode: '61052', activityCode: '3', subActivityCode: '3.7', title: 'ចំណាយលើការប្រឡងប្រជែង' },
  { accountCode: '62038', activityCode: '3', subActivityCode: '3.9', title: 'ជ័យលាភីសាលារៀនគំរូ/សាលារៀនស្អាត' },
  { accountCode: '62038', activityCode: '3', subActivityCode: '3.10', title: 'ដំណើរការសាលារៀនជំនាន់ថ្មី' },
  { accountCode: '62038', activityCode: '3', subActivityCode: '3.11', title: 'គាំទ្រសាលារៀនសាធារណៈដែលរងផលប៉ះពាល់' },
];

export interface PlanMatrixActivityDef {
  activityCode: string;
  accountCode: string;
  title: string;
  highlightYellow?: boolean;
}

export const PLAN_MATRIX_ACTIVITIES: PlanMatrixActivityDef[] = [
  { activityCode: '1.1', accountCode: '60028', title: 'កិច្ចដំណើរការរដ្ឋបាល និងសម្ភារៈបង្រៀន-រៀន' },
  { activityCode: '1.2', accountCode: '61058', title: 'ការបំប៉នសមត្ថភាព និងប្រជុំបច្ចេកទេស', highlightYellow: true },
  { activityCode: '2.1', accountCode: '61108', title: 'សេវាអធិការកិច្ច និងគាំទ្រការសិក្សា' },
  { activityCode: '2.2', accountCode: '60058', title: 'សម្ភារៈបង្រៀន-រៀន និងពិសោធន៍' },
  { activityCode: '2.3', accountCode: '61058', title: 'ការប្រឡង និងសកម្មភាពសិស្ស' },
  { activityCode: '2.4', accountCode: '60058', title: 'សម្ភារៈថែទាំ អនាម័យ និងបរិស្ថានសាលា' },
];

export const CASH_COUNT_STANDARD_DENOMS: number[] = [
  100, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000,
];

export const KHR_DENOMINATIONS: number[] = [
  100, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 30000, 15000,
];

export const FINANCE_QUARTERS: Array<{ id: FinanceQuarter; label: string; months: string }> = [
  { id: 'Q1', label: 'ត្រីមាសទី ១', months: 'មករា – មីនា' },
  { id: 'Q2', label: 'ត្រីមាសទី ២', months: 'មេសា – មិថុនា' },
  { id: 'Q3', label: 'ត្រីមាសទី ៣', months: 'កក្កដា – កញ្ញា' },
  { id: 'Q4', label: 'ត្រីមាសទី ៤', months: 'តុលា – ធ្នូ' },
];

export function getQuarterLabel(q: FinanceQuarter): string {
  return FINANCE_QUARTERS.find((x) => x.id === q)?.label || q;
}

export function getSchoolLevelLabel(level: FinanceSchoolLevel): string {
  if (level === 'HIGH_SCHOOL') return 'កម្រិតវិទ្យាល័យ (ថ្នាក់ទី១០–១២)';
  if (level === 'LOWER_SECONDARY') return 'កម្រិតអនុវិទ្យាល័យ (ថ្នាក់ទី៧–៩)';
  return 'សរុបរួមទាំងពីរកម្រិត (វិទ្យាល័យ + អនុវិទ្យាល័យ)';
}

export function getSchoolLevelShort(level: FinanceSchoolLevel): string {
  if (level === 'HIGH_SCHOOL') return 'វិទ្យាល័យ';
  if (level === 'LOWER_SECONDARY') return 'អនុវិទ្យាល័យ';
  return 'ទាំងពីរកម្រិត';
}

export function getBudgetSourceLabel(src: FinanceBudgetSource): string {
  if (src === 'SOB_STATE') return 'ថវិកាដំណើរការសាលារៀន (SOF / ថវិការដ្ឋ)';
  if (src === 'SIG_SUPPORT') return 'ថវិកាជំនួយគាំទ្រសាលារៀន (SOF / SIG)';
  if (src === 'COMMUNITY_DONOR') return 'ថវិកាសប្បុរសជន / សហគមន៍';
  return 'ប្រភពចំណូលស្របច្បាប់ផ្សេងៗ';
}

export function getAccountDef(code: string): MefAccountDef {
  return (
    MEF_ACCOUNT_CODES.find((a) => a.accountCode === code) || {
      chapterCode: code.slice(0, 2) || '60',
      chapterName: `ជំពូក ${toKhmerNum(code.slice(0, 2) || '60')}`,
      accountCode: code || '6001',
      accountName: 'ចំណាយដំណើរការសាលារៀន',
      shortName: 'ចំណាយទូទៅ',
    }
  );
}

export function formatRiels(amount: number): string {
  const n = Math.round(Number(amount || 0));
  return `${n.toLocaleString('en-US')} ៛`;
}

export function formatRielsKh(amount: number): string {
  const n = Math.round(Number(amount || 0));
  return `${toKhmerNum(n.toLocaleString('en-US'))} រៀល`;
}

export function formatRielsNumKh(amount: number): string {
  const n = Math.round(Number(amount || 0));
  return toKhmerNum(n.toLocaleString('en-US'));
}

// Accurate Khmer Number-to-Words converter for official MEF/MoEYS financial documents
const KH_DIGITS = ['សូន្យ', 'មួយ', 'ពីរ', 'បី', 'បួន', 'ប្រាំ', 'ប្រាំមួយ', 'ប្រាំពីរ', 'ប្រាំបី', 'ប្រាំបួន'];
const KH_TENS = ['', 'ដប់', 'ម្ភៃ', 'សាមសិប', 'សែសិប', 'ហាសិប', 'ហុកសិប', 'ចិតសិប', 'ប៉ែតសិប', 'កៅសិប'];

function convertBelowThousandKh(n: number): string {
  let out = '';
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  if (hundreds > 0) {
    out += `${KH_DIGITS[hundreds]}រយ`;
  }
  const tens = Math.floor(rem / 10);
  const ones = rem % 10;
  if (tens > 0) {
    out += KH_TENS[tens];
    if (ones > 0) out += KH_DIGITS[ones];
  } else if (ones > 0) {
    out += KH_DIGITS[ones];
  }
  return out;
}

export function formatRielsNumLatin(amount: number): string {
  const n = Math.round(Number(amount || 0));
  return n.toLocaleString('en-US');
}

export function formatYmdToKhmerDay(ymd?: string): string {
  if (!ymd) return 'ថ្ងៃទី... ខែ... ឆ្នាំ...';
  const clean = String(ymd).trim().slice(0, 10);
  const parts = clean.split('-').map((x) => parseInt(x, 10));
  if (parts.length !== 3 || parts.some(Number.isNaN)) return toKhmerNum(ymd);
  const [y, m, d] = parts;
  return `ថ្ងៃទី${toKhmerNum(String(d).padStart(2, '0'))} ខែ${KH_MONTHS[m - 1] || toKhmerNum(m)} ឆ្នាំ${toKhmerNum(y)}`;
}

export function formatYmdToSlash(ymd?: string): string {
  if (!ymd) return '';
  const clean = String(ymd).trim().slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return ymd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function numberToKhmerWordsCore(amount: number): string {
  const n = Math.round(Math.abs(Number(amount || 0)));
  if (n === 0) return 'សូន្យ';

  const parts: string[] = [];
  const billions = Math.floor(n / 1_000_000_000);
  const millions = Math.floor((n % 1_000_000_000) / 1_000_000);
  const hundredThousands = Math.floor((n % 1_000_000) / 100_000);
  const tenThousands = Math.floor((n % 100_000) / 10_000);
  const thousands = Math.floor((n % 10_000) / 1_000);
  const belowThousand = n % 1_000;

  if (billions > 0) parts.push(`${convertBelowThousandKh(billions)}ពាន់លាន`);
  if (millions > 0) parts.push(`${convertBelowThousandKh(millions)}លាន`);
  if (hundredThousands > 0) parts.push(`${KH_DIGITS[hundredThousands]}សែន`);
  if (tenThousands > 0) parts.push(`${KH_DIGITS[tenThousands]}ម៉ឺន`);
  if (thousands > 0) parts.push(`${KH_DIGITS[thousands]}ពាន់`);
  if (belowThousand > 0) parts.push(convertBelowThousandKh(belowThousand));

  return parts.join('');
}

export function numberToKhmerWords(amount: number): string {
  return `${numberToKhmerWordsCore(amount)}រៀលគត់`;
}

export function getTodaySolarKhmer(placeShort: string): string {
  return getKhmerFormattedDates(new Date(), placeShort || 'ស្រែណូយ').solarLine;
}

export function getTodayYmdLocal(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function createDefaultCashScheduleRows(cashierName = 'ធន់ លាប'): FinanceCashScheduleRow[] {
  return [
    {
      id: 'CS-1',
      code: 1,
      stageName: 'ថវិកាលើកទី១',
      fundType: 'ថវិកាដំណើរការសាលារៀន SOF ឆមាសទី១',
      depositDate: '2026-01-30',
      withdrawDate: '',
      withdrawerName: '',
      withdrawerRole: '',
      refNo: 'FT260300YPFQGPY2;1',
      amountRiels: 28767000,
      quarter: 'Q1',
      schoolLevel: 'COMBINED',
    },
    {
      id: 'CS-2',
      code: 2,
      stageName: 'ត្រីមាសទី១',
      fundType: 'ថវិកាដំណើរការសាលារៀន SOF ត្រីមាសទី១',
      depositDate: '',
      withdrawDate: '2026-02-05',
      withdrawerName: cashierName,
      withdrawerRole: 'ហេរញ្ញិក',
      refNo: '057177',
      amountRiels: 17260200,
      quarter: 'Q1',
      schoolLevel: 'COMBINED',
    },
    {
      id: 'CS-3',
      code: 3,
      stageName: 'ត្រីមាសទី២',
      fundType: 'ថវិកាដំណើរការសាលារៀន SOF ត្រីមាសទី២',
      depositDate: '',
      withdrawDate: '2026-04-02',
      withdrawerName: cashierName,
      withdrawerRole: 'ហេរញ្ញិក',
      refNo: '057180',
      amountRiels: 11506800,
      quarter: 'Q2',
      schoolLevel: 'COMBINED',
    },
    {
      id: 'CS-4',
      code: 4,
      stageName: 'ថវិកាលើកទី២',
      fundType: 'ថវិកាដំណើរការសាលារៀន SOF ឆមាសទី២',
      depositDate: '2026-06-26',
      withdrawDate: '',
      withdrawerName: '',
      withdrawerRole: '',
      refNo: 'FT261770Y4V67GJM1;1',
      amountRiels: 28815000,
      quarter: 'Q3',
      schoolLevel: 'COMBINED',
    },
    {
      id: 'CS-5',
      code: 5,
      stageName: 'ត្រីមាសទី៣',
      fundType: 'ថវិកាដំណើរការសាលារៀន SOF ត្រីមាសទី៣',
      depositDate: '',
      withdrawDate: '2026-07-02',
      withdrawerName: cashierName,
      withdrawerRole: 'ហេរញ្ញិក',
      refNo: '057182',
      amountRiels: 17289000,
      quarter: 'Q3',
      schoolLevel: 'COMBINED',
    },
    {
      id: 'CS-6',
      code: 6,
      stageName: 'ត្រីមាសទី៤',
      fundType: 'ថវិកាដំណើរការសាលារៀន SOF ត្រីមាសទី៤',
      depositDate: '',
      withdrawDate: '',
      withdrawerName: '',
      withdrawerRole: '',
      refNo: '',
      amountRiels: 11526000,
      quarter: 'Q4',
      schoolLevel: 'COMBINED',
    },
    {
      id: 'CS-7',
      code: 7,
      stageName: 'ថវិកាប្រជុំបច្ចេកទេសលើកទី១',
      fundType: 'ថវិកាដំណើរការប្រជុំបច្ចេកទេសឆមាសទី១',
      depositDate: '2026-02-20',
      withdrawDate: '2026-03-18',
      withdrawerName: cashierName,
      withdrawerRole: 'ហេរញ្ញិក',
      refNo: '057178',
      amountRiels: 592800,
      quarter: 'Q1',
      schoolLevel: 'COMBINED',
    },
    {
      id: 'CS-8',
      code: 8,
      stageName: 'ថវិកាប្រជុំបច្ចេកទេសលើកទី២',
      fundType: 'ថវិកាដំណើរការប្រជុំបច្ចេកទេសឆមាសទី២',
      depositDate: '2026-08-06',
      withdrawDate: '2026-08-13',
      withdrawerName: cashierName,
      withdrawerRole: 'ហេរញ្ញិក',
      refNo: '057184',
      amountRiels: 432000,
      quarter: 'Q3',
      schoolLevel: 'COMBINED',
    },
    {
      id: 'CS-9',
      code: 9,
      stageName: 'ថវិការង្វាន់សិស្សពូកែ',
      fundType: 'ថវិកាសម្រាប់រង្វាន់សិស្សពូកែ',
      depositDate: '2026-03-18',
      withdrawDate: '2026-03-18',
      withdrawerName: cashierName,
      withdrawerRole: 'ហេរញ្ញិក',
      refNo: '057186',
      amountRiels: 1350000,
      quarter: 'Q1',
      schoolLevel: 'COMBINED',
    },
    {
      id: 'CS-10',
      code: 10,
      stageName: 'ថវិកាអាហារូបករណ៍',
      fundType: 'ថវិកាអាហារូបករណ៍ឆ្នាំសិក្សា2025-2026',
      depositDate: '2026-03-18',
      withdrawDate: '2026-03-18',
      withdrawerName: cashierName,
      withdrawerRole: 'ហេរញ្ញិក',
      refNo: '057179',
      amountRiels: 2080000,
      quarter: 'Q1',
      schoolLevel: 'COMBINED',
    },
    {
      id: 'CS-11',
      code: 11,
      stageName: 'ថវិកាមូលនិធិបង្កើតសាលាគោលដៅ',
      fundType: 'ថវិកាបង្កើតសាលាគោលដៅ GIEP',
      depositDate: '2025-10-07',
      withdrawDate: '2025-11-10',
      withdrawerName: cashierName,
      withdrawerRole: 'ហេរញ្ញិក',
      refNo: '501849',
      amountRiels: 8000000,
      quarter: 'Q4',
      schoolLevel: 'COMBINED',
    },
    {
      id: 'CS-12',
      code: 12,
      stageName: 'ថវិកាអាហារូបករណ៍សិស្សក្រីក្រ',
      fundType: 'ថវិកាអាហារូបករណ៍សិស្សក្រីក្រ',
      depositDate: '',
      withdrawDate: '',
      withdrawerName: '',
      withdrawerRole: '',
      refNo: '',
      amountRiels: 1040000,
      quarter: 'Q2',
      schoolLevel: 'COMBINED',
    },
  ];
}

export function createDefaultSchoolFinanceData(
  orgInfo: OrgInfo,
  principalName: string,
  studentCounts?: { highSchool: number; lowerSecondary: number }
): SchoolFinanceData {
  const fiscalYear = String(new Date().getFullYear());
  const hsCount = studentCounts?.highSchool || 680;
  const lsCount = studentCounts?.lowerSecondary || 958;
  const todayYmd = getTodayYmdLocal();
  const khDates = getKhmerFormattedDates(todayYmd, orgInfo.placeShort || 'ស្រែណូយ');
  const solar = khDates.solarLine;
  const lunar = khDates.lunarLine;

  const config: FinanceSchoolConfig = {
    fiscalYear,
    bankName: 'អេស៊ីលីដា ភីអិលស៊ី ACLEDA Bank Plc.',
    highSchoolAccountNo: '3813-02-161919-19',
    lowerSecondaryAccountNo: '3813-02-161919-19',
    highSchoolAnnualBudget: 24900000,
    lowerSecondaryAnnualBudget: 32682000,
    highSchoolStudents: hsCount,
    lowerSecondaryStudents: lsCount,
    principalName: principalName || 'នាយកសាលា',
    accountantName: 'គណនេយ្យករសាលា',
    cashierName: 'ធន់ លាប',
    committeeChairName: 'ប្រធាន គ ម ស',
    committeeViceChairName: 'អនុប្រធាន គ.ម.ស',
    stockkeeperName: 'ឆ្មាំឃ្លាំង',
    districtOfficeName: `${orgInfo.parentOrg || 'ការិយាល័យអប់រំ យុវជន និងកីឡា'} ${orgInfo.district || 'ស្រុកវ៉ារិន'}`,
    provincialDeptName: `មន្ទីរអប់រំ យុវជន និងកីឡា ${orgInfo.province || 'ខេត្តសៀមរាប'}`,
  };

  const budgetLines: FinanceBudgetLine[] = [
    // HIGH SCHOOL (វិទ្យាល័យ) — matching Screenshot 8 columns
    {
      id: 'BL-HS-1.1',
      schoolLevel: 'HIGH_SCHOOL',
      activityCode: '1.1',
      chapterCode: '60',
      accountCode: '60028',
      accountName: 'កិច្ចដំណើរការរដ្ឋបាល និងសម្ភារៈបង្រៀន-រៀន (SOF)',
      activityDesc: 'សកម្មភាពទី ១ សកម្មភាពរង ១.១ កិច្ចដំណើរការរដ្ឋបាល និងសម្ភារៈបង្រៀន-រៀន (វិទ្យាល័យ)',
      source: 'SIG_SUPPORT',
      q1Amount: 1258800,
      q2Amount: 839200,
      q3Amount: 2109600,
      q4Amount: 1406400,
    },
    {
      id: 'BL-HS-1.2',
      schoolLevel: 'HIGH_SCHOOL',
      activityCode: '1.2',
      chapterCode: '61',
      accountCode: '61058',
      accountName: 'ការបំប៉នសមត្ថភាព និងប្រជុំបច្ចេកទេស',
      activityDesc: 'សកម្មភាពទី ១ សកម្មភាពរង ១.២ បណ្តុះបណ្តាល និងប្រជុំបច្ចេកទេស (វិទ្យាល័យ)',
      source: 'SIG_SUPPORT',
      q1Amount: 1020000,
      q2Amount: 680000,
      q3Amount: 1020000,
      q4Amount: 680000,
    },
    {
      id: 'BL-HS-2.1',
      schoolLevel: 'HIGH_SCHOOL',
      activityCode: '2.1',
      chapterCode: '61',
      accountCode: '61108',
      accountName: 'សេវាអធិការកិច្ច និងគាំទ្រការសិក្សា',
      activityDesc: 'សកម្មភាពទី ២ សកម្មភាពរង ២.១ សេវាអធិការកិច្ច (វិទ្យាល័យ)',
      source: 'SIG_SUPPORT',
      q1Amount: 0,
      q2Amount: 0,
      q3Amount: 0,
      q4Amount: 0,
    },
    {
      id: 'BL-HS-2.2',
      schoolLevel: 'HIGH_SCHOOL',
      activityCode: '2.2',
      chapterCode: '60',
      accountCode: '60058',
      accountName: 'សម្ភារៈបង្រៀន-រៀន និងពិសោធន៍',
      activityDesc: 'សកម្មភាពទី ២ សកម្មភាពរង ២.២ សម្ភារៈបង្រៀន-រៀន (វិទ្យាល័យ)',
      source: 'SIG_SUPPORT',
      q1Amount: 3498000,
      q2Amount: 2332000,
      q3Amount: 2658000,
      q4Amount: 1772000,
    },
    {
      id: 'BL-HS-2.3',
      schoolLevel: 'HIGH_SCHOOL',
      activityCode: '2.3',
      chapterCode: '61',
      accountCode: '61058',
      accountName: 'ការប្រឡង និងសកម្មភាពសិស្ស',
      activityDesc: 'សកម្មភាពទី ២ សកម្មភាពរង ២.៣ ការប្រឡង និងសកម្មភាពសិស្ស (វិទ្យាល័យ)',
      source: 'SIG_SUPPORT',
      q1Amount: 1440000,
      q2Amount: 960000,
      q3Amount: 1440000,
      q4Amount: 960000,
    },
    {
      id: 'BL-HS-2.4',
      schoolLevel: 'HIGH_SCHOOL',
      activityCode: '2.4',
      chapterCode: '60',
      accountCode: '60058',
      accountName: 'សម្ភារៈថែទាំ អនាម័យ និងបរិស្ថានសាលា',
      activityDesc: 'សកម្មភាពទី ២ សកម្មភាពរង ២.៤ សម្ភារៈថែទាំ និងអនាម័យ (វិទ្យាល័យ)',
      source: 'SIG_SUPPORT',
      q1Amount: 248400,
      q2Amount: 165600,
      q3Amount: 231600,
      q4Amount: 154400,
    },
    // LOWER SECONDARY (អនុ.ក្នុងវិទ្យាល័យ) — matching Screenshot 8 columns
    {
      id: 'BL-LS-1.1',
      schoolLevel: 'LOWER_SECONDARY',
      activityCode: '1.1',
      chapterCode: '60',
      accountCode: '60028',
      accountName: 'កិច្ចដំណើរការរដ្ឋបាល និងសម្ភារៈបង្រៀន-រៀន (SOF)',
      activityDesc: 'សកម្មភាពទី ១ សកម្មភាពរង ១.១ កិច្ចដំណើរការរដ្ឋបាល (អនុ.ក្នុងវិទ្យាល័យ)',
      source: 'SIG_SUPPORT',
      q1Amount: 2824200,
      q2Amount: 1882800,
      q3Amount: 2898000,
      q4Amount: 1932000,
    },
    {
      id: 'BL-LS-1.2',
      schoolLevel: 'LOWER_SECONDARY',
      activityCode: '1.2',
      chapterCode: '61',
      accountCode: '61058',
      accountName: 'ការបំប៉នសមត្ថភាព និងប្រជុំបច្ចេកទេស',
      activityDesc: 'សកម្មភាពទី ១ សកម្មភាពរង ១.២ បណ្តុះបណ្តាល និងប្រជុំបច្ចេកទេស (អនុ.ក្នុងវិទ្យាល័យ)',
      source: 'SIG_SUPPORT',
      q1Amount: 1860000,
      q2Amount: 1240000,
      q3Amount: 1860000,
      q4Amount: 1240000,
    },
    {
      id: 'BL-LS-2.1',
      schoolLevel: 'LOWER_SECONDARY',
      activityCode: '2.1',
      chapterCode: '61',
      accountCode: '61108',
      accountName: 'សេវាអធិការកិច្ច និងគាំទ្រការសិក្សា',
      activityDesc: 'សកម្មភាពទី ២ សកម្មភាពរង ២.១ សេវាអធិការកិច្ច (អនុ.ក្នុងវិទ្យាល័យ)',
      source: 'SIG_SUPPORT',
      q1Amount: 0,
      q2Amount: 0,
      q3Amount: 0,
      q4Amount: 0,
    },
    {
      id: 'BL-LS-2.2',
      schoolLevel: 'LOWER_SECONDARY',
      activityCode: '2.2',
      chapterCode: '60',
      accountCode: '60058',
      accountName: 'សម្ភារៈបង្រៀន-រៀន និងពិសោធន៍',
      activityDesc: 'សកម្មភាពទី ២ សកម្មភាពរង ២.២ សម្ភារៈបង្រៀន-រៀន (អនុ.ក្នុងវិទ្យាល័យ)',
      source: 'SIG_SUPPORT',
      q1Amount: 3343800,
      q2Amount: 2229200,
      q3Amount: 3391800,
      q4Amount: 2261200,
    },
    {
      id: 'BL-LS-2.3',
      schoolLevel: 'LOWER_SECONDARY',
      activityCode: '2.3',
      chapterCode: '61',
      accountCode: '61058',
      accountName: 'ការប្រឡង និងសកម្មភាពសិស្ស',
      activityDesc: 'សកម្មភាពទី ២ សកម្មភាពរង ២.៣ ការប្រឡង និងសកម្មភាពសិស្ស (អនុ.ក្នុងវិទ្យាល័យ)',
      source: 'SIG_SUPPORT',
      q1Amount: 1068000,
      q2Amount: 712000,
      q3Amount: 1140000,
      q4Amount: 760000,
    },
    {
      id: 'BL-LS-2.4',
      schoolLevel: 'LOWER_SECONDARY',
      activityCode: '2.4',
      chapterCode: '60',
      accountCode: '60058',
      accountName: 'សម្ភារៈថែទាំ អនាម័យ និងបរិស្ថានសាលា',
      activityDesc: 'សកម្មភាពទី ២ សកម្មភាពរង ២.៤ សម្ភារៈថែទាំ និងអនាម័យ (អនុ.ក្នុងវិទ្យាល័យ)',
      source: 'SIG_SUPPORT',
      q1Amount: 699000,
      q2Amount: 466000,
      q3Amount: 540000,
      q4Amount: 360000,
    },
  ];

  const budgetNotices: FinanceBudgetNotice[] = [
    {
      id: 'BN-Q1-1',
      docNumber: '',
      noticeDate: todayYmd,
      lunarDate: lunar,
      solarDate: solar,
      schoolLevel: 'COMBINED',
      quarter: 'Q1',
      fiscalYear,
      source: 'SIG_SUPPORT',
      transferDate: todayYmd,
      transferRef: '',
      bankName: config.bankName,
      accountNo: `${config.highSchoolAccountNo} / ${config.lowerSecondaryAccountNo}`,
      amountRiels: 19800000,
      highSchoolShareRiels: 9000000,
      lowerSecondaryShareRiels: 10800000,
      purposeSummary:
        'ថវិកាដំណើរការសាលារៀន (SOF) ត្រីមាសទី ១ សម្រាប់កម្រិតវិទ្យាល័យ (៩,០០០,០០០ រៀល) និងកម្រិតអនុវិទ្យាល័យ (១០,៨០០,០០០ រៀល) ដើម្បីធានាការគ្រប់គ្រងប្រកបដោយតម្លាភាព និងគណនេយ្យភាព។',
      syncedToLedger: true,
      createdBy: config.accountantName,
      createdAt: todayYmd,
    },
  ];

  const bankWithdrawals: FinanceBankWithdrawal[] = [
    {
      id: 'BW-Q1-1',
      docNumber: `០០១/${toKhmerNum(fiscalYear)} សដប.វសណ`,
      requestDate: todayYmd,
      lunarDate: lunar,
      solarDate: solar,
      schoolLevel: 'HIGH_SCHOOL',
      quarter: 'Q1',
      bankName: config.bankName,
      bankBranch: `សាខា${orgInfo.province || 'ខេត្តសៀមរាប'}`,
      accountNo: config.highSchoolAccountNo,
      chequeOrSlipNo: 'CHK-004101',
      withdrawerPrimary: config.principalName,
      withdrawerPrimaryRole: 'នាយកសាលា',
      withdrawerSecondary: config.accountantName,
      withdrawerSecondaryRole: 'គណនេយ្យករ',
      purpose: 'ដកសាច់ប្រាក់សម្រាប់ទិញសម្ភារៈការិយាល័យ សម្ភារៈបង្រៀន និងទូទាត់ថ្លៃអគ្គិសនីត្រីមាសទី ១',
      items: [
        { accountCode: '6001', description: 'ទិញក្រដាស A4 និងសម្ភារៈការិយាល័យ', amountRiels: 2200000 },
        { accountCode: '6002', description: 'សម្ភារៈបង្រៀន-រៀន និងពិសោធន៍', amountRiels: 2000000 },
        { accountCode: '6004', description: 'ទូទាត់ថ្លៃអគ្គិសនី និងទឹកស្អាត', amountRiels: 1200000 },
      ],
      totalAmountRiels: 5400000,
      status: 'WITHDRAWN',
      syncedToLedger: true,
      approvedBy: config.principalName,
      approvedAt: todayYmd,
      createdBy: config.accountantName,
      createdAt: todayYmd,
    },
  ];

  const teacherRequests: FinanceTeacherRequest[] = [
    {
      id: 'TR-Q1-1',
      docNumber: `០០១/${toKhmerNum(fiscalYear)} សសថ`,
      requestDate: todayYmd,
      lunarDate: lunar,
      solarDate: solar,
      requesterName: 'ប្រធានក្រុមបច្ចេកទេសវិទ្យាសាស្ត្រ',
      requesterRole: 'គ្រូបង្រៀន',
      departmentOrClass: 'ក្រុមបច្ចេកទេស រូប-គីមី-ជីវៈ',
      schoolLevel: 'HIGH_SCHOOL',
      quarter: 'Q1',
      accountCode: '6002',
      purpose: 'ទិញសម្ភារៈ និងសារធាតុគីមីសម្រាប់ការពិសោធន៍ថ្នាក់ទី១១ និងទី១២ ត្រីមាសទី ១',
      items: [
        { description: 'កែវបេស៊ែរ 250ml', unit: 'កែវ', quantity: 20, unitPriceRiels: 12000, totalRiels: 240000 },
        { description: 'ក្រដាសវាស់ pH (Litmus Paper)', unit: 'ប្រអប់', quantity: 10, unitPriceRiels: 18000, totalRiels: 180000 },
        { description: 'ហ្វឺតសរសេរក្តារខៀន (ខៀវ-ក្រហម-ខ្មៅ)', unit: 'ប្រអប់', quantity: 12, unitPriceRiels: 25000, totalRiels: 300000 },
      ],
      totalAmountRiels: 720000,
      status: 'PENDING',
      createdAt: todayYmd,
    },
  ];

  const ledgerEntries: FinanceLedgerEntry[] = [
    {
      id: 'LG-1',
      bookType: 'BANK',
      entryDate: todayYmd,
      voucherNo: 'RV-B-001',
      schoolLevel: 'HIGH_SCHOOL',
      quarter: 'Q1',
      accountCode: '6001',
      description: 'ទទួលថវិកាដំណើរការសាលារៀន (SOF) ត្រីមាសទី ១ — កម្រិតវិទ្យាល័យ',
      counterparty: 'រតនាគារជាតិ / មន្ទីរអប់រំខេត្ត',
      incomeRiels: 9000000,
      expenseRiels: 0,
      invoiceRef: `TR-MOEYS-Q1-${fiscalYear}`,
      createdBy: config.accountantName,
    },
    {
      id: 'LG-2',
      bookType: 'BANK',
      entryDate: todayYmd,
      voucherNo: 'RV-B-002',
      schoolLevel: 'LOWER_SECONDARY',
      quarter: 'Q1',
      accountCode: '6001',
      description: 'ទទួលថវិកាដំណើរការសាលារៀន (SOF) ត្រីមាសទី ១ — កម្រិតអនុវិទ្យាល័យ',
      counterparty: 'រតនាគារជាតិ / មន្ទីរអប់រំខេត្ត',
      incomeRiels: 10800000,
      expenseRiels: 0,
      invoiceRef: `TR-MOEYS-Q1-${fiscalYear}`,
      createdBy: config.accountantName,
    },
    {
      id: 'LG-3',
      bookType: 'BANK',
      entryDate: todayYmd,
      voucherNo: 'PV-B-001',
      schoolLevel: 'HIGH_SCHOOL',
      quarter: 'Q1',
      accountCode: '6001',
      description: 'ដកប្រាក់ពីធនាគារចូលបេឡាសាច់ប្រាក់ (តាមសែក CHK-004101)',
      counterparty: config.cashierName,
      incomeRiels: 0,
      expenseRiels: 5400000,
      invoiceRef: 'CHK-004101',
      createdBy: config.accountantName,
    },
    {
      id: 'LG-4',
      bookType: 'CASH',
      entryDate: todayYmd,
      voucherNo: 'RV-C-001',
      schoolLevel: 'HIGH_SCHOOL',
      quarter: 'Q1',
      accountCode: '6001',
      description: 'ទទួលសាច់ប្រាក់ដកពីធនាគារ (សែក CHK-004101)',
      counterparty: config.bankName,
      incomeRiels: 5400000,
      expenseRiels: 0,
      invoiceRef: 'CHK-004101',
      createdBy: config.cashierName,
    },
    {
      id: 'LG-5',
      bookType: 'CASH',
      entryDate: todayYmd,
      voucherNo: 'PV-C-001',
      schoolLevel: 'HIGH_SCHOOL',
      quarter: 'Q1',
      accountCode: '6001',
      description: 'ទិញក្រដាស A4 ៥០ រ៉ាម និងទឹកថ្នាំព្រីនធ័រសម្រាប់រដ្ឋបាលវិទ្យាល័យ',
      counterparty: 'បណ្ណាគារ សៀមរាបថ្មី',
      incomeRiels: 0,
      expenseRiels: 1450000,
      invoiceRef: 'INV-2026-0118',
      createdBy: config.cashierName,
    },
    {
      id: 'LG-6',
      bookType: 'CASH',
      entryDate: todayYmd,
      voucherNo: 'PV-C-002',
      schoolLevel: 'HIGH_SCHOOL',
      quarter: 'Q1',
      accountCode: '6004',
      description: 'ទូទាត់ថ្លៃអគ្គិសនីប្រចាំខែ (EDC)',
      counterparty: 'អគ្គិសនីកម្ពុជា (EDC)',
      incomeRiels: 0,
      expenseRiels: 650000,
      invoiceRef: 'EDC-01-2026',
      createdBy: config.cashierName,
    },
  ];

  const cashCounts: FinanceCashCount[] = [
    {
      id: 'CC-1',
      docNumber: `០០១/${toKhmerNum(fiscalYear)} តរស.វសណ`,
      countDate: todayYmd,
      countTime: '16:30',
      lunarDate: lunar,
      solarDate: solar,
      schoolLevel: 'COMBINED',
      quarter: 'Q1',
      denominations: [
        { denomination: 100000, count: 15 },
        { denomination: 50000, count: 24 },
        { denomination: 30000, count: 0 },
        { denomination: 20000, count: 20 },
        { denomination: 15000, count: 0 },
        { denomination: 10000, count: 15 },
        { denomination: 5000, count: 10 },
        { denomination: 2000, count: 0 },
        { denomination: 1000, count: 0 },
        { denomination: 500, count: 0 },
        { denomination: 100, count: 0 },
      ],
      physicalCashTotal: 3300000,
      bookCashBalance: 3300000,
      varianceRiels: 0,
      varianceReason: 'សាច់ប្រាក់ជាក់ស្ដែងក្នុងហិបដែក និងសមតុល្យសៀវភៅសាច់ប្រាក់ត្រូវគ្នា ១០០%',
      cashierName: config.cashierName,
      accountantName: config.accountantName,
      verifierName: config.principalName,
      createdAt: todayYmd,
    },
  ];

  const procurementItems: FinanceProcurementItem[] = [
    {
      id: 'PR-1',
      schoolLevel: 'HIGH_SCHOOL',
      quarter: 'Q1',
      accountCode: '6001',
      itemName: 'ក្រដាស A4 Double A (80gsm)',
      specification: '៥០០ សន្លឹក/រ៉ាម',
      unit: 'រ៉ាម',
      quantity: 50,
      unitPriceRiels: 21000,
      totalRiels: 1050000,
      supplierName: 'បណ្ណាគារ សៀមរាបថ្មី',
      plannedMonth: 'មករា',
      status: 'PURCHASED',
    },
    {
      id: 'PR-2',
      schoolLevel: 'LOWER_SECONDARY',
      quarter: 'Q1',
      accountCode: '6002',
      itemName: 'ហ្វឺតសរសេរក្តារខៀន White Board',
      specification: 'ពណ៌ខៀវ ក្រហម ខ្មៅ (១២ ដើម/ប្រអប់)',
      unit: 'ប្រអប់',
      quantity: 40,
      unitPriceRiels: 24000,
      totalRiels: 960000,
      supplierName: 'បណ្ណាគារ អង្គរ',
      plannedMonth: 'កុម្ភៈ',
      status: 'APPROVED',
    },
    {
      id: 'PR-3',
      schoolLevel: 'LOWER_SECONDARY',
      quarter: 'Q1',
      accountCode: '6008',
      itemName: 'ធុងសំរាមប្លាស្ទិកមានគម្រប 120L',
      specification: 'ធុងញែកសំរាមពណ៌បៃតង និងខៀវ',
      unit: 'ធុង',
      quantity: 12,
      unitPriceRiels: 85000,
      totalRiels: 1020000,
      supplierName: 'ហាងសម្ភារៈសំណង់ វ៉ារិន',
      plannedMonth: 'មីនា',
      status: 'PLANNED',
    },
  ];

  const materialRequests: FinanceMaterialRequest[] = [
    {
      id: 'MR-1',
      docNumber: `០០១/${toKhmerNum(fiscalYear)} សសស`,
      requestDate: todayYmd,
      lunarDate: lunar,
      solarDate: solar,
      requesterName: 'គ្រូបន្ទុកថ្នាក់ទី ១២A',
      requesterRole: 'គ្រូបន្ទុកថ្នាក់',
      departmentOrClass: 'ថ្នាក់ទី ១២A (កម្រិតវិទ្យាល័យ)',
      schoolLevel: 'HIGH_SCHOOL',
      quarter: 'Q1',
      purpose: 'ប្រើប្រាស់សម្រាប់ការបង្រៀនប្រចាំថ្ងៃ និងរៀបចំឯកសារថ្នាក់រៀនត្រីមាសទី ១',
      items: [
        { itemName: 'ហ្វឺតសរសេរក្តារខៀន (ខៀវ)', unit: 'ដើម', quantityRequested: 12, quantityApproved: 12 },
        { itemName: 'ក្រដាស A4 (80gsm)', unit: 'រ៉ាម', quantityRequested: 2, quantityApproved: 2 },
        { itemName: 'ប្រដាប់លុបក្តារខៀន', unit: 'ដុំ', quantityRequested: 2, quantityApproved: 2 },
      ],
      status: 'APPROVED',
      approvedBy: config.principalName,
      createdAt: todayYmd,
    },
  ];

  const materialDistributions: FinanceMaterialDistribution[] = [
    {
      id: 'MD-1',
      docNumber: `០០១/${toKhmerNum(fiscalYear)} តបស.វសណ`,
      distributionDate: todayYmd,
      lunarDate: lunar,
      solarDate: solar,
      schoolLevel: 'COMBINED',
      quarter: 'Q1',
      title: 'តារាងបែងចែកសម្ភារៈការិយាល័យ និងសម្ភារៈបង្រៀនប្រចាំត្រីមាសទី ១',
      rows: [
        {
          recipientName: 'ការិយាល័យរដ្ឋបាល និងលេខាធិការ',
          departmentOrClass: 'រដ្ឋបាលសាលា',
          itemName: 'ក្រដាស A4 Double A (80gsm)',
          unit: 'រ៉ាម',
          quantity: 15,
          unitPriceRiels: 21000,
          receivedDate: todayYmd,
        },
        {
          recipientName: 'ក្រុមបច្ចេកទេសគណិតវិទ្យា (វិទ្យាល័យ)',
          departmentOrClass: 'ថ្នាក់ទី ១០–១២',
          itemName: 'ហ្វឺតសរសេរក្តារខៀន',
          unit: 'ប្រអប់',
          quantity: 6,
          unitPriceRiels: 24000,
          receivedDate: todayYmd,
        },
        {
          recipientName: 'ក្រុមបច្ចេកទេសភាសាខ្មែរ (អនុវិទ្យាល័យ)',
          departmentOrClass: 'ថ្នាក់ទី ៧–៩',
          itemName: 'ហ្វឺតសរសេរក្តារខៀន',
          unit: 'ប្រអប់',
          quantity: 8,
          unitPriceRiels: 24000,
          receivedDate: todayYmd,
        },
      ],
      preparedBy: config.accountantName,
      approvedBy: config.principalName,
      createdAt: todayYmd,
    },
  ];

  const quotations: FinanceQuotationComparison[] = [
    {
      id: 'QT-1',
      docNumber: `០០១/${toKhmerNum(fiscalYear)} តបត.វសណ`,
      date: todayYmd,
      lunarDate: lunar,
      solarDate: solar,
      schoolLevel: 'COMBINED',
      quarter: 'Q1',
      title: 'ការប្រៀបធៀបសម្រង់តម្លៃទិញសម្ភារៈការិយាល័យ និងបង្រៀនប្រចាំត្រីមាសទី ១',
      vendor1Name: 'បណ្ណាគារ សៀមរាបថ្មី',
      vendor2Name: 'បណ្ណាគារ អង្គរជ័យ',
      vendor3Name: 'ហាងលក់សម្ភារៈសិក្សា វ៉ារិន',
      selectedVendorIndex: 1,
      selectionReason: 'បណ្ណាគារ សៀមរាបថ្មី ផ្ដល់តម្លៃទាបជាងគេ មានគុណភាពត្រឹមត្រូវតាមលក្ខណៈបច្ចេកទេស និងចេញវិក្កយបត្រផ្លូវការ។',
      items: [
        { itemName: 'ក្រដាស A4 Double A (80gsm)', unit: 'រ៉ាម', quantity: 50, vendor1Price: 21000, vendor2Price: 22000, vendor3Price: 22500 },
        { itemName: 'ហ្វឺតសរសេរក្តារខៀន (១២ដើម/ប្រអប់)', unit: 'ប្រអប់', quantity: 40, vendor1Price: 24000, vendor2Price: 25000, vendor3Price: 26000 },
        { itemName: 'ទឹកថ្នាំព្រីនធ័រ Canon/Epson', unit: 'ដប', quantity: 12, vendor1Price: 32000, vendor2Price: 35000, vendor3Price: 34000 },
      ],
    },
  ];

  const committeeMinutes: FinanceCommitteeMinute[] = [
    {
      id: 'CM-1',
      docNumber: `០០១/${toKhmerNum(fiscalYear)} កហ.គហស`,
      meetingDate: todayYmd,
      meetingTime: '០៨:៣០ នាទីព្រឹក',
      location: `បន្ទប់ប្រជុំ${orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}`,
      lunarDate: lunar,
      solarDate: solar,
      schoolLevel: 'COMBINED',
      quarter: 'Q1',
      agendaTitle: 'កិច្ចប្រជុំពិនិត្យ និងអនុម័តផែនការចំណាយថវិកាដំណើរការសាលារៀន (SOF) ត្រីមាសទី ១',
      chairperson: config.principalName,
      secretary: config.accountantName,
      attendeesText: `${config.principalName} (ប្រធាន), ${config.committeeChairName} (អនុប្រធានគណៈកម្មការគ្រប់គ្រងសាលារៀន), ${config.accountantName} (គណនេយ្យករ), ${config.cashierName} (បេឡាករ), និងតំណាងប្រធានក្រុមបច្ចេកទេសទាំងអស់។`,
      discussionSummary:
        'អង្គប្រជុំបានពិនិត្យលើតម្រូវការចាំបាច់របស់កម្រិតវិទ្យាល័យ (ថ្នាក់ទី១០–១២) និងកម្រិតអនុវិទ្យាល័យ (ថ្នាក់ទី៧–៩) ដើម្បីបែងចែកថវិកាត្រីមាសទី ១ ឱ្យចំគោលដៅអាទិភាព ស្របតាមគោលការណ៍ណែនាំរបស់ក្រសួងសេដ្ឋកិច្ច និងហិរញ្ញវត្ថុ និងក្រសួងអប់រំ យុវជន និងកីឡា។',
      resolutions: [
        'ឯកភាពអនុម័តផែនការចំណាយត្រីមាសទី ១ សម្រាប់កម្រិតវិទ្យាល័យចំនួន ៩,០០០,០០០ រៀល និងកម្រិតអនុវិទ្យាល័យចំនួន ១០,៨០០,០០០ រៀល។',
        'ឯកភាពចេញសេចក្ដីជូនដំណឹងបិទផ្សាយនៅក្ដារខៀនតម្លាភាពសាលារៀនអំពីការទទួលបានថវិកាត្រីមាសទី ១។',
        'ប្រគល់ភារកិច្ចជូនគណនេយ្យករ និងបេឡាកររៀបចំឯកសារដកប្រាក់ លទ្ធកម្មសម្ភារៈ និងតារាងរាប់សាច់ប្រាក់ប្រចាំខែឱ្យបានត្រឹមត្រូវ។',
      ],
    },
  ];

  return {
    fiscalYear,
    config,
    cashScheduleRows: createDefaultCashScheduleRows(config.cashierName),
    budgetLines,
    budgetNotices,
    bankWithdrawals,
    teacherRequests,
    cashCounts,
    procurementItems,
    materialRequests,
    materialDistributions,
    ledgerEntries,
    quotations,
    committeeMinutes,
  };
}

// ---------------- OFFICIAL CAMBODIAN ADMIN DOCUMENT ENGINE (PRINT & PDF) ----------------

function esc(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const FINANCE_PRINT_HEAD = `
  <meta charset="UTF-8" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap" rel="stylesheet" />
`;

export interface FinancePreviewDoc {
  title: string;
  bodyHtml: string;
  pdfFilename: string;
  landscape?: boolean;
}

function buildHangingFieldRow(label: string, contentHtml: string, labelWidth = '66px'): string {
  return `<table style="width:100%;border-collapse:collapse;border:none;margin:2px 0;">
    <tr>
      <td style="width:${labelWidth};vertical-align:top;border:none;padding:0;font-weight:700;white-space:nowrap;">${label}</td>
      <td style="vertical-align:top;border:none;padding:0;text-align:justify;">${contentHtml}</td>
    </tr>
  </table>`;
}

function normalizeKhmerRole(role?: string, fallback = 'គ្រូបង្រៀន'): string {
  const clean = String(role || '').trim().replace(/^ជា\s*/, '').trim();
  return clean || fallback;
}

function buildOfficialAdminHeaderHtml(
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig,
  docNumber?: string
): string {
  const provName = config.provincialDeptName || `មន្ទីរអប់រំ យុវជន និងកីឡា ${orgInfo.province || 'ខេត្តសៀមរាប'}`;
  const distName = config.districtOfficeName || `ការិយាល័យអប់រំ យុវជន និងកីឡា ${orgInfo.district || 'ស្រុកវ៉ារិន'}`;
  return `
  <div style="text-align:center;margin-bottom:6px;">
    <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:11.5px;line-height:1.75;color:#0f172a;">ព្រះរាជាណាចក្រកម្ពុជា</div>
    <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10.5px;line-height:1.65;color:#0f172a;">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
    <div style="font-size:10px;letter-spacing:2px;color:#334155;margin-top:1px;">─────❖─────</div>
  </div>
  <div style="text-align:left;margin-bottom:8px;line-height:1.6;">
    <div style="font-size:10.5px;font-weight:700;color:#0f172a;">${esc(provName)}</div>
    <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10px;color:#0f172a;">${esc(distName)}</div>
    <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10.5px;color:#0f172a;margin-top:1px;">${esc(orgInfo.orgName)}</div>
    ${docNumber ? `<div style="font-size:10.5px;margin-top:3px;color:#0f172a;">លេខ៖ <b>${esc(docNumber)}</b></div>` : ''}
  </div>`;
}

export function getFinancePreviewScopedCss(landscape = false): string {
  return `
    .fin-doc-sheet { font-family: 'Khmer OS Siemreap', 'Siemreap', serif; color: #000000; font-size: ${landscape ? '10.5px' : '11.5pt'}; line-height: 1.72; }
    .fin-doc-sheet .moul { font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif; font-weight: normal; }
    .fin-doc-sheet .battambang, .fin-doc-sheet .siemreap, .fin-doc-sheet .khmer-os { font-family: 'Khmer OS Siemreap', 'Siemreap', serif; }
    .fin-doc-sheet table.sheet-grid { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .fin-doc-sheet table.sheet-grid td { border: none; vertical-align: top; padding: 2px 3px; line-height: 1.65; color: #000000; font-family: 'Khmer OS Siemreap', 'Siemreap', serif; }
    .fin-doc-sheet table.sheet-grid td.moul { font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif; font-weight: normal; }
    .fin-doc-sheet table.doc-tbl { width: 100%; border-collapse: collapse; margin-top: 8px; }
    .fin-doc-sheet table.doc-tbl th, .fin-doc-sheet table.doc-tbl td { border: 1px solid #334155; padding: 5px 6px; vertical-align: middle; }
    .fin-doc-sheet table.doc-tbl th { background: #f1f5f9; color: #0f172a; font-weight: 700; text-align: center; }
    .fin-doc-sheet .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .fin-doc-sheet .ctr { text-align: center; }
    .fin-doc-sheet .sig-grid { width: 100%; border-collapse: collapse; border: none; margin-top: 18px; page-break-inside: avoid; }
    .fin-doc-sheet .sig-grid td { border: none; text-align: center; vertical-align: top; padding: 4px 8px; }
  `;
}

function wrapPrintPageHtml(title: string, bodyInner: string, landscape = false): string {
  return `<!DOCTYPE html>
<html lang="km">
<head>
  ${FINANCE_PRINT_HEAD}
  <title>${esc(title)}</title>
  <style>
    @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: ${landscape ? '10mm 11mm' : '13mm 15mm'}; }
    body { font-family: 'Khmer OS Siemreap', 'Siemreap', serif; color: #000000; font-size: ${landscape ? '10.5px' : '11.5px'}; line-height: 1.65; margin: 0; }
    ${getFinancePreviewScopedCss(landscape)}
  </style>
</head>
<body>
  <div class="fin-doc-sheet">
    ${bodyInner}
  </div>
</body>
</html>`;
}

export function printFinanceBuiltHtml(title: string, bodyInner: string, landscape = false): void {
  printHtmlViaHiddenIframe(wrapPrintPageHtml(title, bodyInner, landscape));
}

export async function exportFinanceHtmlToPdf(
  bodyInnerHtml: string,
  filename: string,
  landscape = false
): Promise<void> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore
    }
  }

  const hostWidth = landscape ? 1122 : 794;
  const host = document.createElement('div');
  host.className = 'fin-doc-sheet';
  host.style.position = 'fixed';
  host.style.left = '-12000px';
  host.style.top = '0';
  host.style.width = `${hostWidth}px`;
  host.style.background = '#ffffff';
  host.style.color = '#000000';
  host.style.padding = landscape ? '28px 34px' : '36px 42px';
  host.style.boxSizing = 'border-box';
  host.style.fontFamily = "'Khmer OS Siemreap', 'Siemreap', serif";
  host.style.fontSize = landscape ? '11px' : '12px';
  host.style.lineHeight = '1.65';
  host.innerHTML = bodyInnerHtml;

  host.querySelectorAll<HTMLElement>('table.doc-tbl th, table.doc-tbl td').forEach((cell) => {
    cell.style.border = '1px solid #334155';
    cell.style.padding = '5px 6px';
  });
  host.querySelectorAll<HTMLElement>('table.doc-tbl th').forEach((th) => {
    if (!th.style.background) th.style.background = '#f1f5f9';
  });
  host.querySelectorAll<HTMLElement>('.num').forEach((cell) => {
    cell.style.textAlign = 'right';
    cell.style.fontVariantNumeric = 'tabular-nums';
    cell.style.whiteSpace = 'nowrap';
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
      width: hostWidth,
      windowWidth: hostWidth + 60,
      onclone: (_doc, clonedEl) => {
        rewriteExternalImagesToProxy(clonedEl);
      },
    });

    const pdf = new jsPDF({
      orientation: landscape ? 'landscape' : 'portrait',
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
        ctx.drawImage(canvas, 0, offsetY, canvas.width, currentSliceH, 0, 0, canvas.width, currentSliceH);
      }
      if (pageIndex > 0) pdf.addPage();
      const renderH = currentSliceH / pxPerMm;
      pdf.addImage(sliceCanvas.toDataURL('image/jpeg', 0.94), 'JPEG', margin, margin, usableWidth, renderH);
      offsetY += currentSliceH;
      pageIndex++;
    }

    const cleanName = filename.replace(/[\\/:*?"<>|]+/g, '_');
    const finalName = cleanName.endsWith('.pdf') ? cleanName : `${cleanName}.pdf`;
    triggerSafeBlobDownload(pdf.output('blob'), finalName);
  } finally {
    if (host.parentNode) host.parentNode.removeChild(host);
  }
}

function buildKingdomMottoHtml(withDivider = true): string {
  return `
    <div style="text-align:center;margin-bottom:4px;">
      <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:11.5px;line-height:1.75;color:#0f172a;">ព្រះរាជាណាចក្រកម្ពុជា</div>
      <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10.5px;line-height:1.65;color:#0f172a;">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
      ${withDivider ? `<div style="font-size:10px;letter-spacing:2px;color:#334155;margin-top:1px;">─────❖─────</div>` : ''}
    </div>`;
}

// 0. CASH DEPOSIT & WITHDRAWAL SCHEDULE (តារាងតាមដានដាក់ និងដកសាច់ប្រាក់ប្រចាំឆ្នាំ)
export function buildCashScheduleHtml(
  rows: FinanceCashScheduleRow[],
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): string {
  const totalAmount = rows.reduce((s, r) => s + (Number(r.amountRiels) || 0), 0);
  const khDates = getKhmerFormattedDates(new Date(), orgInfo.placeShort || 'ស្រែណូយ');
  const rowsHtml = rows
    .map(
      (r, idx) => `<tr>
        <td style="text-align:center;font-variant-numeric:tabular-nums;">${formatRielsNumLatin(r.code || idx + 1)}</td>
        <td style="background:#fef9c3;color:#0f172a;font-weight:700;">${esc(r.stageName)}</td>
        <td>${esc(r.fundType)}</td>
        <td style="text-align:center;white-space:nowrap;font-variant-numeric:tabular-nums;">${r.depositDate ? esc(formatYmdToSlash(r.depositDate)) : '-'}</td>
        <td style="text-align:center;white-space:nowrap;font-variant-numeric:tabular-nums;">${r.withdrawDate ? esc(formatYmdToSlash(r.withdrawDate)) : '-'}</td>
        <td style="text-align:center;">${esc(r.withdrawerName || '-')}</td>
        <td style="text-align:center;">${esc(r.withdrawerRole || '-')}</td>
        <td style="text-align:center;font-family:monospace;">${esc(r.refNo || '-')}</td>
        <td class="num" style="font-weight:700;background:#eff6ff;color:#1e3a8a;">${formatRielsNumLatin(r.amountRiels)} ៛</td>
      </tr>`
    )
    .join('');

  return `
    ${buildOfficialAdminHeaderHtml(orgInfo, config)}
    <div style="text-align:center;margin:4px 0 8px;">
      <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:13px;color:#0f172a;">តារាងតាមដានការដាក់ និងដកសាច់ប្រាក់ថវិកាសាលារៀន</div>
      <div style="font-size:10.5px;color:#334155;font-weight:700;margin-top:2px;">ឆ្នាំថវិកា ${toKhmerNum(config.fiscalYear)} · ${esc(config.bankName)} · គណនីលេខ ${esc(config.highSchoolAccountNo)}</div>
    </div>
    <table class="doc-tbl" style="width:100%;border-collapse:collapse;font-size:10.5px;">
      <thead>
        <tr>
          <th style="background:#1e3a8a;color:#ffffff;width:48px;">លេខកូដ</th>
          <th style="background:#1e3a8a;color:#ffffff;width:150px;">ឈ្មោះដំណាក់កាល/មូលនិធិ</th>
          <th style="background:#1e3a8a;color:#ffffff;">ប្រភេទមូលនិធិ / ចំណាយ</th>
          <th style="background:#1e3a8a;color:#ffffff;width:86px;">ថ្ងៃដាក់ប្រាក់</th>
          <th style="background:#1e3a8a;color:#ffffff;width:86px;">ថ្ងៃដកប្រាក់</th>
          <th style="background:#1e3a8a;color:#ffffff;width:84px;">អ្នកដកថវិកា</th>
          <th style="background:#1e3a8a;color:#ffffff;width:62px;">តួនាទី</th>
          <th style="background:#1e3a8a;color:#ffffff;width:128px;">លេខយោង</th>
          <th style="background:#1e3a8a;color:#ffffff;width:100px;">ចំនួនទឹកប្រាក់</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml || '<tr><td colspan="9" style="text-align:center;padding:12px;">មិនទាន់មានទិន្នន័យ</td></tr>'}
        <tr style="background:#f8fafc;font-weight:700;">
          <td colspan="8" style="text-align:right;">សរុបទឹកប្រាក់កត់ត្រាក្នុងតារាង (រៀល)</td>
          <td class="num" style="color:#1e3a8a;background:#dbeafe;">${formatRielsNumLatin(totalAmount)} ៛</td>
        </tr>
      </tbody>
    </table>
    <table class="sig-grid" style="width:100%;border:none;margin-top:14px;">
      <tr>
        <td style="width:45%;text-align:center;border:none;vertical-align:bottom;">
          <div>បានឃើញ និងឯកភាព</div>
          <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10px;margin-top:2px;">នាយក${esc(orgInfo.orgName)}</div>
          <div style="height:40px;"></div>
          <div style="font-weight:700;">${esc(config.principalName)}</div>
        </td>
        <td style="width:55%;text-align:center;border:none;vertical-align:top;line-height:1.7;">
          <div style="font-size:10px;">${esc(khDates.lunarLine)}</div>
          <div style="font-size:10px;">${esc(khDates.solarLine)}</div>
          <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10px;margin-top:2px;">ហេរញ្ញិក / គណនេយ្យករ</div>
          <div style="height:36px;"></div>
          <div style="font-weight:700;">${esc(config.cashierName)}</div>
        </td>
      </tr>
    </table>`;
}

export function printCashSchedule(
  rows: FinanceCashScheduleRow[],
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): void {
  printHtmlViaHiddenIframe(
    wrapPrintPageHtml('តារាងទិន្នន័យដាក់ និងដកសាច់ប្រាក់', buildCashScheduleHtml(rows, orgInfo, config), true)
  );
}

export async function exportCashSchedulePdf(
  rows: FinanceCashScheduleRow[],
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): Promise<void> {
  await exportFinanceHtmlToPdf(
    buildCashScheduleHtml(rows, orgInfo, config),
    `តារាងដាក់_ដកសាច់ប្រាក់_${config.fiscalYear}.pdf`,
    true
  );
}

// 1. QUARTERLY BUDGET PLAN MATRIX (ផែនការចំណាយលម្អិតថវិកាតាមត្រីមាសរបស់សាលារៀន — Screenshot 8)
export interface BudgetMatrixRow {
  key: string;
  labelKh: string;
  activityCode: string;
  accountCode: string;
  highlightYellow?: boolean;
  q1Hs: number;
  q1Ls: number;
  q1Tot: number;
  q2Hs: number;
  q2Ls: number;
  q2Tot: number;
  q3Hs: number;
  q3Ls: number;
  q3Tot: number;
  q4Hs: number;
  q4Ls: number;
  q4Tot: number;
}

export function buildBudgetMatrixRows(lines: FinanceBudgetLine[]): BudgetMatrixRow[] {
  const rowMap = new Map<string, BudgetMatrixRow>();

  PLAN_MATRIX_ACTIVITIES.forEach((act) => {
    const key = `${act.activityCode}__${act.accountCode}`;
    rowMap.set(key, {
      key,
      labelKh: `${toKhmerNum(act.activityCode)} (${toKhmerNum(act.accountCode)})`,
      activityCode: act.activityCode,
      accountCode: act.accountCode,
      highlightYellow: act.highlightYellow,
      q1Hs: 0, q1Ls: 0, q1Tot: 0,
      q2Hs: 0, q2Ls: 0, q2Tot: 0,
      q3Hs: 0, q3Ls: 0, q3Tot: 0,
      q4Hs: 0, q4Ls: 0, q4Tot: 0,
    });
  });

  lines.forEach((l) => {
    const actCode = (l.activityCode || '').trim();
    const acctCode = (l.accountCode || '').trim();
    const matchedPreset = PLAN_MATRIX_ACTIVITIES.find(
      (p) => (actCode && p.activityCode === actCode && p.accountCode === acctCode) || (!actCode && p.accountCode === acctCode)
    );
    const key = matchedPreset
      ? `${matchedPreset.activityCode}__${matchedPreset.accountCode}`
      : `${actCode || '0'}__${acctCode}`;
    if (!rowMap.has(key)) {
      rowMap.set(key, {
        key,
        labelKh: actCode ? `${toKhmerNum(actCode)} (${toKhmerNum(acctCode)})` : toKhmerNum(acctCode),
        activityCode: actCode || '-',
        accountCode: acctCode,
        q1Hs: 0, q1Ls: 0, q1Tot: 0,
        q2Hs: 0, q2Ls: 0, q2Tot: 0,
        q3Hs: 0, q3Ls: 0, q3Tot: 0,
        q4Hs: 0, q4Ls: 0, q4Tot: 0,
      });
    }
    const row = rowMap.get(key)!;
    if (l.schoolLevel === 'HIGH_SCHOOL') {
      row.q1Hs += l.q1Amount || 0;
      row.q2Hs += l.q2Amount || 0;
      row.q3Hs += l.q3Amount || 0;
      row.q4Hs += l.q4Amount || 0;
    } else {
      row.q1Ls += l.q1Amount || 0;
      row.q2Ls += l.q2Amount || 0;
      row.q3Ls += l.q3Amount || 0;
      row.q4Ls += l.q4Amount || 0;
    }
    row.q1Tot = row.q1Hs + row.q1Ls;
    row.q2Tot = row.q2Hs + row.q2Ls;
    row.q3Tot = row.q3Hs + row.q3Ls;
    row.q4Tot = row.q4Hs + row.q4Ls;
  });

  return Array.from(rowMap.values());
}

function fmtCellVal(n: number): string {
  return n > 0 ? formatRielsNumLatin(n) : '-';
}

export function buildQuarterlyPlanHtml(
  lines: FinanceBudgetLine[],
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig,
  levelFilter: FinanceSchoolLevel
): string {
  const filteredLines = lines.filter((l) => levelFilter === 'COMBINED' || l.schoolLevel === levelFilter);
  const matrixRows = buildBudgetMatrixRows(filteredLines);

  const totals = matrixRows.reduce(
    (acc, r) => ({
      q1Hs: acc.q1Hs + r.q1Hs,
      q1Ls: acc.q1Ls + r.q1Ls,
      q1Tot: acc.q1Tot + r.q1Tot,
      q2Hs: acc.q2Hs + r.q2Hs,
      q2Ls: acc.q2Ls + r.q2Ls,
      q2Tot: acc.q2Tot + r.q2Tot,
      q3Hs: acc.q3Hs + r.q3Hs,
      q3Ls: acc.q3Ls + r.q3Ls,
      q3Tot: acc.q3Tot + r.q3Tot,
      q4Hs: acc.q4Hs + r.q4Hs,
      q4Ls: acc.q4Ls + r.q4Ls,
      q4Tot: acc.q4Tot + r.q4Tot,
    }),
    { q1Hs: 0, q1Ls: 0, q1Tot: 0, q2Hs: 0, q2Ls: 0, q2Tot: 0, q3Hs: 0, q3Ls: 0, q3Tot: 0, q4Hs: 0, q4Ls: 0, q4Tot: 0 }
  );
  const sem1Tot = totals.q1Tot + totals.q2Tot;
  const sem2Tot = totals.q3Tot + totals.q4Tot;
  const annualTot = sem1Tot + sem2Tot;

  const rowsHtml = matrixRows
    .map((r) => {
      const codeBg = r.highlightYellow ? '#fef3c7' : '#dcfce7';
      return `<tr>
        <td style="background:${codeBg};color:#0f172a;text-align:center;font-weight:700;white-space:nowrap;">${esc(r.labelKh)}</td>
        <td class="num">${fmtCellVal(r.q1Hs)}</td>
        <td class="num">${fmtCellVal(r.q1Ls)}</td>
        <td class="num" style="background:#ecfdf5;color:#064e3b;font-weight:700;">${fmtCellVal(r.q1Tot)}</td>
        <td class="num">${fmtCellVal(r.q2Hs)}</td>
        <td class="num">${fmtCellVal(r.q2Ls)}</td>
        <td class="num" style="background:#ecfdf5;color:#064e3b;font-weight:700;">${fmtCellVal(r.q2Tot)}</td>
        <td class="num">${fmtCellVal(r.q3Hs)}</td>
        <td class="num">${fmtCellVal(r.q3Ls)}</td>
        <td class="num" style="background:#ecfdf5;color:#064e3b;font-weight:700;">${fmtCellVal(r.q3Tot)}</td>
        <td class="num">${fmtCellVal(r.q4Hs)}</td>
        <td class="num">${fmtCellVal(r.q4Ls)}</td>
        <td class="num" style="background:#ecfdf5;color:#064e3b;font-weight:700;">${fmtCellVal(r.q4Tot)}</td>
      </tr>`;
    })
    .join('');

  const khDates = getKhmerFormattedDates(new Date(), orgInfo.placeShort || 'ស្រែណូយ');

  return `
    ${buildKingdomMottoHtml(true)}
    <div style="text-align:left;margin-bottom:4px;">
      <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10px;color:#0f172a;">${esc(orgInfo.orgName)}</div>
    </div>
    <div style="text-align:center;margin-bottom:6px;">
      <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:13px;color:#0f172a;">ផែនការចំណាយលម្អិតថវិកាតាមត្រីមាសរបស់សាលារៀន ឆ្នាំ${toKhmerNum(config.fiscalYear)}</div>
      ${levelFilter !== 'COMBINED' ? `<div style="font-size:10px;font-weight:700;color:#334155;">${esc(getSchoolLevelLabel(levelFilter))}</div>` : ''}
    </div>
    <table class="doc-tbl" style="width:100%;border-collapse:collapse;font-size:10px;border:1.5px solid #0f172a;">
      <thead>
        <tr>
          <th rowspan="3" style="background:#f8fafc;width:110px;">លេខកូដ និងអនុគណនី</th>
          <th colspan="6" style="background:#f8fafc;font-size:11px;">ថវិកាឆមាសទី ១</th>
          <th colspan="6" style="background:#f8fafc;font-size:11px;">ថវិកាឆមាសទី ២</th>
        </tr>
        <tr>
          <th colspan="3" style="background:#ffffff;">ថវិកាត្រីមាសទី ១<br/><span style="font-weight:400;font-size:9px;">(មករា – មីនា)</span></th>
          <th colspan="3" style="background:#ffffff;">ថវិកាត្រីមាសទី ២<br/><span style="font-weight:400;font-size:9px;">(មេសា – មិថុនា)</span></th>
          <th colspan="3" style="background:#ffffff;">ថវិកាត្រីមាសទី ៣<br/><span style="font-weight:400;font-size:9px;">(កក្កដា – កញ្ញា)</span></th>
          <th colspan="3" style="background:#ffffff;">ថវិកាត្រីមាសទី ៤<br/><span style="font-weight:400;font-size:9px;">(តុលា – ធ្នូ)</span></th>
        </tr>
        <tr style="font-size:9px;">
          <th style="background:#ffedd5;">វិទ្យាល័យ</th>
          <th style="background:#ffffff;">អនុ.ក្នុងវិទ្យាល័យ</th>
          <th style="background:#ecfdf5;">សរុប</th>
          <th style="background:#ffedd5;">វិទ្យាល័យ</th>
          <th style="background:#ffffff;">អនុ.ក្នុងវិទ្យាល័យ</th>
          <th style="background:#ecfdf5;">សរុប</th>
          <th style="background:#ffedd5;">វិទ្យាល័យ</th>
          <th style="background:#ffffff;">អនុ.ក្នុងវិទ្យាល័យ</th>
          <th style="background:#ecfdf5;">សរុប</th>
          <th style="background:#ffedd5;">វិទ្យាល័យ</th>
          <th style="background:#ffffff;">អនុ.ក្នុងវិទ្យាល័យ</th>
          <th style="background:#ecfdf5;">សរុប</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        <tr style="background:#e0e7ff;color:#0f172a;font-weight:700;">
          <td style="text-align:center;">សរុបរួម</td>
          <td class="num">${formatRielsNumLatin(totals.q1Hs)}</td>
          <td class="num">${formatRielsNumLatin(totals.q1Ls)}</td>
          <td class="num">${formatRielsNumLatin(totals.q1Tot)}</td>
          <td class="num">${formatRielsNumLatin(totals.q2Hs)}</td>
          <td class="num">${formatRielsNumLatin(totals.q2Ls)}</td>
          <td class="num">${formatRielsNumLatin(totals.q2Tot)}</td>
          <td class="num">${formatRielsNumLatin(totals.q3Hs)}</td>
          <td class="num">${formatRielsNumLatin(totals.q3Ls)}</td>
          <td class="num">${formatRielsNumLatin(totals.q3Tot)}</td>
          <td class="num">${formatRielsNumLatin(totals.q4Hs)}</td>
          <td class="num">${formatRielsNumLatin(totals.q4Ls)}</td>
          <td class="num">${formatRielsNumLatin(totals.q4Tot)}</td>
        </tr>
      </tbody>
    </table>

    <table style="width:100%;border-collapse:collapse;border:none;margin-top:12px;">
      <tr>
        <td style="width:52%;vertical-align:top;border:none;padding:0;">
          <table class="doc-tbl" style="width:100%;border-collapse:collapse;margin-top:0;font-size:10.5px;">
            <tbody>
              <tr>
                <td style="font-weight:700;width:54%;background:#f8fafc;">ថវិកាប្រចាំឆ្នាំសរុប</td>
                <td class="num" style="font-weight:700;color:#065f46;width:23%;background:#ecfdf5;border:1.5px solid #15803d;">${formatRielsNumLatin(annualTot)}</td>
                <td class="num" style="font-weight:700;width:23%;background:#f8fafc;">${formatRielsNumLatin(annualTot)}</td>
              </tr>
              <tr>
                <td style="font-weight:700;">ថវិកាសម្រាប់ចំណាយក្នុងត្រីមាសទី ១</td>
                <td class="num" style="font-weight:700;">${formatRielsNumLatin(totals.q1Tot)}</td>
                <td rowspan="2" class="num" style="font-weight:700;vertical-align:middle;text-align:center;">${formatRielsNumLatin(sem1Tot)}</td>
              </tr>
              <tr>
                <td style="font-weight:700;">ថវិកាសម្រាប់ចំណាយក្នុងត្រីមាសទី ២</td>
                <td class="num" style="font-weight:700;">${formatRielsNumLatin(totals.q2Tot)}</td>
              </tr>
              <tr>
                <td style="font-weight:700;">ថវិកាសម្រាប់ចំណាយក្នុងត្រីមាសទី ៣</td>
                <td class="num" style="font-weight:700;">${formatRielsNumLatin(totals.q3Tot)}</td>
                <td rowspan="2" class="num" style="font-weight:700;vertical-align:middle;text-align:center;">${formatRielsNumLatin(sem2Tot)}</td>
              </tr>
              <tr>
                <td style="font-weight:700;">ថវិកាសម្រាប់ចំណាយក្នុងត្រីមាសទី ៤</td>
                <td class="num" style="font-weight:700;">${formatRielsNumLatin(totals.q4Tot)}</td>
              </tr>
            </tbody>
          </table>
        </td>
        <td style="width:24%;vertical-align:bottom;border:none;text-align:center;padding-left:12px;">
          <div style="font-size:10.5px;">បានឃើញ និងឯកភាព</div>
          <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10px;margin-top:2px;">នាយក${esc(orgInfo.orgName)}</div>
          <div style="height:40px;"></div>
          <div style="font-weight:700;font-size:10.5px;">${esc(config.principalName)}</div>
        </td>
        <td style="width:24%;vertical-align:top;border:none;text-align:center;padding-left:8px;line-height:1.65;">
          <div style="font-size:10px;">${esc(khDates.lunarLine)}</div>
          <div style="font-size:10px;">${esc(khDates.solarLine)}</div>
          <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10px;margin-top:2px;">ហេរញ្ញិកសាលា</div>
          <div style="height:36px;"></div>
          <div style="font-weight:700;font-size:10.5px;">${esc(config.cashierName)}</div>
        </td>
      </tr>
    </table>`;
}

export function printQuarterlyBudgetPlan(
  lines: FinanceBudgetLine[],
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig,
  levelFilter: FinanceSchoolLevel
): void {
  const inner = buildQuarterlyPlanHtml(lines, orgInfo, config, levelFilter);
  printHtmlViaHiddenIframe(wrapPrintPageHtml('ផែនការចំណាយប្រចាំត្រីមាស', inner, true));
}

export async function exportQuarterlyBudgetPlanPdf(
  lines: FinanceBudgetLine[],
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig,
  levelFilter: FinanceSchoolLevel
): Promise<void> {
  const inner = buildQuarterlyPlanHtml(lines, orgInfo, config, levelFilter);
  await exportFinanceHtmlToPdf(inner, `ផែនការចំណាយត្រីមាស_${config.fiscalYear}_${levelFilter}.pdf`, true);
}

// 2. BUDGET ARRIVAL NOTICE (សេចក្ដីជូនដំណឹងពីការចូលនៃថវិកាសាលារៀន)
function buildTacteingOrnamentSvg(): string {
  return `<div style="display:flex;justify-content:center;align-items:center;margin:4px 0 6px;">
    <svg width="136" height="16" viewBox="0 0 136 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M4 8 C22 8, 36 8, 52 8" stroke="#000000" stroke-width="1.1" />
      <circle cx="56" cy="8" r="1.6" fill="#000000" />
      <path d="M68 2 L74.5 8 L68 14 L61.5 8 Z" stroke="#000000" stroke-width="1.2" fill="#000000" />
      <circle cx="80" cy="8" r="1.6" fill="#000000" />
      <path d="M84 8 C100 8, 114 8, 132 8" stroke="#000000" stroke-width="1.1" />
    </svg>
  </div>`;
}

export function buildBudgetArrivalNoticeHtml(
  notice: FinanceBudgetNotice,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): string {
  const schoolName = (orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ').trim();
  const provName = (
    config.provincialDeptName || `មន្ទីរអប់រំ យុវជន និងកីឡា ${orgInfo.province || 'ខេត្ត សៀមរាប'}`
  ).trim();
  const distName = (
    config.districtOfficeName || `ការិយាល័យអប់រំ យុវជន និងកីឡា ${orgInfo.district || 'ស្រុកវ៉ារិន'}`
  ).trim();
  const transferDayKh = formatYmdToKhmerDay(notice.transferDate);
  const amtLatin = formatRielsNumLatin(notice.amountRiels);
  const rawWords = (notice.amountInWords || '').trim() || numberToKhmerWords(notice.amountRiels);
  const wordsWithUnit = rawWords.includes('រៀល') ? rawWords : `${rawWords} រៀលគត់`;
  const signerRole = (notice.signerRole || '').trim() || 'ប្រធាន គ ម ស';
  const signerName = (notice.signerName || '').trim();
  const purposeClean = (notice.purposeSummary || '').replace(/\bSOB\b/gi, 'SOF');

  return `
    <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-weight:normal;text-align:center;line-height:1.65;color:#000000;">
      <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
      <div>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
      ${buildTacteingOrnamentSvg()}
    </div>
    <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-weight:normal;margin-top:6px;text-align:left;line-height:1.65;color:#000000;">
      <div>${esc(distName)}</div>
      <div>${esc(schoolName)}</div>
    </div>
    <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-weight:normal;text-align:center;margin:15px 0 18px;font-size:12.5pt;color:#000000;">
      សេចក្ដីជូនដំណឹង
    </div>
    <div style="text-align:left;font-size:11.5pt;line-height:1.8;color:#000000;">
      <p style="text-indent:35px;margin:0;">
        គណៈកម្មការគ្រប់គ្រងមូលនិធិដំណើរការសាលា ${esc(schoolName)} សូមជម្រាបក្រុមការងារគណនេយ្យ${esc(provName)} និងក្រុមការងារគណនេយ្យ${esc(distName)} ទាំងអស់ជ្រាបថា៖
      </p>
      <div style="margin:8px 0;">
        នៅ${esc(transferDayKh)} ក្នុងគណនីធនាគាររបស់សាលា${esc(schoolName)}${notice.bankName ? ` (${esc(notice.bankName)}${notice.accountNo ? ` · គណនី៖ ${esc(notice.accountNo)}` : ''})` : ''} ទទួលបានថវិកាចំនួន <span style="font-weight:bold;font-variant-numeric:tabular-nums;">${amtLatin}</span> រៀលគត់ ជាអក្សរ( ${esc(wordsWithUnit)})
      </div>
      <div style="margin:8px 0 12px;">
        សម្រាប់៖ ${esc(purposeClean)}
      </div>
      <p style="text-indent:35px;margin:0;">
        អាស្រ័យហេតុនេះសូមលោក លោកស្រីជ្រាបជាព័ត៌មាន។
      </p>
    </div>
    <table class="sig-grid" style="width:100%;border:none;margin-top:26px;">
      <tr>
        <td style="width:35%;border:none;"></td>
        <td style="width:65%;text-align:center;border:none;line-height:1.75;color:#000000;">
          <div>${esc(notice.lunarDate)}</div>
          <div>${esc(notice.solarDate)}</div>
          <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-weight:normal;margin-top:5px;">${esc(signerRole)}</div>
          ${signerName ? `<div style="height:48px;"></div><div style="font-weight:700;">${esc(signerName)}</div>` : ''}
        </td>
      </tr>
    </table>`;
}

export function printBudgetArrivalNotice(
  notice: FinanceBudgetNotice,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): void {
  printHtmlViaHiddenIframe(
    wrapPrintPageHtml(`សេចក្ដីជូនដំណឹងថវិកាចូល — ${notice.docNumber}`, buildBudgetArrivalNoticeHtml(notice, orgInfo, config), false)
  );
}

export async function exportBudgetArrivalNoticePdf(
  notice: FinanceBudgetNotice,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): Promise<void> {
  await exportFinanceHtmlToPdf(
    buildBudgetArrivalNoticeHtml(notice, orgInfo, config),
    `សេចក្ដីជូនដំណឹងថវិកាចូល_${notice.quarter}_${notice.fiscalYear}.pdf`,
    false
  );
}

// 3. BANK WITHDRAWAL REQUEST (ពាក្យស្នើសុំដកប្រាក់ពីធនាគារ)
export function buildBankWithdrawalHtml(
  wd: FinanceBankWithdrawal,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): string {
  const schoolName = (orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ').trim();
  const distName = (
    config.districtOfficeName || `ការិយាល័យអប់រំ យុវជន និងកីឡា ${orgInfo.district || 'ស្រុកវ៉ារិន'}`
  ).trim();
  const amtLatin = formatRielsNumLatin(wd.totalAmountRiels);
  const rawWords = (wd.amountInWords || '').trim() || numberToKhmerWords(wd.totalAmountRiels);
  const wordsWithUnit = rawWords.includes('រៀល') ? rawWords : `${rawWords}រៀលគត់`;
  const requester = (wd.withdrawerSecondary || config.cashierName || 'ធន់ លាប').trim();
  const rawRole = (wd.withdrawerSecondaryRole || '').trim() || 'ជាគ្រូទទួលបន្ទុកផ្នែកគណនេយ្យ';
  const requesterRole = rawRole.startsWith('ជា') ? rawRole : `ជា${rawRole}`;
  const recipientTitle = (wd.recipientTitle || '').trim() || `លោកនាយក${schoolName}`;
  const approverRole = (wd.approverRole || '').trim() || 'ប្រធាន គ.ម.ស';
  const rawBank = (wd.bankName || config.bankName || 'អេស៊ីលីដា ភីអ៊ិលស៊ី ACLEDA Bank Plc.').trim();
  const bankDisplay = rawBank.startsWith('ធនាគារ') ? rawBank : `ធនាគារ ${rawBank}`;
  const accountNo = (wd.accountNo || config.highSchoolAccountNo || '').trim();
  const chequeNo = (wd.chequeOrSlipNo || '-').trim();
  const reqDayKh = formatYmdToKhmerDay(wd.requestDate);
  const purposeClean = (wd.purpose || '')
    .replace(/\bSOB\b/gi, 'SOF')
    .replace(/\s*\(កម្រិត(?:វិទ្យាល័យ|អនុវិទ្យាល័យ)\)/g, '')
    .trim();

  const solarRaw = (wd.solarDate || '').trim();
  const solarDisplay = solarRaw || `${(wd.placeName || orgInfo.placeShort || 'ស្រែណូយ').trim()}, ${reqDayKh}`;

  return `
    <div style="font-family:'Khmer OS Siemreap','Siemreap',serif;color:#000000;">
      <table class="sheet-grid" style="width:100%;border-collapse:collapse;table-layout:fixed;">
        <colgroup>
          <col style="width:3%;" />
          <col style="width:9.5%;" />
          <col style="width:10.5%;" />
          <col style="width:11%;" />
          <col style="width:17%;" />
          <col style="width:8.5%;" />
          <col style="width:8.5%;" />
          <col style="width:8%;" />
          <col style="width:8%;" />
          <col style="width:8%;" />
          <col style="width:8%;" />
        </colgroup>
        <tr style="height:24px;">
          <td colspan="11" class="moul" style="text-align:center;vertical-align:middle;font-size:11pt;">ព្រះរាជាណាចក្រកម្ពុជា</td>
        </tr>
        <tr style="height:24px;">
          <td colspan="11" class="moul" style="text-align:center;vertical-align:middle;font-size:11pt;">ជាតិ សាសនា ព្រះមហាក្សត្រ</td>
        </tr>
        <tr style="height:24px;">
          <td colspan="11" class="moul" style="text-align:left;vertical-align:middle;font-size:11pt;">${esc(distName)}</td>
        </tr>
        <tr style="height:24px;">
          <td colspan="11" class="moul" style="text-align:left;vertical-align:middle;font-size:11pt;">${esc(schoolName)}</td>
        </tr>
        <tr style="height:36px;">
          <td colspan="4" style="text-align:right;vertical-align:middle;font-size:11pt;">ខ្ញុំបាទ/នាងខ្ញុំឈ្មោះ&nbsp;&nbsp;</td>
          <td colspan="2" class="moul" style="text-align:center;vertical-align:middle;font-size:11pt;">${esc(requester)}</td>
          <td colspan="5" style="font-weight:bold;text-align:left;vertical-align:middle;font-size:11pt;">${esc(requesterRole)}</td>
        </tr>
        <tr style="height:24px;">
          <td colspan="11" class="moul" style="text-align:center;vertical-align:middle;font-size:11pt;">សូមគោរពជូន</td>
        </tr>
        <tr style="height:24px;">
          <td colspan="11" class="moul" style="text-align:center;vertical-align:middle;font-size:11pt;">${esc(recipientTitle)}</td>
        </tr>
        <tr style="height:30px;">
          <td></td>
          <td colspan="3" style="text-align:left;vertical-align:middle;font-size:10.5pt;white-space:nowrap;font-family:'Khmer OS Siemreap','Siemreap',serif;"><span class="moul" style="font-size:10pt;">កម្មវត្ថុ៖</span> សំណើសុំដកប្រាក់ចំនួន៖</td>
          <td class="khmer-os" style="font-weight:bold;text-align:left;vertical-align:middle;font-size:10pt;white-space:nowrap;font-variant-numeric:tabular-nums;">${amtLatin} រៀល</td>
          <td class="khmer-os" style="text-align:center;vertical-align:middle;font-size:11pt;">ជាអក្សរ</td>
          <td colspan="5" class="khmer-os" style="font-weight:bold;text-align:left;vertical-align:middle;font-size:11pt;">${esc(wordsWithUnit)}</td>
        </tr>
        <tr style="height:30px;">
          <td></td>
          <td></td>
          <td style="text-align:left;font-size:12pt;">សម្រាប់៖</td>
          <td colspan="8" class="khmer-os" style="text-align:left;font-size:11pt;">${esc(purposeClean)}</td>
        </tr>
        <tr style="height:14px;">
          <td colspan="11"></td>
        </tr>
        <tr style="height:30px;">
          <td></td>
          <td></td>
          <td colspan="9" style="text-align:left;font-size:11.5pt;">តបតាមកម្មវត្ថុខាងលើ សូមលោកនាយក/លោកស្រីនាយិកា មេត្តាពិនិត្យលទ្ធភាពអនុញ្ញាតឱ្យដកថវិកា</td>
        </tr>
        <tr style="height:30px;">
          <td></td>
          <td style="text-align:left;font-size:12pt;">ចំនួន</td>
          <td colspan="2" class="siemreap" style="font-weight:bold;text-align:left;font-size:11pt;white-space:nowrap;font-variant-numeric:tabular-nums;">${amtLatin} រៀល</td>
          <td class="khmer-os" style="text-align:center;font-size:11pt;">ជាអក្សរ</td>
          <td colspan="6" class="siemreap" style="font-weight:bold;text-align:left;font-size:11pt;">${esc(wordsWithUnit)}</td>
        </tr>
        <tr style="height:30px;">
          <td></td>
          <td colspan="10" style="text-align:left;font-size:11.5pt;">ពី${esc(bankDisplay)} &nbsp;ក្នុងគណនីលេខ៖ &nbsp;&nbsp;<span style="font-variant-numeric:tabular-nums;">${esc(accountNo)}</span></td>
        </tr>
        <tr style="height:30px;">
          <td></td>
          <td colspan="3" style="text-align:left;font-size:11.5pt;white-space:nowrap;">ដោយប្រើមូលប្បទានបត្រលេខ៖</td>
          <td class="khmer-os" style="font-weight:bold;text-align:left;font-size:12pt;font-variant-numeric:tabular-nums;">${esc(chequeNo)}</td>
          <td class="khmer-os" style="text-align:right;font-size:11pt;">ចុះ</td>
          <td colspan="5" class="khmer-os" style="text-align:left;font-size:11pt;">${esc(reqDayKh)}</td>
        </tr>
        <tr style="height:30px;">
          <td></td>
          <td style="text-align:left;font-size:12pt;">សម្រាប់</td>
          <td colspan="9" class="khmer-os" style="text-align:left;font-size:12pt;">${esc(purposeClean)}</td>
        </tr>
        <tr style="height:30px;">
          <td></td>
          <td colspan="10" class="khmer-os" style="text-align:left;font-size:11pt;">ដោយក្ដីអនុគ្រោះ ។</td>
        </tr>
        <tr style="height:30px;">
          <td></td>
          <td></td>
          <td colspan="9" style="text-align:left;font-size:11.5pt;">សូមលោកនាយក/លោកស្រីនាយិកា ទទួលនូវការគោរពដ៏ខ្ពង់ខ្ពស់អំពីខ្ញុំ</td>
        </tr>
        <tr style="height:14px;">
          <td colspan="11"></td>
        </tr>
        <tr>
          <td colspan="5"></td>
          <td colspan="6" style="text-align:center;vertical-align:middle;font-size:11pt;white-space:nowrap;font-family:'Khmer OS Siemreap','Siemreap',serif;">${esc(wd.lunarDate || '')}</td>
        </tr>
        <tr>
          <td colspan="5"></td>
          <td colspan="6" style="text-align:center;vertical-align:middle;font-size:11pt;white-space:nowrap;font-family:'Khmer OS Siemreap','Siemreap',serif;">${esc(solarDisplay)}</td>
        </tr>
        <tr>
          <td colspan="5"></td>
          <td colspan="6" class="moul" style="text-align:center;font-size:11pt;">អ្នកស្នើសុំ</td>
        </tr>
        <tr>
          <td></td>
          <td colspan="3" style="text-align:center;vertical-align:middle;font-size:12pt;font-family:'Khmer OS Siemreap','Siemreap',serif;">បានឃើញ និងឯកភាព</td>
          <td colspan="7"></td>
        </tr>
        <tr>
          <td></td>
          <td colspan="3" class="moul" style="text-align:center;vertical-align:top;font-size:12pt;padding-top:4px;">${esc(approverRole)}</td>
          <td colspan="4"></td>
          <td colspan="2" class="moul" style="text-align:center;font-size:10pt;padding-top:70px;">${esc(requester)}</td>
          <td></td>
        </tr>
      </table>
    </div>`;
}

export function printBankWithdrawalRequest(
  wd: FinanceBankWithdrawal,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): void {
  printHtmlViaHiddenIframe(
    wrapPrintPageHtml('សំណើសុំដកប្រាក់ពីធនាគារ', buildBankWithdrawalHtml(wd, orgInfo, config), false)
  );
}

export async function exportBankWithdrawalRequestPdf(
  wd: FinanceBankWithdrawal,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): Promise<void> {
  await exportFinanceHtmlToPdf(
    buildBankWithdrawalHtml(wd, orgInfo, config),
    `ពាក្យស្នើសុំដកប្រាក់ពីធនាគារ_${wd.quarter || wd.requestDate}.pdf`,
    false
  );
}

// 4. TEACHER BUDGET REQUEST (ពាក្យស្នើសុំថវិការបស់គ្រូ / លេខាធិការ)
export function buildTeacherBudgetRequestHtml(
  req: FinanceTeacherRequest,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): string {
  const schoolName = (orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ').trim();
  const distName = (
    config.districtOfficeName || `ការិយាល័យអប់រំ យុវជន និងកីឡា ${orgInfo.district || 'ស្រុកវ៉ារិន'}`
  ).trim();
  const amtLatin = formatRielsNumLatin(req.totalAmountRiels);
  const rawWords = (req.amountInWords || '').trim() || numberToKhmerWords(req.totalAmountRiels);
  const wordsWithUnit = rawWords.includes('រៀល') ? rawWords : `${rawWords}រៀលគត់`;
  const actMain = (req.activityCode || '1').trim();
  const subAct = (req.subActivityCode || '1.1').trim();
  const actTitle = (req.activityTitle || 'កិច្ចដំណើរការរដ្ឋបាល').trim();
  const accountCode = (req.accountCode || '60028').trim();
  const recipientTitle = (req.recipientTitle || '').trim() || `លោកនាយក${schoolName}`;
  const approverRole = (req.approverRole || '').trim() || 'ប្រធាន គ.ម.ស';
  const treasurerRole = (req.treasurerRole || '').trim() || 'ហេរញ្ញិក';
  const treasurerName = (req.treasurerName || config.cashierName || 'ធន់ លាប').trim();

  const deptClean = (req.departmentOrClass || '').trim();
  const roleClean = (req.requesterRole || '').trim();
  let roleDeptDisplay = '';
  if (deptClean) {
    if (deptClean.startsWith('ជា')) {
      roleDeptDisplay = deptClean;
    } else if (/^ថ្នាក់ទី/.test(deptClean)) {
      const baseRole = roleClean ? (roleClean.startsWith('ជា') ? roleClean : `ជា${roleClean}`) : 'ជាគ្រូទទួលបន្ទុក';
      roleDeptDisplay = `${baseRole} ${deptClean}`;
    } else {
      roleDeptDisplay = roleClean
        ? `${roleClean.startsWith('ជា') ? roleClean : `ជា${roleClean}`} ${deptClean}`
        : `ជា${deptClean}`;
    }
  } else {
    const fallbackRole = normalizeKhmerRole(roleClean, 'គ្រូបង្រៀន');
    roleDeptDisplay = `ជា${fallbackRole}`;
  }

  const itemsList =
    req.items && req.items.length > 0
      ? req.items
          .map((it) => {
            const desc = (it.description || '').trim();
            if (!desc) return '';
            return it.quantity > 1 && it.unit ? `${desc} (${toKhmerNum(it.quantity)} ${it.unit})` : desc;
          })
          .filter(Boolean)
          .join(' ')
      : '';
  const purposeClean = (req.purpose || '').trim();
  const detailText = purposeClean || itemsList || actTitle;

  return `
    <div style="font-family:'Khmer OS Siemreap','Siemreap',serif;color:#000000;">
      <table class="sheet-grid" style="width:100%;border-collapse:collapse;table-layout:fixed;">
        <colgroup>
          <col style="width:3%;" />
          <col style="width:9.5%;" />
          <col style="width:10.5%;" />
          <col style="width:11%;" />
          <col style="width:17%;" />
          <col style="width:8.5%;" />
          <col style="width:8.5%;" />
          <col style="width:8%;" />
          <col style="width:8%;" />
          <col style="width:8%;" />
          <col style="width:8%;" />
        </colgroup>
        <tr style="height:24px;">
          <td colspan="11" class="moul" style="text-align:center;vertical-align:middle;font-size:11pt;">ព្រះរាជាណាចក្រកម្ពុជា</td>
        </tr>
        <tr style="height:24px;">
          <td colspan="11" class="moul" style="text-align:center;vertical-align:middle;font-size:11pt;">ជាតិ សាសនា ព្រះមហាក្សត្រ</td>
        </tr>
        <tr style="height:22px;">
          <td colspan="11" style="text-align:center;vertical-align:middle;">${buildTacteingOrnamentSvg()}</td>
        </tr>
        <tr style="height:24px;">
          <td colspan="11" class="moul" style="text-align:left;vertical-align:middle;font-size:11pt;">${esc(distName)}</td>
        </tr>
        <tr style="height:24px;">
          <td colspan="11" class="moul" style="text-align:left;vertical-align:middle;font-size:11pt;">${esc(schoolName)}</td>
        </tr>
        <tr style="height:36px;">
          <td></td>
          <td></td>
          <td colspan="2" style="text-align:left;vertical-align:middle;font-size:11pt;">ខ្ញុំបាទ/នាងខ្ញុំឈ្មោះ&nbsp;&nbsp;</td>
          <td colspan="2" class="moul" style="text-align:center;vertical-align:middle;font-size:11pt;">${esc(req.requesterName)}</td>
          <td colspan="5" style="text-align:left;vertical-align:middle;font-size:11pt;">${esc(roleDeptDisplay)}</td>
        </tr>
        <tr style="height:24px;">
          <td colspan="11" class="moul" style="text-align:center;vertical-align:middle;font-size:11pt;">សូមគោរពជូន</td>
        </tr>
        <tr style="height:24px;">
          <td colspan="11" class="moul" style="text-align:center;vertical-align:middle;font-size:11pt;">${esc(recipientTitle)}</td>
        </tr>
        <tr style="height:29px;">
          <td></td>
          <td colspan="3" style="font-family:'Khmer OS Siemreap','Siemreap',serif;font-weight:bold;text-align:left;vertical-align:middle;font-size:10.5pt;white-space:nowrap;">កម្មវត្ថុ៖ សំណើសុំដកប្រាក់ចំនួន៖</td>
          <td style="font-weight:bold;text-align:left;vertical-align:middle;font-size:10pt;white-space:nowrap;font-variant-numeric:tabular-nums;">${amtLatin} រៀល</td>
          <td style="text-align:center;vertical-align:middle;font-size:11pt;">ជាអក្សរ</td>
          <td colspan="5" style="font-weight:bold;text-align:left;vertical-align:middle;font-size:10.5pt;">${esc(wordsWithUnit)}</td>
        </tr>
        <tr style="height:29px;">
          <td></td>
          <td></td>
          <td style="text-align:left;font-size:11pt;">សម្រាប់៖</td>
          <td colspan="8" style="font-weight:bold;text-align:left;font-size:11pt;">អនុគណនី ${esc(accountCode)} សកម្មភាពទី ${esc(actMain)} សកម្មភាពរង ${esc(subAct)} &nbsp;${esc(actTitle)}</td>
        </tr>
        <tr style="height:29px;">
          <td></td>
          <td></td>
          <td style="text-align:left;font-size:11.5pt;">ដើម្បី</td>
          <td colspan="8" style="font-weight:bold;text-align:left;font-size:11pt;">${esc(detailText)}</td>
        </tr>
        <tr style="height:29px;">
          <td></td>
          <td></td>
          <td colspan="9" style="text-align:left;font-size:11pt;">តបតាមកម្មវត្ថុខាងលើ សូមលោកនាយក/លោកស្រីនាយិកា មេត្តាពិនិត្យលទ្ធភាពអនុញ្ញាតឱ្យដកថវិកា</td>
        </tr>
        <tr style="height:29px;">
          <td></td>
          <td style="text-align:left;font-size:11pt;">ចំនួន</td>
          <td colspan="2" style="font-weight:bold;text-align:center;font-size:11pt;white-space:nowrap;font-variant-numeric:tabular-nums;">${amtLatin} រៀល</td>
          <td style="text-align:center;font-size:11pt;">ជាអក្សរ</td>
          <td colspan="6" style="font-weight:bold;text-align:left;font-size:11pt;">${esc(wordsWithUnit)}</td>
        </tr>
        <tr style="height:29px;">
          <td></td>
          <td style="text-align:left;font-size:11pt;">សម្រាប់</td>
          <td colspan="9" style="font-weight:bold;text-align:left;font-size:11pt;">អនុគណនី ${esc(accountCode)} សកម្មភាពទី ${esc(actMain)} សកម្មភាពរង ${esc(subAct)} &nbsp;${esc(actTitle)}</td>
        </tr>
        <tr style="height:29px;">
          <td></td>
          <td colspan="10" style="text-align:left;font-size:11pt;">ដោយក្ដីអនុគ្រោះ ។</td>
        </tr>
        <tr style="height:29px;">
          <td></td>
          <td></td>
          <td colspan="9" style="text-align:left;font-size:11pt;">សូមលោកនាយក/លោកស្រីនាយិកា ទទួលនូវការគោរពដ៏ខ្ពង់ខ្ពស់អំពីខ្ញុំ</td>
        </tr>
        <tr style="height:14px;">
          <td colspan="11"></td>
        </tr>
        <tr>
          <td colspan="5"></td>
          <td colspan="6" style="text-align:center;vertical-align:middle;font-size:11pt;">${esc(req.lunarDate || '')}</td>
        </tr>
        <tr>
          <td colspan="5"></td>
          <td colspan="6" style="text-align:center;vertical-align:middle;font-size:11pt;">${esc(req.solarDate || '')}</td>
        </tr>
        <tr>
          <td></td>
          <td colspan="3" style="text-align:center;vertical-align:middle;font-size:11.5pt;">បានពិនិត្យត្រឹមត្រូវ</td>
          <td></td>
          <td colspan="6" class="moul" style="text-align:center;font-size:11pt;">អ្នកស្នើសុំ</td>
        </tr>
        <tr>
          <td></td>
          <td colspan="3" class="moul" style="text-align:center;vertical-align:middle;font-size:11.5pt;">${esc(treasurerRole)}</td>
          <td colspan="7"></td>
        </tr>
        <tr>
          <td colspan="8"></td>
          <td colspan="2" style="text-align:center;font-size:11pt;padding-top:28px;">${esc(req.requesterName)}</td>
          <td></td>
        </tr>
        <tr>
          <td></td>
          <td colspan="3" class="moul" style="text-align:center;font-size:10pt;padding-top:12px;">${esc(treasurerName)}</td>
          <td colspan="7"></td>
        </tr>
        <tr>
          <td colspan="3"></td>
          <td colspan="5" style="font-weight:bold;text-align:center;vertical-align:middle;font-size:11.5pt;padding-top:8px;">បានឃើញ និងឯកភាព</td>
          <td colspan="3"></td>
        </tr>
        <tr>
          <td colspan="3"></td>
          <td colspan="5" style="text-align:center;font-size:11pt;">ផ្ដល់ថវិកាចំនួន ៖ ${amtLatin} រៀល ជាអក្សរ</td>
          <td colspan="3"></td>
        </tr>
        <tr>
          <td colspan="3"></td>
          <td colspan="5" style="text-align:center;font-size:10pt;">${esc(wordsWithUnit)}</td>
          <td colspan="3"></td>
        </tr>
        <tr>
          <td colspan="3"></td>
          <td colspan="5" class="moul" style="text-align:center;vertical-align:middle;font-size:11.5pt;padding-top:4px;">${esc(approverRole)}</td>
          <td colspan="3"></td>
        </tr>
      </table>
    </div>`;
}

export function printTeacherBudgetRequest(
  req: FinanceTeacherRequest,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): void {
  printHtmlViaHiddenIframe(
    wrapPrintPageHtml(`ពាក្យស្នើសុំថវិកា — ${req.requesterName}`, buildTeacherBudgetRequestHtml(req, orgInfo, config), false)
  );
}

export async function exportTeacherBudgetRequestPdf(
  req: FinanceTeacherRequest,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): Promise<void> {
  await exportFinanceHtmlToPdf(
    buildTeacherBudgetRequestHtml(req, orgInfo, config),
    `ពាក្យស្នើសុំថវិកា_${req.requesterName}.pdf`,
    false
  );
}

// 5. CASH COUNT SHEET (របាយការណ៍ស្ដីពីប្រភេទក្រដាសប្រាក់)
export function buildCashCountSheetHtml(
  cc: FinanceCashCount,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): string {
  const schoolName = (orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ').trim();
  const distName = (
    config.districtOfficeName || `ការិយាល័យអប់រំ យុវជន និងកីឡា ${orgInfo.district || 'ស្រុកវ៉ារិន'}`
  ).trim();
  const extraDenoms = cc.denominations.filter(
    (d) => !CASH_COUNT_STANDARD_DENOMS.includes(d.denomination) && d.count > 0
  );
  const allRows: Array<{ index: number; denom: number | null; count: number }> = CASH_COUNT_STANDARD_DENOMS.map(
    (denom, i) => {
      const found = cc.denominations.find((d) => d.denomination === denom);
      return { index: i + 1, denom, count: found?.count || 0 };
    }
  );
  for (let idx = 0; idx < 2; idx++) {
    const extra = extraDenoms[idx];
    allRows.push({
      index: 10 + idx,
      denom: extra ? extra.denomination : null,
      count: extra ? extra.count : 0,
    });
  }

  const totalSheets = allRows.reduce((s, r) => s + (r.count || 0), 0);
  const totalAmount = allRows.reduce((s, r) => s + (r.denom ? r.denom * (r.count || 0) : 0), 0);
  const rawWords = (cc.amountInWords || '').trim() || numberToKhmerWords(totalAmount);
  const wordsWithUnit = rawWords.includes('រៀល') ? rawWords : `${rawWords}រៀលគត់`;
  const viceChairRole = (cc.viceChairRole || '').trim() || 'អនុប្រធាន គ.ម.ស';
  const treasurerRole = (cc.treasurerRole || '').trim() || 'ហេរញ្ញិក';
  const approverRole = (cc.approverRole || '').trim() || 'ប្រធាន គ.ម.ស';
  const cashierName = (cc.cashierName || config.cashierName || 'ធន់ លាប').trim();
  const cellBase = 'height:28px;padding:2px 6px;vertical-align:middle;line-height:1.5;';
  const cellBordered = `${cellBase}border:1px solid #000000;`;
  const cellTint = `${cellBordered}background-color:#FFF2CC;`;

  const rowsHtml = allRows
    .map((r) => {
      const amt = r.denom && r.count > 0 ? r.denom * r.count : 0;
      return `<tr>
        <td style="${cellBordered}text-align:center;font-variant-numeric:tabular-nums;">${r.index}</td>
        <td style="${cellTint}text-align:center;font-variant-numeric:tabular-nums;">${r.denom ? `${formatRielsNumLatin(r.denom)} ៛` : ''}</td>
        <td style="${cellBordered}text-align:center;font-variant-numeric:tabular-nums;">${r.count > 0 ? formatRielsNumLatin(r.count) : ''}</td>
        <td style="${cellTint}text-align:right;font-variant-numeric:tabular-nums;">${formatRielsNumLatin(amt)} ៛</td>
      </tr>`;
    })
    .join('');

  return `
    <div style="font-family:'Khmer OS Siemreap','Siemreap',serif;font-size:11pt;color:#000000;">
      <table class="sheet-grid" style="width:100%;border-collapse:collapse;table-layout:fixed;">
        <colgroup>
          <col style="width:9%;" />
          <col style="width:25%;" />
          <col style="width:28%;" />
          <col style="width:38%;" />
        </colgroup>
        <tr>
          <td colspan="4" class="moul" style="${cellBase}text-align:center;font-size:11pt;">ព្រះរាជាណាចក្រកម្ពុជា</td>
        </tr>
        <tr>
          <td colspan="4" class="moul" style="${cellBase}text-align:center;font-size:11pt;">ជាតិ សាសនា ព្រះមហាក្សត្រ</td>
        </tr>
        <tr>
          <td colspan="4" style="${cellBase}"></td>
        </tr>
        <tr>
          <td colspan="4" class="moul" style="${cellBase}text-align:left;font-size:11pt;">${esc(distName)}</td>
        </tr>
        <tr>
          <td colspan="4" class="moul" style="${cellBase}text-align:left;font-size:11pt;">${esc(schoolName)}</td>
        </tr>
        <tr>
          <td colspan="4" class="moul" style="${cellBase}text-align:center;font-size:10pt;">របាយការណ៍ស្ដីពីប្រភេទក្រដាសប្រាក់</td>
        </tr>
        <tr>
          <td colspan="4" class="moul" style="${cellBase}text-align:center;font-size:10pt;">ប្រចាំ${esc(formatYmdToKhmerDay(cc.countDate))}</td>
        </tr>
        <tr>
          <td style="${cellTint}text-align:center;">ល.រ</td>
          <td style="${cellTint}text-align:center;">ប្រភេទក្រដាសប្រាក់</td>
          <td style="${cellTint}text-align:center;">ចំនួនសន្លឹក</td>
          <td style="${cellTint}text-align:center;">ចំនួនទឹកប្រាក់</td>
        </tr>
        ${rowsHtml}
        <tr>
          <td rowspan="2" colspan="2" style="${cellTint}text-align:center;">សរុប</td>
          <td style="${cellTint}text-align:center;font-variant-numeric:tabular-nums;">${formatRielsNumLatin(totalSheets)}</td>
          <td style="${cellTint}text-align:right;font-variant-numeric:tabular-nums;">${formatRielsNumLatin(totalAmount)} ៛</td>
        </tr>
        <tr style="height:36px;">
          <td colspan="2" style="${cellBordered}text-align:center;">${esc(wordsWithUnit)}</td>
        </tr>
        <tr>
          <td colspan="2" style="${cellBase}"></td>
          <td colspan="2" style="${cellBase}text-align:center;white-space:nowrap;">${esc(cc.lunarDate)}</td>
        </tr>
        <tr>
          <td colspan="2" style="${cellBase}text-align:center;">បានពិនិត្យត្រឹមត្រូវ</td>
          <td colspan="2" style="${cellBase}text-align:center;white-space:nowrap;">${esc(cc.solarDate)}</td>
        </tr>
        <tr>
          <td colspan="2" class="moul" style="${cellBase}text-align:center;font-size:10pt;">${esc(viceChairRole)}</td>
          <td colspan="2" class="moul" style="${cellBase}text-align:center;font-size:10pt;">${esc(treasurerRole)}</td>
        </tr>
        <tr>
          <td colspan="4" style="${cellBase}"></td>
        </tr>
        <tr>
          <td colspan="3" style="${cellBase}"></td>
          <td style="${cellBase}text-align:left;padding-left:55px;">${esc(cashierName)}</td>
        </tr>
        <tr>
          <td colspan="4" style="${cellBase}"></td>
        </tr>
        <tr>
          <td colspan="4" style="${cellBase}"></td>
        </tr>
        <tr>
          <td colspan="4" style="${cellBase}text-align:center;">បានឃើញ និងឯកភាព</td>
        </tr>
        <tr>
          <td colspan="4" class="moul" style="${cellBase}text-align:center;font-size:10pt;">${esc(approverRole)}</td>
        </tr>
      </table>
    </div>`;
}

export function printCashCountSheet(
  cc: FinanceCashCount,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): void {
  printHtmlViaHiddenIframe(wrapPrintPageHtml(`តារាងរាប់សាច់ប្រាក់ — ${cc.countDate}`, buildCashCountSheetHtml(cc, orgInfo, config), false));
}

export async function exportCashCountSheetPdf(
  cc: FinanceCashCount,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): Promise<void> {
  await exportFinanceHtmlToPdf(buildCashCountSheetHtml(cc, orgInfo, config), `តារាងរាប់សាច់ប្រាក់_${cc.countDate}.pdf`, false);
}

// 6. PROCUREMENT PLAN (បញ្ជីរាយមុខទំនិញ-សកម្មភាព ដែលស្នើសុំទិញ)
export function buildProcurementPlanHtml(
  items: FinanceProcurementItem[],
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig,
  levelFilter: FinanceSchoolLevel,
  quarterFilter: FinanceQuarter | 'ALL',
  overrides?: {
    requesterName?: string;
    requesterRole?: string;
    activityCode?: string;
    subActivityCode?: string;
    activityTitle?: string;
    lunarDate?: string;
    solarDate?: string;
    fiscalYear?: string;
    skipFilter?: boolean;
  }
): string {
  const filtered = overrides?.skipFilter
    ? items
    : items.filter(
        (it) =>
          (levelFilter === 'COMBINED' || it.schoolLevel === levelFilter) &&
          (quarterFilter === 'ALL' || it.quarter === quarterFilter)
      );
  const grandTotal = filtered.reduce((s, it) => s + (it.totalRiels || 0), 0);
  const first = filtered[0];
  const levelTitle =
    levelFilter === 'HIGH_SCHOOL'
      ? 'វិទ្យាល័យ'
      : levelFilter === 'LOWER_SECONDARY'
        ? 'អនុវិទ្យាល័យ'
        : 'វិទ្យាល័យ និងអនុវិទ្យាល័យ';
  const requesterName = overrides?.requesterName || first?.requesterName || config.accountantName;
  const requesterRole = normalizeKhmerRole(overrides?.requesterRole || first?.requesterRole, 'លេខាធិការ');
  const actCode = overrides?.activityCode || first?.activityCode || '១';
  const subActCode = overrides?.subActivityCode || first?.subActivityCode || '១.១';
  const actTitle = overrides?.activityTitle || first?.activityTitle || 'កិច្ចដំណើរការរដ្ឋបាល';
  const fiscalYearDisplay = overrides?.fiscalYear || config.fiscalYear;
  const qLabel = quarterFilter === 'ALL' ? 'ប្រចាំឆ្នាំ' : getQuarterLabel(quarterFilter);

  const provName = config.provincialDeptName || `មន្ទីរអប់រំ យុវជន និងកីឡា ${orgInfo.province || 'ខេត្តសៀមរាប'}`;
  const distName = config.districtOfficeName || `ការិយាល័យអប់រំ យុវជន និងកីឡា ${orgInfo.district || 'ស្រុកវ៉ារិន'}`;
  const schoolName = (orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ').trim();

  const cellBaseStyle =
    "border:1px solid #000000;padding:6px 7px;vertical-align:middle;font-size:10pt;line-height:1.55;color:#000000;font-family:'Khmer OS Siemreap','Siemreap',serif;";

  const minRows = Math.max(filtered.length, 10);
  const rowsHtml = Array.from({ length: minRows }, (_, idx) => {
    const it = filtered[idx];
    if (!it) {
      return `<tr style="height:30px;">
        <td style="${cellBaseStyle}text-align:center;color:#94a3b8;">&nbsp;</td>
        <td style="${cellBaseStyle}">&nbsp;</td>
        <td style="${cellBaseStyle}">&nbsp;</td>
        <td style="${cellBaseStyle}">&nbsp;</td>
        <td style="${cellBaseStyle}">&nbsp;</td>
        <td style="${cellBaseStyle}">&nbsp;</td>
        <td style="${cellBaseStyle}">&nbsp;</td>
      </tr>`;
    }
    return `<tr style="height:30px;">
      <td style="${cellBaseStyle}text-align:center;font-variant-numeric:tabular-nums;">${toKhmerNum(idx + 1)}</td>
      <td style="${cellBaseStyle}text-align:left;word-break:break-word;">${esc(it.itemName)}${it.specification ? ` <span style="color:#334155;">(${esc(it.specification)})</span>` : ''}</td>
      <td style="${cellBaseStyle}text-align:center;white-space:nowrap;">${esc(it.unit)}</td>
      <td style="${cellBaseStyle}text-align:center;font-variant-numeric:tabular-nums;white-space:nowrap;">${toKhmerNum(it.quantity)}</td>
      <td class="num" style="${cellBaseStyle}text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;">${formatRielsNumLatin(it.unitPriceRiels)}</td>
      <td class="num" style="${cellBaseStyle}text-align:right;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap;">${formatRielsNumLatin(it.totalRiels)}</td>
      <td style="${cellBaseStyle}text-align:left;word-break:break-word;">${esc(it.note || it.supplierName || '')}</td>
    </tr>`;
  }).join('');

  const khDates = getKhmerFormattedDates(new Date(), orgInfo.placeShort || 'ស្រែណូយ');
  const lunarLine = overrides?.lunarDate || khDates.lunarLine;
  const solarLine = overrides?.solarDate || khDates.solarLine;
  const chairLabel =
    config.committeeChairName && config.committeeChairName !== 'ប្រធាន គ ម ស' && config.committeeChairName !== 'ប្រធាន គ.ម.ស.'
      ? config.committeeChairName
      : config.principalName;

  const thStyle =
    "border:1px solid #000000;background:#f1f5f9;color:#000000;font-weight:700;text-align:center;vertical-align:middle;padding:7px 6px;font-size:10pt;line-height:1.5;font-family:'Khmer OS Siemreap','Siemreap',serif;";

  return `
    <div style="font-family:'Khmer OS Siemreap','Siemreap',serif;color:#000000;">
      <div style="text-align:center;margin-bottom:6px;">
        <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:11pt;line-height:1.75;color:#000000;">ព្រះរាជាណាចក្រកម្ពុជា</div>
        <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10.5pt;line-height:1.65;color:#000000;">ជាតិ &nbsp;សាសនា &nbsp;ព្រះមហាក្សត្រ</div>
        <div style="margin-top:2px;">${buildTacteingOrnamentSvg()}</div>
      </div>

      <div style="text-align:left;margin-bottom:10px;line-height:1.7;">
        <div style="font-size:10.5pt;font-weight:700;color:#000000;">${esc(provName)}</div>
        <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10pt;color:#000000;">${esc(distName)}</div>
        <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10.5pt;color:#000000;margin-top:1px;">${esc(schoolName)}</div>
      </div>

      <div style="text-align:center;margin:10px 0 12px;">
        <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:11.5pt;line-height:1.7;color:#000000;">
          បញ្ជីរាយមុខទំនិញ-សកម្មភាព ដែលស្នើសុំទិញ សម្រាប់${esc(levelTitle)}
        </div>
      </div>

      <div style="font-size:10.5pt;line-height:1.85;margin-bottom:10px;color:#000000;">
        <div style="text-indent:28px;">
          ខ្ញុំបាទ/នាងខ្ញុំឈ្មោះ <b>${esc(requesterName)}</b> តួនាទីជា <span>${esc(requesterRole)}</span> ស្នើសុំទិញសម្ភារៈសម្រាប់
          សកម្មភាពទី <b>${toKhmerNum(actCode)}</b> សកម្មភាពរង <b>${toKhmerNum(subActCode)}</b> (${esc(actTitle)}) ដើម្បីប្រើប្រាស់ក្នុង${esc(qLabel)} ឆ្នាំ ${toKhmerNum(fiscalYearDisplay)} ។
        </div>
      </div>

      <table class="doc-tbl" style="width:100%;border-collapse:collapse;table-layout:fixed;border:1.5px solid #000000;margin-top:4px;">
        <colgroup>
          <col style="width:6%;" />
          <col style="width:34%;" />
          <col style="width:9%;" />
          <col style="width:9%;" />
          <col style="width:13%;" />
          <col style="width:15%;" />
          <col style="width:14%;" />
        </colgroup>
        <thead>
          <tr>
            <th style="${thStyle}">ល.រ</th>
            <th style="${thStyle}">ឈ្មោះទំនិញ និងលក្ខណៈបច្ចេកទេស</th>
            <th style="${thStyle}">ឯកតា</th>
            <th style="${thStyle}">ចំនួន</th>
            <th style="${thStyle}">តម្លៃរាយ</th>
            <th style="${thStyle}">តម្លៃសរុប</th>
            <th style="${thStyle}">ផ្សេងៗ</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
          <tr style="height:32px;background:#f8fafc;font-weight:700;">
            <td colspan="5" style="${cellBaseStyle}text-align:center;font-weight:700;font-size:10.5pt;">សរុបរួម</td>
            <td class="num" style="${cellBaseStyle}text-align:right;font-weight:700;font-size:10.5pt;color:#000000;white-space:nowrap;">${grandTotal > 0 ? `${formatRielsNumLatin(grandTotal)} ៛` : '០ ៛'}</td>
            <td style="${cellBaseStyle}">&nbsp;</td>
          </tr>
        </tbody>
      </table>

      <div style="margin-top:10px;font-size:10.5pt;line-height:1.75;color:#000000;">
        សរុបជាអក្សរ៖ <b>${esc(numberToKhmerWords(grandTotal))}</b> ។
      </div>

      <table class="sig-grid" style="width:100%;border-collapse:collapse;border:none;margin-top:20px;page-break-inside:avoid;">
        <tr>
          <td style="width:28%;text-align:center;border:none;vertical-align:bottom;line-height:1.8;font-size:10.5pt;color:#000000;">
            <div>បានឃើញ និងឯកភាព</div>
            <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10.5pt;margin-top:2px;">ប្រធាន គ.ម.ស.</div>
            <div style="height:46px;"></div>
            <div style="font-weight:700;">${esc(chairLabel)}</div>
          </td>
          <td style="width:28%;text-align:center;border:none;vertical-align:bottom;line-height:1.8;font-size:10.5pt;color:#000000;">
            <div>បានពិនិត្យត្រឹមត្រូវ</div>
            <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10.5pt;margin-top:2px;">គណនេយ្យករ</div>
            <div style="height:46px;"></div>
            <div style="font-weight:700;">${esc(config.accountantName)}</div>
          </td>
          <td style="width:44%;text-align:center;border:none;vertical-align:top;line-height:1.8;font-size:10.5pt;color:#000000;">
            <div style="font-size:9.5pt;white-space:nowrap;">${esc(lunarLine)}</div>
            <div style="font-size:9.5pt;white-space:nowrap;">${esc(solarLine)}</div>
            <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10.5pt;margin-top:2px;">អ្នកស្នើសុំ</div>
            <div style="height:40px;"></div>
            <div style="font-weight:700;">${esc(requesterName)}</div>
          </td>
        </tr>
      </table>
    </div>`;
}

export function buildProcurementPlanDocHtml(
  doc: FinanceProcurementPlanDoc,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): string {
  return buildProcurementPlanHtml(doc.items, orgInfo, config, doc.schoolLevel, doc.quarter, {
    requesterName: doc.requesterName,
    requesterRole: doc.requesterRole,
    activityCode: doc.activityCode,
    subActivityCode: doc.subActivityCode,
    activityTitle: doc.activityTitle,
    lunarDate: doc.lunarDate,
    solarDate: doc.solarDate,
    fiscalYear: doc.fiscalYear,
    skipFilter: true,
  });
}

export function printProcurementPlan(
  items: FinanceProcurementItem[],
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig,
  levelFilter: FinanceSchoolLevel,
  quarterFilter: FinanceQuarter | 'ALL'
): void {
  printHtmlViaHiddenIframe(
    wrapPrintPageHtml('បញ្ជីរាយមុខទំនិញ-សកម្មភាព ដែលស្នើសុំទិញ', buildProcurementPlanHtml(items, orgInfo, config, levelFilter, quarterFilter), false)
  );
}

export async function exportProcurementPlanPdf(
  items: FinanceProcurementItem[],
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig,
  levelFilter: FinanceSchoolLevel,
  quarterFilter: FinanceQuarter | 'ALL'
): Promise<void> {
  await exportFinanceHtmlToPdf(
    buildProcurementPlanHtml(items, orgInfo, config, levelFilter, quarterFilter),
    `បញ្ជីគ្រោងទិញសម្ភារៈ_${config.fiscalYear}.pdf`,
    false
  );
}

export function printProcurementPlanDoc(
  doc: FinanceProcurementPlanDoc,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): void {
  printHtmlViaHiddenIframe(
    wrapPrintPageHtml(doc.title, buildProcurementPlanDocHtml(doc, orgInfo, config), false)
  );
}

export async function exportProcurementPlanDocPdf(
  doc: FinanceProcurementPlanDoc,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): Promise<void> {
  await exportFinanceHtmlToPdf(
    buildProcurementPlanDocHtml(doc, orgInfo, config),
    `បញ្ជីគ្រោងទិញសម្ភារៈ_${doc.docNumber}.pdf`,
    false
  );
}

// 7. MATERIAL REQUEST (ពាក្យស្នើសុំសម្ភារៈប្រើប្រាស់ផ្លូវការ)
export function buildMaterialRequestHtml(
  mr: FinanceMaterialRequest,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): string {
  const schoolName = (orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ').trim();
  const distName = (
    config.districtOfficeName || `ការិយាល័យអប់រំ យុវជន និងកីឡា ${orgInfo.district || 'ស្រុកវ៉ារិន'}`
  ).trim();
  const roleLabel = normalizeKhmerRole(mr.requesterRole, 'គ្រូបង្រៀន');
  const rolePrefix = roleLabel.startsWith('ជា') ? roleLabel : `ជា${roleLabel}`;
  const deptClean = (mr.departmentOrClass || '').trim();
  const roleSchoolDisplay = roleLabel.includes(schoolName)
    ? rolePrefix
    : `${rolePrefix}នៅ ${schoolName}${deptClean && deptClean !== schoolName && !roleLabel.includes(deptClean) ? ` (${deptClean})` : ''}`;

  const recipientTitle = (mr.recipientTitle || '').trim() || `លោកនាយក ${schoolName}`;
  const respectRole = recipientTitle.replace(schoolName, '').trim() || 'លោកនាយក';
  const stockkeeperLabel =
    (mr.stockkeeperName || '').trim() ||
    (config.stockkeeperName && config.stockkeeperName !== 'ឆ្មាំឃ្លាំង' ? config.stockkeeperName : '') ||
    config.cashierName ||
    'ធន់ លាប';
  const approverRole = (mr.approverRole || '').trim() || 'ប្រធាន គ.ម.ស';
  const solarDisplay =
    (mr.solarDate || '').trim() ||
    `${(orgInfo.placeShort || 'ស្រែណូយ').trim()}, ${formatYmdToKhmerDay(mr.requestDate)}`;
  const lunarClean = (mr.lunarDate || '').trim();
  const showLunar = Boolean(lunarClean && !lunarClean.includes('....'));

  const rowsHtml = mr.items
    .map(
      (it, idx) => `<tr style="height:28px;">
        <td></td>
        <td style="text-align:center;vertical-align:middle;font-variant-numeric:tabular-nums;">${idx + 1}</td>
        <td colspan="5" style="text-align:left;vertical-align:middle;white-space:normal;">${esc(it.itemName)}</td>
        <td style="text-align:left;vertical-align:middle;white-space:nowrap;">ចំនួន</td>
        <td style="text-align:center;vertical-align:middle;font-variant-numeric:tabular-nums;white-space:nowrap;">${it.quantityRequested}</td>
        <td colspan="2" style="text-align:left;vertical-align:middle;white-space:nowrap;">${esc(it.unit)}</td>
      </tr>`
    )
    .join('');

  return `
    <div style="font-family:'Khmer OS Siemreap','Siemreap',serif;font-size:11pt;color:#000000;">
      <table class="sheet-grid" style="width:100%;border-collapse:collapse;table-layout:fixed;">
        <colgroup>
          <col style="width:4.6%;" />
          <col style="width:7.7%;" />
          <col style="width:9.9%;" />
          <col style="width:9.3%;" />
          <col style="width:9.3%;" />
          <col style="width:12.2%;" />
          <col style="width:9.9%;" />
          <col style="width:9.3%;" />
          <col style="width:9.3%;" />
          <col style="width:9.3%;" />
          <col style="width:9.2%;" />
        </colgroup>
        <tr style="height:26px;">
          <td colspan="11" class="moul" style="text-align:center;vertical-align:middle;font-size:11pt;">ព្រះរាជាណាចក្រកម្ពុជា</td>
        </tr>
        <tr style="height:26px;">
          <td colspan="11" class="moul" style="text-align:center;vertical-align:middle;font-size:11pt;">ជាតិ &nbsp;សាសនា &nbsp;ព្រះមហាក្សត្រ</td>
        </tr>
        <tr style="height:22px;">
          <td colspan="11" style="text-align:center;vertical-align:middle;">${buildTacteingOrnamentSvg()}</td>
        </tr>
        <tr style="height:26px;">
          <td colspan="11" class="moul" style="text-align:left;vertical-align:middle;font-size:11pt;">${esc(distName)}</td>
        </tr>
        <tr style="height:26px;">
          <td colspan="11" class="moul" style="text-align:left;vertical-align:middle;font-size:11pt;">${esc(schoolName)}</td>
        </tr>
        <tr style="height:32px;">
          <td colspan="11" style="text-align:left;vertical-align:middle;font-size:11pt;padding-left:18%;white-space:normal;">
            <span>ខ្ញុំបាទ / នាងខ្ញុំ ឈ្មោះ</span>
            <span class="moul" style="padding:0 12px;">${esc(mr.requesterName)}</span>
            <span>${esc(roleSchoolDisplay)}</span>
          </td>
        </tr>
        <tr style="height:26px;">
          <td colspan="11" class="moul" style="text-align:center;vertical-align:middle;font-size:11pt;">សូមគោរពជូន</td>
        </tr>
        <tr style="height:28px;">
          <td colspan="11" class="moul" style="text-align:center;vertical-align:middle;font-size:11pt;">${esc(recipientTitle)}</td>
        </tr>
        <tr style="height:30px;">
          <td></td>
          <td colspan="10" style="text-align:left;vertical-align:middle;font-size:11pt;white-space:normal;">
            <span style="text-decoration:underline;">កម្មវត្ថុ ៖ សំណើសុំសម្ភារដូចមានរាយមុខខាងក្រោម៖</span>
          </td>
        </tr>
        ${rowsHtml}
        <tr style="height:32px;">
          <td></td>
          <td colspan="10" style="text-align:left;vertical-align:middle;font-size:11pt;white-space:normal;">
            <span style="text-decoration:underline;">មូលហេតុ ៖ ${esc(mr.purpose)}</span>
          </td>
        </tr>
        <tr style="height:32px;">
          <td></td>
          <td colspan="10" style="text-align:left;vertical-align:middle;font-size:11pt;white-space:normal;text-indent:36px;line-height:1.75;">
            អាស្រ័យដូចបានជម្រាបជូនក្នុងកម្មវត្ថុខាងលើ សូម${esc(respectRole)} មេត្តាពិនិត្យលទ្ធភាពផ្ដល់សម្ភារតាមសំណើខាងលើ ឱ្យខ្ញុំបាទ / នាងខ្ញុំ បានប្រើប្រាស់ដោយក្ដីអនុគ្រោះ ។
          </td>
        </tr>
        <tr style="height:30px;">
          <td></td>
          <td></td>
          <td colspan="9" style="text-align:left;vertical-align:middle;font-size:11pt;white-space:normal;">
            សូម${esc(respectRole)} មេត្តាទទួលនូវការគោរពដ៏ខ្ពង់ខ្ពស់អំពីខ្ញុំ ។
          </td>
        </tr>
        <tr style="height:10px;">
          <td colspan="11"></td>
        </tr>
        ${
          showLunar
            ? `<tr style="height:26px;">
          <td colspan="6"></td>
          <td colspan="5" style="text-align:center;vertical-align:middle;font-size:11pt;white-space:nowrap;">${esc(lunarClean)}</td>
        </tr>`
            : ''
        }
        <tr style="height:28px;">
          <td colspan="6"></td>
          <td colspan="5" style="text-align:center;vertical-align:middle;font-size:11pt;white-space:nowrap;">${esc(solarDisplay)}</td>
        </tr>
        <tr style="height:26px;">
          <td colspan="4"></td>
          <td colspan="3" style="text-align:center;vertical-align:middle;font-size:11pt;">បានពិនិត្យត្រឹមត្រូវ</td>
          <td colspan="4" style="text-align:center;vertical-align:middle;font-size:11pt;font-weight:bold;">អ្នកស្នើសុំ</td>
        </tr>
        <tr style="height:26px;">
          <td colspan="4" style="text-align:center;vertical-align:middle;font-size:11pt;">បានឃើញ និងឯកភាព</td>
          <td colspan="3" style="text-align:center;vertical-align:middle;font-size:11pt;font-weight:bold;">ឆ្មាំឃ្លាំង</td>
          <td colspan="4"></td>
        </tr>
        <tr>
          <td colspan="4" class="moul" style="text-align:center;vertical-align:top;font-size:11pt;padding-top:2px;">${esc(approverRole)}</td>
          <td colspan="3"></td>
          <td colspan="4" style="text-align:center;vertical-align:bottom;font-size:11pt;padding-top:34px;">${esc(mr.requesterName)}</td>
        </tr>
        <tr>
          <td colspan="4"></td>
          <td colspan="3" style="text-align:center;vertical-align:bottom;font-size:11pt;padding-top:24px;">${esc(stockkeeperLabel)}</td>
          <td colspan="4"></td>
        </tr>
      </table>
    </div>`;
}

export function printMaterialRequest(
  mr: FinanceMaterialRequest,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): void {
  printHtmlViaHiddenIframe(wrapPrintPageHtml(`ពាក្យស្នើសុំសម្ភារៈ — ${mr.requesterName}`, buildMaterialRequestHtml(mr, orgInfo, config), false));
}

export async function exportMaterialRequestPdf(
  mr: FinanceMaterialRequest,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): Promise<void> {
  await exportFinanceHtmlToPdf(buildMaterialRequestHtml(mr, orgInfo, config), `ពាក្យស្នើសុំសម្ភារៈ_${mr.requesterName}.pdf`, false);
}

// 8. MATERIAL DISTRIBUTION SHEET (តារាងបែងចែកសម្ភារៈ)
export function buildMaterialDistributionHtml(
  md: FinanceMaterialDistribution,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): string {
  const rowsHtml = md.rows
    .map(
      (r, idx) => `<tr>
      <td style="text-align:center;">${toKhmerNum(idx + 1)}</td>
      <td style="font-weight:700;">${esc(r.recipientName)}</td>
      <td>${esc(r.departmentOrClass)}</td>
      <td>${esc(r.itemName)}</td>
      <td style="text-align:center;">${esc(r.unit)}</td>
      <td style="text-align:center;font-weight:700;">${toKhmerNum(r.quantity)}</td>
      <td style="text-align:center;">${toKhmerNum(r.receivedDate || md.distributionDate)}</td>
      <td style="width:110px;"></td>
    </tr>`
    )
    .join('');

  return `
    ${buildOfficialAdminHeaderHtml(orgInfo, config, md.docNumber)}
    <div style="text-align:center;margin:8px 0 10px;">
      <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:12.5px;">${esc(md.title || 'តារាងបែងចែកសម្ភារៈ')}</div>
      <div style="font-size:10.5px;font-weight:700;">${esc(getSchoolLevelLabel(md.schoolLevel))} · ${esc(getQuarterLabel(md.quarter))} ឆ្នាំថវិកា ${toKhmerNum(config.fiscalYear)}</div>
    </div>
    <table class="doc-tbl" style="width:100%;border-collapse:collapse;">
      <thead>
        <tr>
          <th style="width:32px;">ល.រ</th>
          <th>ឈ្មោះអ្នកទទួល / អង្គភាព</th>
          <th style="width:130px;">ថ្នាក់ / ក្រុមបច្ចេកទេស</th>
          <th>បរិយាយសម្ភារៈដែលបានបែងចែក</th>
          <th style="width:52px;">ឯកតា</th>
          <th style="width:54px;">ចំនួន</th>
          <th style="width:86px;">ថ្ងៃខែទទួល</th>
          <th style="width:110px;">ហត្ថលេខាអ្នកទទួល</th>
        </tr>
      </thead>
      <tbody>${rowsHtml || '<tr><td colspan="8" style="text-align:center;padding:12px;">មិនទាន់មានទិន្នន័យ</td></tr>'}</tbody>
    </table>
    <table class="sig-grid" style="width:100%;border:none;margin-top:16px;">
      <tr>
        <td style="width:45%;text-align:center;border:none;">
          <div>បានឃើញ និងឯកភាព</div>
          <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10px;margin-top:2px;">នាយក${esc(orgInfo.orgName)}</div>
          <div style="height:46px;"></div>
          <div style="font-weight:700;">${esc(md.approvedBy || config.principalName)}</div>
        </td>
        <td style="width:55%;text-align:center;border:none;">
          <div style="font-size:10px;">${esc(md.solarDate)}</div>
          <div style="font-weight:700;margin-top:2px;">អ្នកបែងចែក / គណនេយ្យករ</div>
          <div style="height:46px;"></div>
          <div style="font-weight:700;">${esc(md.preparedBy || config.accountantName)}</div>
        </td>
      </tr>
    </table>`;
}

export function printMaterialDistribution(
  md: FinanceMaterialDistribution,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): void {
  printHtmlViaHiddenIframe(wrapPrintPageHtml(`តារាងបែងចែកសម្ភារៈ — ${md.docNumber}`, buildMaterialDistributionHtml(md, orgInfo, config), true));
}

export async function exportMaterialDistributionPdf(
  md: FinanceMaterialDistribution,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): Promise<void> {
  await exportFinanceHtmlToPdf(buildMaterialDistributionHtml(md, orgInfo, config), `តារាងបែងចែកសម្ភារៈ_${md.docNumber}.pdf`, true);
}

// 9. CASH BOOK & BANK BOOK (សៀវភៅកត់ត្រាសាច់ប្រាក់ / សៀវភៅធនាគារ MEF/MoEYS)
export function buildLedgerBookHtml(
  entries: FinanceLedgerEntry[],
  bookType: 'CASH' | 'BANK',
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig,
  levelFilter: FinanceSchoolLevel,
  quarterFilter: FinanceQuarter | 'ALL'
): string {
  const filtered = entries
    .filter(
      (e) =>
        e.bookType === bookType &&
        (levelFilter === 'COMBINED' || e.schoolLevel === levelFilter) &&
        (quarterFilter === 'ALL' || e.quarter === quarterFilter)
    )
    .sort((a, b) => a.entryDate.localeCompare(b.entryDate));

  let running = 0;
  let totalIn = 0;
  let totalOut = 0;

  const rowsHtml = filtered
    .map((e, idx) => {
      totalIn += e.incomeRiels || 0;
      totalOut += e.expenseRiels || 0;
      running += (e.incomeRiels || 0) - (e.expenseRiels || 0);
      return `<tr style="height:24px;">
        <td style="text-align:center;font-variant-numeric:tabular-nums;">${toKhmerNum(idx + 1)}</td>
        <td style="text-align:center;white-space:nowrap;font-variant-numeric:tabular-nums;">${toKhmerNum(e.entryDate)}</td>
        <td style="text-align:center;font-weight:700;font-family:monospace;">${esc(e.voucherNo)}</td>
        <td style="text-align:center;">${esc(getSchoolLevelShort(e.schoolLevel))}</td>
        <td style="text-align:center;font-weight:700;font-variant-numeric:tabular-nums;">${toKhmerNum(e.accountCode)}</td>
        <td>${esc(e.description)}${e.counterparty ? `<div style="font-size:9px;color:#475569;">ភាគី៖ ${esc(e.counterparty)}</div>` : ''}</td>
        <td class="num" style="color:#15803d;">${e.incomeRiels > 0 ? formatRielsNumLatin(e.incomeRiels) : '-'}</td>
        <td class="num" style="color:#b91c1c;">${e.expenseRiels > 0 ? formatRielsNumLatin(e.expenseRiels) : '-'}</td>
        <td class="num" style="font-weight:700;">${formatRielsNumLatin(running)}</td>
      </tr>`;
    })
    .join('');

  const bookTitle = bookType === 'CASH' ? 'សៀវភៅកត់ត្រាសាច់ប្រាក់ (CASH BOOK)' : 'សៀវភៅកត់ត្រាធនាគារ (BANK BOOK)';

  return `
    ${buildOfficialAdminHeaderHtml(orgInfo, config)}
    <div style="text-align:center;margin:8px 0 10px;">
      <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:12.5px;">${bookTitle}</div>
      <div style="font-size:10.5px;font-weight:700;">ឆ្នាំថវិកា ${toKhmerNum(config.fiscalYear)} · ${esc(getSchoolLevelLabel(levelFilter))} · ${quarterFilter === 'ALL' ? 'គ្រប់ត្រីមាស' : esc(getQuarterLabel(quarterFilter))}</div>
      ${bookType === 'BANK' ? `<div style="font-size:10px;color:#475569;">${esc(config.bankName)} · គណនីវិទ្យាល័យ៖ ${esc(config.highSchoolAccountNo)} · អនុវិទ្យាល័យ៖ ${esc(config.lowerSecondaryAccountNo)}</div>` : ''}
    </div>
    <table class="doc-tbl" style="width:100%;border-collapse:collapse;">
      <thead>
        <tr>
          <th style="width:28px;">ល.រ</th>
          <th style="width:76px;">កាលបរិច្ឆេទ</th>
          <th style="width:76px;">លេខសក្ខីបត្រ</th>
          <th style="width:66px;">កម្រិត</th>
          <th style="width:52px;">អនុគណនី</th>
          <th>បរិយាយប្រតិបត្តិការ</th>
          <th style="width:94px;">ចំណូល (រៀល)</th>
          <th style="width:94px;">ចំណាយ (រៀល)</th>
          <th style="width:102px;">សមតុល្យ (រៀល)</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml || '<tr><td colspan="9" style="text-align:center;padding:12px;">មិនទាន់មានប្រតិបត្តិការ</td></tr>'}
        <tr style="background:#f8fafc;font-weight:700;">
          <td colspan="6" style="text-align:right;">សរុបប្រតិបត្តិការ និងសមតុល្យចុងគ្រា (រៀល)</td>
          <td class="num" style="color:#15803d;">${formatRielsNumLatin(totalIn)}</td>
          <td class="num" style="color:#b91c1c;">${formatRielsNumLatin(totalOut)}</td>
          <td class="num" style="color:#1e3a8a;">${formatRielsNumLatin(running)}</td>
        </tr>
      </tbody>
    </table>
    <div style="margin-top:8px;">សមតុល្យចុងគ្រាជាអក្សរ៖ <b>${esc(numberToKhmerWords(running))}</b>។</div>
    <table class="sig-grid" style="width:100%;border:none;margin-top:16px;">
      <tr>
        <td style="width:33%;text-align:center;border:none;">
          <div>បានពិនិត្យ និងឯកភាព</div>
          <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10px;margin-top:2px;">នាយក${esc(orgInfo.orgName)}</div>
          <div style="height:44px;"></div>
          <div style="font-weight:700;">${esc(config.principalName)}</div>
        </td>
        <td style="width:33%;text-align:center;border:none;">
          <div>អ្នកត្រួតពិនិត្យ</div>
          <div style="font-weight:700;margin-top:2px;">គណនេយ្យករសាលា</div>
          <div style="height:44px;"></div>
          <div style="font-weight:700;">${esc(config.accountantName)}</div>
        </td>
        <td style="width:34%;text-align:center;border:none;">
          <div style="font-size:10px;">${esc(getTodaySolarKhmer(orgInfo.placeShort))}</div>
          <div style="font-weight:700;margin-top:2px;">អ្នកកត់ត្រា / បេឡាករ</div>
          <div style="height:44px;"></div>
          <div style="font-weight:700;">${esc(config.cashierName)}</div>
        </td>
      </tr>
    </table>`;
}

export function printLedgerBook(
  entries: FinanceLedgerEntry[],
  bookType: 'CASH' | 'BANK',
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig,
  levelFilter: FinanceSchoolLevel,
  quarterFilter: FinanceQuarter | 'ALL'
): void {
  printHtmlViaHiddenIframe(
    wrapPrintPageHtml(
      bookType === 'CASH' ? 'សៀវភៅសាច់ប្រាក់' : 'សៀវភៅធនាគារ',
      buildLedgerBookHtml(entries, bookType, orgInfo, config, levelFilter, quarterFilter),
      true
    )
  );
}

export async function exportLedgerBookPdf(
  entries: FinanceLedgerEntry[],
  bookType: 'CASH' | 'BANK',
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig,
  levelFilter: FinanceSchoolLevel,
  quarterFilter: FinanceQuarter | 'ALL'
): Promise<void> {
  await exportFinanceHtmlToPdf(
    buildLedgerBookHtml(entries, bookType, orgInfo, config, levelFilter, quarterFilter),
    `${bookType === 'CASH' ? 'សៀវភៅសាច់ប្រាក់' : 'សៀវភៅធនាគារ'}_${config.fiscalYear}.pdf`,
    true
  );
}

// 10. PAYMENT VOUCHER / RECEIPT VOUCHER (ប័ណ្ណទូទាត់ប្រាក់ / បង្កាន់ដៃទទួលប្រាក់ MEF/MoEYS)
export function buildPaymentVoucherHtml(
  entry: FinanceLedgerEntry,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): string {
  const isIncome = entry.incomeRiels > 0 && entry.expenseRiels === 0;
  const amount = isIncome ? entry.incomeRiels : entry.expenseRiels;
  const acct = getAccountDef(entry.accountCode);
  return `
    ${buildOfficialAdminHeaderHtml(orgInfo, config, entry.voucherNo)}
    <div style="text-align:center;margin:10px 0 10px;">
      <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:14px;">${isIncome ? 'បង្កាន់ដៃទទួលប្រាក់ (RECEIPT VOUCHER)' : 'ប័ណ្ណចំណាយ / លិខិតទូទាត់ប្រាក់ (PAYMENT VOUCHER)'}</div>
      <div style="font-size:10.5px;font-weight:700;">${esc(getSchoolLevelLabel(entry.schoolLevel))} · ${esc(getQuarterLabel(entry.quarter))} · ${entry.bookType === 'CASH' ? 'តាមបេឡាសាច់ប្រាក់' : 'តាមគណនីធនាគារ'}</div>
    </div>
    <table class="doc-tbl" style="width:100%;border-collapse:collapse;">
      <tbody>
        <tr>
          <td style="width:32%;font-weight:700;background:#f8fafc;">កាលបរិច្ឆេទ / លេខសក្ខីបត្រ</td>
          <td>ថ្ងៃទី ${toKhmerNum(entry.entryDate)} · លេខ៖ <b>${esc(entry.voucherNo)}</b></td>
        </tr>
        <tr>
          <td style="font-weight:700;background:#f8fafc;">${isIncome ? 'អ្នកបង់ប្រាក់ / ប្រភពចំណូល' : 'អ្នកទទួលប្រាក់ / អ្នកផ្គត់ផ្គង់'}</td>
          <td><b>${esc(entry.counterparty || '-')}</b></td>
        </tr>
        <tr>
          <td style="font-weight:700;background:#f8fafc;">ជំពូក និងអនុគណនី (MEF/MoEYS)</td>
          <td><b>${toKhmerNum(entry.accountCode)}</b> — ${esc(acct.accountName)}</td>
        </tr>
        <tr>
          <td style="font-weight:700;background:#f8fafc;">បរិយាយប្រតិបត្តិការ</td>
          <td>${esc(entry.description)}</td>
        </tr>
        <tr>
          <td style="font-weight:700;background:#f8fafc;">ឯកសារភ្ជាប់ / លេខវិក្កយបត្រ</td>
          <td>${esc(entry.invoiceRef || 'មានវិក្កយបត្រ និងបង្កាន់ដៃភ្ជាប់មកជាមួយ')}</td>
        </tr>
        <tr>
          <td style="font-weight:700;background:#f8fafc;">ចំនួនទឹកប្រាក់សរុប</td>
          <td><b style="font-size:13.5px;color:#1e3a8a;">${formatRielsKh(amount)}</b><div style="font-size:10.5px;">(ជាអក្សរ៖ <b>${esc(numberToKhmerWords(amount))}</b>)</div></td>
        </tr>
      </tbody>
    </table>
    <table class="sig-grid" style="width:100%;border:none;margin-top:22px;">
      <tr>
        <td style="width:25%;text-align:center;border:none;">
          <div style="font-weight:700;">អ្នកអនុម័ត (នាយក)</div>
          <div style="height:48px;"></div>
          <div style="font-weight:700;">${esc(config.principalName)}</div>
        </td>
        <td style="width:25%;text-align:center;border:none;">
          <div style="font-weight:700;">គណនេយ្យករ</div>
          <div style="height:48px;"></div>
          <div style="font-weight:700;">${esc(config.accountantName)}</div>
        </td>
        <td style="width:25%;text-align:center;border:none;">
          <div style="font-weight:700;">បេឡាករ</div>
          <div style="height:48px;"></div>
          <div style="font-weight:700;">${esc(config.cashierName)}</div>
        </td>
        <td style="width:25%;text-align:center;border:none;">
          <div style="font-weight:700;">${isIncome ? 'អ្នកប្រគល់ប្រាក់' : 'អ្នកទទួលប្រាក់'}</div>
          <div style="height:48px;"></div>
          <div style="font-weight:700;">${esc(entry.counterparty || '........................')}</div>
        </td>
      </tr>
    </table>`;
}

export function printPaymentVoucher(
  entry: FinanceLedgerEntry,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): void {
  printHtmlViaHiddenIframe(wrapPrintPageHtml(`ប័ណ្ណទូទាត់ — ${entry.voucherNo}`, buildPaymentVoucherHtml(entry, orgInfo, config), false));
}

export async function exportPaymentVoucherPdf(
  entry: FinanceLedgerEntry,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): Promise<void> {
  await exportFinanceHtmlToPdf(buildPaymentVoucherHtml(entry, orgInfo, config), `ប័ណ្ណទូទាត់_${entry.voucherNo}.pdf`, false);
}

// 11. OFFICIAL MEF / MoEYS QUARTERLY / ANNUAL EXECUTION REPORT
export function buildMefExecutionReportHtml(
  data: SchoolFinanceData,
  orgInfo: OrgInfo,
  levelFilter: FinanceSchoolLevel,
  quarterFilter: FinanceQuarter | 'ALL'
): string {
  const { config, budgetLines, ledgerEntries } = data;
  const rows = MEF_ACCOUNT_CODES.map((acct) => {
    const planLines = budgetLines.filter(
      (b) => b.accountCode === acct.accountCode && (levelFilter === 'COMBINED' || b.schoolLevel === levelFilter)
    );
    const planned = planLines.reduce((sum, b) => {
      if (quarterFilter === 'Q1') return sum + b.q1Amount;
      if (quarterFilter === 'Q2') return sum + b.q2Amount;
      if (quarterFilter === 'Q3') return sum + b.q3Amount;
      if (quarterFilter === 'Q4') return sum + b.q4Amount;
      return sum + b.q1Amount + b.q2Amount + b.q3Amount + b.q4Amount;
    }, 0);

    // Exclude internal bank->cash transfer vouchers (description contains ដកប្រាក់ពីធនាគារ) from expenditure totals
    const actual = ledgerEntries
      .filter(
        (e) =>
          e.accountCode === acct.accountCode &&
          e.expenseRiels > 0 &&
          !e.description.includes('ដកប្រាក់ពីធនាគារ') &&
          (levelFilter === 'COMBINED' || e.schoolLevel === levelFilter) &&
          (quarterFilter === 'ALL' || e.quarter === quarterFilter)
      )
      .reduce((sum, e) => sum + e.expenseRiels, 0);

    return { acct, planned, actual, remaining: planned - actual };
  }).filter((r) => r.planned > 0 || r.actual > 0);

  const totalPlanned = rows.reduce((s, r) => s + r.planned, 0);
  const totalActual = rows.reduce((s, r) => s + r.actual, 0);
  const totalRem = totalPlanned - totalActual;
  const pct = totalPlanned > 0 ? ((totalActual / totalPlanned) * 100).toFixed(1) : '0.0';

  const rowsHtml = rows
    .map((r, idx) => {
      const rPct = r.planned > 0 ? ((r.actual / r.planned) * 100).toFixed(1) : '0.0';
      return `<tr>
        <td style="text-align:center;">${toKhmerNum(idx + 1)}</td>
        <td style="text-align:center;font-weight:700;">${toKhmerNum(r.acct.chapterCode)}</td>
        <td style="text-align:center;font-weight:700;">${toKhmerNum(r.acct.accountCode)}</td>
        <td>${esc(r.acct.accountName)}</td>
        <td style="text-align:right;">${formatRielsNumKh(r.planned)}</td>
        <td style="text-align:right;font-weight:700;">${formatRielsNumKh(r.actual)}</td>
        <td style="text-align:right;">${formatRielsNumKh(r.remaining)}</td>
        <td style="text-align:center;">${toKhmerNum(rPct)}%</td>
      </tr>`;
    })
    .join('');

  return `
    ${buildOfficialAdminHeaderHtml(orgInfo, config)}
    <div style="text-align:center;margin:8px 0 10px;">
      <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:12.5px;">របាយការណ៍អនុវត្តចំណាយថវិកាដំណើរការសាលារៀន (SOF)</div>
      <div style="font-size:10.5px;font-weight:700;">ទម្រង់រដ្ឋបាលក្រសួងសេដ្ឋកិច្ច និងហិរញ្ញវត្ថុ និងក្រសួងអប់រំ យុវជន និងកីឡា</div>
      <div style="font-size:10.5px;">ឆ្នាំថវិកា ${toKhmerNum(config.fiscalYear)} · ${esc(getSchoolLevelLabel(levelFilter))} · ${quarterFilter === 'ALL' ? 'បូកសរុបប្រចាំឆ្នាំ' : esc(getQuarterLabel(quarterFilter))}</div>
    </div>
    <table class="doc-tbl" style="width:100%;border-collapse:collapse;">
      <thead>
        <tr>
          <th style="width:30px;">ល.រ</th>
          <th style="width:48px;">ជំពូក</th>
          <th style="width:60px;">អនុគណនី</th>
          <th>ឈ្មោះមុខសញ្ញាចំណាយតាមប្លង់គណនេយ្យសាធារណៈ</th>
          <th style="width:105px;">ឥណទានគ្រោង (រៀល)</th>
          <th style="width:105px;">ចំណាយជាក់ស្ដែង (រៀល)</th>
          <th style="width:105px;">ឥណទាននៅសល់ (រៀល)</th>
          <th style="width:62px;">អត្រា (%)</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml || '<tr><td colspan="8" style="text-align:center;padding:12px;">មិនទាន់មានទិន្នន័យ</td></tr>'}
        <tr style="background:#f8fafc;font-weight:700;">
          <td colspan="4" style="text-align:right;">សរុបរួមការអនុវត្តថវិកា (រៀល)</td>
          <td style="text-align:right;">${formatRielsNumKh(totalPlanned)}</td>
          <td style="text-align:right;color:#1e3a8a;">${formatRielsNumKh(totalActual)}</td>
          <td style="text-align:right;">${formatRielsNumKh(totalRem)}</td>
          <td style="text-align:center;">${toKhmerNum(pct)}%</td>
        </tr>
      </tbody>
    </table>
    <div style="margin-top:8px;">ចំណាយជាក់ស្ដែងសរុបជាអក្សរ៖ <b>${esc(numberToKhmerWords(totalActual))}</b>។</div>
    <table class="sig-grid" style="width:100%;border:none;margin-top:16px;">
      <tr>
        <td style="width:33%;text-align:center;border:none;">
          <div>បានឃើញ និងឯកភាព</div>
          <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10px;margin-top:2px;">គណៈកម្មការគ្រប់គ្រងសាលារៀន</div>
          <div style="height:46px;"></div>
          <div style="font-weight:700;">${esc(config.committeeChairName)}</div>
        </td>
        <td style="width:33%;text-align:center;border:none;">
          <div>បានពិនិត្យ និងបញ្ជាក់</div>
          <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10px;margin-top:2px;">នាយក${esc(orgInfo.orgName)}</div>
          <div style="height:46px;"></div>
          <div style="font-weight:700;">${esc(config.principalName)}</div>
        </td>
        <td style="width:34%;text-align:center;border:none;">
          <div style="font-size:10px;">${esc(getTodaySolarKhmer(orgInfo.placeShort))}</div>
          <div style="font-weight:700;margin-top:2px;">អ្នកធ្វើរបាយការណ៍ / គណនេយ្យករ</div>
          <div style="height:46px;"></div>
          <div style="font-weight:700;">${esc(config.accountantName)}</div>
        </td>
      </tr>
    </table>`;
}

export function printMefExecutionReport(
  data: SchoolFinanceData,
  orgInfo: OrgInfo,
  levelFilter: FinanceSchoolLevel,
  quarterFilter: FinanceQuarter | 'ALL'
): void {
  printHtmlViaHiddenIframe(
    wrapPrintPageHtml('របាយការណ៍អនុវត្តថវិកា MEF/MoEYS', buildMefExecutionReportHtml(data, orgInfo, levelFilter, quarterFilter), true)
  );
}

export async function exportMefExecutionReportPdf(
  data: SchoolFinanceData,
  orgInfo: OrgInfo,
  levelFilter: FinanceSchoolLevel,
  quarterFilter: FinanceQuarter | 'ALL'
): Promise<void> {
  await exportFinanceHtmlToPdf(
    buildMefExecutionReportHtml(data, orgInfo, levelFilter, quarterFilter),
    `របាយការណ៍អនុវត្តថវិកា_MEF_MoEYS_${data.fiscalYear}.pdf`,
    true
  );
}

// 12. 3-SUPPLIER QUOTATION COMPARISON (តារាងប្រៀបធៀបសម្រង់តម្លៃ ៣ ហាង — MEF)
export function buildQuotationComparisonHtml(
  qt: FinanceQuotationComparison,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): string {
  const sum1 = qt.items.reduce((s, i) => s + i.quantity * i.vendor1Price, 0);
  const sum2 = qt.items.reduce((s, i) => s + i.quantity * i.vendor2Price, 0);
  const sum3 = qt.items.reduce((s, i) => s + i.quantity * i.vendor3Price, 0);
  const chosenName = qt.selectedVendorIndex === 1 ? qt.vendor1Name : qt.selectedVendorIndex === 2 ? qt.vendor2Name : qt.vendor3Name;
  const chosenSum = qt.selectedVendorIndex === 1 ? sum1 : qt.selectedVendorIndex === 2 ? sum2 : sum3;

  const rowsHtml = qt.items
    .map(
      (i, idx) => `<tr>
      <td style="text-align:center;">${toKhmerNum(idx + 1)}</td>
      <td>${esc(i.itemName)}</td>
      <td style="text-align:center;">${esc(i.unit)}</td>
      <td style="text-align:center;">${toKhmerNum(i.quantity)}</td>
      <td style="text-align:right;">${formatRielsNumKh(i.vendor1Price)}</td>
      <td style="text-align:right;font-weight:700;">${formatRielsNumKh(i.quantity * i.vendor1Price)}</td>
      <td style="text-align:right;">${formatRielsNumKh(i.vendor2Price)}</td>
      <td style="text-align:right;font-weight:700;">${formatRielsNumKh(i.quantity * i.vendor2Price)}</td>
      <td style="text-align:right;">${formatRielsNumKh(i.vendor3Price)}</td>
      <td style="text-align:right;font-weight:700;">${formatRielsNumKh(i.quantity * i.vendor3Price)}</td>
    </tr>`
    )
    .join('');

  return `
    ${buildOfficialAdminHeaderHtml(orgInfo, config, qt.docNumber)}
    <div style="text-align:center;margin:8px 0 8px;">
      <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:12.5px;">តារាងប្រៀបធៀបសម្រង់តម្លៃ (លទ្ធកម្មសាធារណៈ MEF)</div>
      <div style="font-size:10.5px;font-weight:700;">${esc(qt.title)} — ${esc(getSchoolLevelLabel(qt.schoolLevel))} · ${esc(getQuarterLabel(qt.quarter))}</div>
    </div>
    <table class="doc-tbl" style="width:100%;border-collapse:collapse;">
      <thead>
        <tr>
          <th rowspan="2" style="width:28px;">ល.រ</th>
          <th rowspan="2">បរិយាយសម្ភារៈ/សេវា</th>
          <th rowspan="2" style="width:44px;">ឯកតា</th>
          <th rowspan="2" style="width:42px;">ចំនួន</th>
          <th colspan="2">${esc(qt.vendor1Name)}</th>
          <th colspan="2">${esc(qt.vendor2Name)}</th>
          <th colspan="2">${esc(qt.vendor3Name)}</th>
        </tr>
        <tr>
          <th>ឯកតា</th>
          <th>សរុប</th>
          <th>ឯកតា</th>
          <th>សរុប</th>
          <th>ឯកតា</th>
          <th>សរុប</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        <tr style="background:#f8fafc;font-weight:700;">
          <td colspan="4" style="text-align:right;">សរុបតម្លៃតាមអ្នកផ្គត់ផ្គង់នីមួយៗ (រៀល)</td>
          <td colspan="2" style="text-align:right;${qt.selectedVendorIndex === 1 ? 'background:#dbeafe;color:#1e3a8a;' : ''}">${formatRielsNumKh(sum1)}</td>
          <td colspan="2" style="text-align:right;${qt.selectedVendorIndex === 2 ? 'background:#dbeafe;color:#1e3a8a;' : ''}">${formatRielsNumKh(sum2)}</td>
          <td colspan="2" style="text-align:right;${qt.selectedVendorIndex === 3 ? 'background:#dbeafe;color:#1e3a8a;' : ''}">${formatRielsNumKh(sum3)}</td>
        </tr>
      </tbody>
    </table>
    <div style="margin-top:8px;">
      <div><b>សេចក្ដីសម្រេចជ្រើសរើស៖</b> គណៈកម្មការលទ្ធកម្មសម្រេចជ្រើសរើស <b>${esc(chosenName)}</b> ក្នុងតម្លៃសរុប <b>${formatRielsKh(chosenSum)}</b> (${esc(numberToKhmerWords(chosenSum))})។</div>
      <div><b>មូលហេតុ៖</b> ${esc(qt.selectionReason)}</div>
    </div>
    <table class="sig-grid" style="width:100%;border:none;margin-top:14px;">
      <tr>
        <td style="width:33%;text-align:center;border:none;">
          <div>ប្រធានគណៈកម្មការលទ្ធកម្ម</div>
          <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10px;margin-top:2px;">នាយក${esc(orgInfo.orgName)}</div>
          <div style="height:44px;"></div>
          <div style="font-weight:700;">${esc(config.principalName)}</div>
        </td>
        <td style="width:33%;text-align:center;border:none;">
          <div>សមាជិកគណៈកម្មការ</div>
          <div style="font-weight:700;margin-top:2px;">គណៈកម្មការគ្រប់គ្រងសាលា</div>
          <div style="height:44px;"></div>
          <div style="font-weight:700;">${esc(config.committeeChairName)}</div>
        </td>
        <td style="width:34%;text-align:center;border:none;">
          <div style="font-size:10px;">${esc(qt.solarDate)}</div>
          <div style="font-weight:700;margin-top:2px;">លេខាធិការ / គណនេយ្យករ</div>
          <div style="height:44px;"></div>
          <div style="font-weight:700;">${esc(config.accountantName)}</div>
        </td>
      </tr>
    </table>`;
}

export function printQuotationComparison(
  qt: FinanceQuotationComparison,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): void {
  printHtmlViaHiddenIframe(wrapPrintPageHtml(`តារាងប្រៀបធៀបសម្រង់តម្លៃ — ${qt.docNumber}`, buildQuotationComparisonHtml(qt, orgInfo, config), true));
}

export async function exportQuotationComparisonPdf(
  qt: FinanceQuotationComparison,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): Promise<void> {
  await exportFinanceHtmlToPdf(buildQuotationComparisonHtml(qt, orgInfo, config), `តារាងប្រៀបធៀបសម្រង់តម្លៃ_${qt.docNumber}.pdf`, true);
}

// 13. FINANCE COMMITTEE MEETING MINUTES (កំណត់ហេតុប្រជុំគណៈកម្មការហិរញ្ញវត្ថុសាលា)
export function buildFinanceCommitteeMinuteHtml(
  cm: FinanceCommitteeMinute,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): string {
  const resHtml = cm.resolutions
    .map((r, idx) => `<div style="margin:3px 0 3px 16px;">${toKhmerNum(idx + 1)}. ${esc(r)}</div>`)
    .join('');

  return `
    ${buildOfficialAdminHeaderHtml(orgInfo, config, cm.docNumber)}
    <div style="text-align:center;margin:10px 0 10px;">
      <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:13.5px;">កំណត់ហេតុប្រជុំគណៈកម្មការគ្រប់គ្រងហិរញ្ញវត្ថុសាលារៀន</div>
      <div style="font-size:11px;font-weight:700;margin-top:3px;">${esc(cm.agendaTitle)}</div>
    </div>
    <p style="text-indent:32px;text-align:justify;margin:8px 0;">
      នៅថ្ងៃទី ${toKhmerNum(cm.meetingDate)} វេលាម៉ោង ${esc(cm.meetingTime)} នៅ ${esc(cm.location)} គណៈកម្មការគ្រប់គ្រងហិរញ្ញវត្ថុនៃ <b>${esc(orgInfo.orgName)}</b> បានបើកកិច្ចប្រជុំក្រោមអធិបតីភាព លោក/លោកស្រី <b>${esc(cm.chairperson)}</b> ដោយមានសមាសភាពចូលរួមដូចខាងក្រោម៖
    </p>
    <div style="margin:6px 0;"><b>១. សមាសភាពចូលរួម៖</b> ${esc(cm.attendeesText)}</div>
    <div style="margin:6px 0;"><b>២. ខ្លឹមសារពិភាក្សា៖</b><div style="text-indent:24px;text-align:justify;margin-top:3px;">${esc(cm.discussionSummary)}</div></div>
    <div style="margin:8px 0;"><b>៣. សេចក្ដីសម្រេចរបស់អង្គប្រជុំ៖</b>${resHtml}</div>
    <p style="text-indent:32px;margin:10px 0;">កិច្ចប្រជុំបានបញ្ចប់ដោយភាពរីករាយ និងឯកភាពគ្នាទាំងស្រុង ព្រមទាំងចុះហត្ថលេខាទុកជាភស្តុតាងផ្លូវការ។</p>
    <table class="sig-grid" style="width:100%;border:none;margin-top:18px;">
      <tr>
        <td style="width:45%;text-align:center;border:none;">
          <div>បានឃើញ និងឯកភាព</div>
          <div class="moul" style="font-family:'Khmer OS Muol Light','Khmer OS Moul Light','Moul',serif;font-size:10.5px;margin-top:4px;">ប្រធានអង្គប្រជុំ / នាយកសាលា</div>
          <div style="height:52px;"></div>
          <div style="font-weight:700;">${esc(cm.chairperson)}</div>
        </td>
        <td style="width:55%;text-align:center;border:none;">
          <div style="font-size:10px;">${esc(cm.lunarDate)}</div>
          <div style="font-size:10px;">${esc(cm.solarDate)}</div>
          <div style="font-weight:700;margin-top:4px;">អ្នកធ្វើកំណត់ហេតុ / គណនេយ្យករ</div>
          <div style="height:52px;"></div>
          <div style="font-weight:700;">${esc(cm.secretary)}</div>
        </td>
      </tr>
    </table>`;
}

export function printFinanceCommitteeMinute(
  cm: FinanceCommitteeMinute,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): void {
  printHtmlViaHiddenIframe(wrapPrintPageHtml(`កំណត់ហេតុប្រជុំគណៈកម្មការហិរញ្ញវត្ថុ — ${cm.docNumber}`, buildFinanceCommitteeMinuteHtml(cm, orgInfo, config), false));
}

export async function exportFinanceCommitteeMinutePdf(
  cm: FinanceCommitteeMinute,
  orgInfo: OrgInfo,
  config: FinanceSchoolConfig
): Promise<void> {
  await exportFinanceHtmlToPdf(buildFinanceCommitteeMinuteHtml(cm, orgInfo, config), `កំណត់ហេតុគណៈកម្មការហិរញ្ញវត្ថុ_${cm.docNumber}.pdf`, false);
}

// ============================================================================
// INTERCONNECTED MATERIAL QUANTITY TRACKING & DEDUCTION HELPERS
// ============================================================================

export function normMaterialText(val?: string): string {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function normMaterialItemKey(name?: string, unit?: string): string {
  return `${normMaterialText(name)}__${normMaterialText(unit || 'ឯកតា')}`;
}

export interface RemainingTeacherRequestItemEntry {
  requestId: string;
  docNumber: string;
  requesterName: string;
  requesterRole: string;
  schoolLevel: 'HIGH_SCHOOL' | 'LOWER_SECONDARY';
  quarter: FinanceQuarter;
  accountCode: string;
  activityCode?: string;
  subActivityCode?: string;
  activityTitle?: string;
  purpose: string;
  itemIndex: number;
  itemName: string;
  unit: string;
  unitPriceRiels: number;
  originalQty: number;
  pulledQty: number;
  remainingQty: number;
}

export interface RemainingTeacherRequestGroup {
  request: FinanceTeacherRequest;
  remainingItems: RemainingTeacherRequestItemEntry[];
  remainingItemCount: number;
  remainingTotalQty: number;
  originalItemCount: number;
  originalTotalQty: number;
}

export function computeRemainingTeacherRequestItems(
  teacherRequests: FinanceTeacherRequest[],
  procurementItems: FinanceProcurementItem[]
): {
  entries: RemainingTeacherRequestItemEntry[];
  availableEntries: RemainingTeacherRequestItemEntry[];
  groups: RemainingTeacherRequestGroup[];
  availableGroups: RemainingTeacherRequestGroup[];
  totalRemainingItemCount: number;
  totalRemainingUnits: number;
} {
  const entries: RemainingTeacherRequestItemEntry[] = [];

  for (const tr of teacherRequests) {
    if (tr.status === 'REJECTED') continue;
    (tr.items || []).forEach((it, idx) => {
      const name = (it.description || tr.purpose || '').trim();
      if (!name) return;
      const qty = Math.max(0, Number(it.quantity) || 0);
      if (qty <= 0) return;
      entries.push({
        requestId: tr.id,
        docNumber: tr.docNumber,
        requesterName: tr.requesterName,
        requesterRole: tr.requesterRole,
        schoolLevel: tr.schoolLevel,
        quarter: tr.quarter,
        accountCode: tr.accountCode || '60028',
        activityCode: tr.activityCode,
        subActivityCode: tr.subActivityCode,
        activityTitle: tr.activityTitle,
        purpose: tr.purpose || '',
        itemIndex: idx,
        itemName: name,
        unit: (it.unit || 'ឯកតា').trim(),
        unitPriceRiels: Math.max(0, Number(it.unitPriceRiels) || 0),
        originalQty: qty,
        pulledQty: 0,
        remainingQty: qty,
      });
    });
  }

  // Pass 1: Direct source ID matches
  const unmatchedProcurement: FinanceProcurementItem[] = [];
  for (const pr of procurementItems) {
    const qty = Math.max(0, Number(pr.quantity) || 0);
    if (qty <= 0) continue;
    if (pr.sourceTeacherRequestId !== undefined) {
      const target = entries.find(
        (e) =>
          e.requestId === pr.sourceTeacherRequestId &&
          (pr.sourceTeacherRequestItemIndex === undefined || e.itemIndex === pr.sourceTeacherRequestItemIndex)
      );
      if (target) {
        const deduct = Math.min(target.remainingQty, qty);
        target.pulledQty += deduct;
        target.remainingQty = Math.max(0, target.originalQty - target.pulledQty);
        continue;
      }
    }
    unmatchedProcurement.push(pr);
  }

  // Pass 2: Fallback normalized (itemName + unit) matching for legacy/manual items
  for (const pr of unmatchedProcurement) {
    let toDeduct = Math.max(0, Number(pr.quantity) || 0);
    const key = normMaterialItemKey(pr.itemName, pr.unit);
    const candidates = entries
      .filter((e) => e.remainingQty > 0 && normMaterialItemKey(e.itemName, e.unit) === key)
      .sort((a, b) => {
        const aReqMatch = pr.requesterName && normMaterialText(a.requesterName) === normMaterialText(pr.requesterName) ? 0 : 1;
        const bReqMatch = pr.requesterName && normMaterialText(b.requesterName) === normMaterialText(pr.requesterName) ? 0 : 1;
        if (aReqMatch !== bReqMatch) return aReqMatch - bReqMatch;
        const aCtx = a.schoolLevel === pr.schoolLevel && a.quarter === pr.quarter ? 0 : 1;
        const bCtx = b.schoolLevel === pr.schoolLevel && b.quarter === pr.quarter ? 0 : 1;
        return aCtx - bCtx;
      });
    for (const c of candidates) {
      if (toDeduct <= 0) break;
      const take = Math.min(c.remainingQty, toDeduct);
      c.pulledQty += take;
      c.remainingQty = Math.max(0, c.originalQty - c.pulledQty);
      toDeduct -= take;
    }
  }

  const groups: RemainingTeacherRequestGroup[] = teacherRequests
    .filter((tr) => tr.status !== 'REJECTED')
    .map((tr) => {
      const reqEntries = entries.filter((e) => e.requestId === tr.id);
      const remainingItems = reqEntries.filter((e) => e.remainingQty > 0);
      return {
        request: tr,
        remainingItems,
        remainingItemCount: remainingItems.length,
        remainingTotalQty: remainingItems.reduce((s, x) => s + x.remainingQty, 0),
        originalItemCount: reqEntries.length,
        originalTotalQty: reqEntries.reduce((s, x) => s + x.originalQty, 0),
      };
    });

  const availableEntries = entries.filter((e) => e.remainingQty > 0);
  const availableGroups = groups.filter((g) => g.remainingItemCount > 0 && g.remainingTotalQty > 0);

  return {
    entries,
    availableEntries,
    groups,
    availableGroups,
    totalRemainingItemCount: availableEntries.length,
    totalRemainingUnits: availableEntries.reduce((s, e) => s + e.remainingQty, 0),
  };
}

export interface ProcurementPoolItemStatus {
  procurement: FinanceProcurementItem;
  originalQty: number;
  requestedSavedQty: number;
  stagedQty: number;
  remainingAfterSaved: number;
  remainingAfterStaged: number;
}

export function computeRemainingProcurementForMaterialRequest(
  procurementItems: FinanceProcurementItem[],
  materialRequests: FinanceMaterialRequest[],
  excludeMaterialRequestId?: string,
  stagedItems: Array<{ itemName: string; unit: string; quantityRequested: number; sourceProcurementItemId?: string }> = []
): {
  items: ProcurementPoolItemStatus[];
  availableItems: ProcurementPoolItemStatus[];
  availableCount: number;
  availableUnits: number;
  savedRemainingCount: number;
  savedRemainingUnits: number;
} {
  const pool: ProcurementPoolItemStatus[] = procurementItems.map((pr) => {
    const qty = Math.max(0, Number(pr.quantity) || 0);
    return {
      procurement: pr,
      originalQty: qty,
      requestedSavedQty: 0,
      stagedQty: 0,
      remainingAfterSaved: qty,
      remainingAfterStaged: qty,
    };
  });

  // Deduct saved material requests
  const unmatchedSaved: Array<{
    itemName: string;
    unit: string;
    qty: number;
    schoolLevel: 'HIGH_SCHOOL' | 'LOWER_SECONDARY';
    quarter: FinanceQuarter;
  }> = [];

  for (const mr of materialRequests) {
    if (mr.status === 'REJECTED' || (excludeMaterialRequestId && mr.id === excludeMaterialRequestId)) continue;
    for (const it of mr.items || []) {
      const qty = Math.max(0, Number(it.quantityApproved || it.quantityRequested) || 0);
      if (qty <= 0) continue;
      if (it.sourceProcurementItemId) {
        const direct = pool.find((p) => p.procurement.id === it.sourceProcurementItemId);
        if (direct) {
          const take = Math.min(direct.remainingAfterSaved, qty);
          direct.requestedSavedQty += take;
          direct.remainingAfterSaved = Math.max(0, direct.originalQty - direct.requestedSavedQty);
          continue;
        }
      }
      unmatchedSaved.push({
        itemName: it.itemName,
        unit: it.unit,
        qty,
        schoolLevel: mr.schoolLevel,
        quarter: mr.quarter,
      });
    }
  }

  for (const reqItem of unmatchedSaved) {
    let toDeduct = reqItem.qty;
    const key = normMaterialItemKey(reqItem.itemName, reqItem.unit);
    const candidates = pool
      .filter((p) => p.remainingAfterSaved > 0 && normMaterialItemKey(p.procurement.itemName, p.procurement.unit) === key)
      .sort((a, b) => {
        const aScore =
          (a.procurement.schoolLevel === reqItem.schoolLevel ? 0 : 2) +
          (a.procurement.quarter === reqItem.quarter ? 0 : 1);
        const bScore =
          (b.procurement.schoolLevel === reqItem.schoolLevel ? 0 : 2) +
          (b.procurement.quarter === reqItem.quarter ? 0 : 1);
        return aScore - bScore;
      });
    for (const c of candidates) {
      if (toDeduct <= 0) break;
      const take = Math.min(c.remainingAfterSaved, toDeduct);
      c.requestedSavedQty += take;
      c.remainingAfterSaved = Math.max(0, c.originalQty - c.requestedSavedQty);
      toDeduct -= take;
    }
  }

  for (const p of pool) {
    p.remainingAfterStaged = p.remainingAfterSaved;
  }

  // Deduct staged items in active form
  const unmatchedStaged: Array<{ itemName: string; unit: string; qty: number }> = [];
  for (const st of stagedItems) {
    const qty = Math.max(0, Number(st.quantityRequested) || 0);
    if (!st.itemName.trim() || qty <= 0) continue;
    if (st.sourceProcurementItemId) {
      const direct = pool.find((p) => p.procurement.id === st.sourceProcurementItemId);
      if (direct) {
        const take = Math.min(direct.remainingAfterStaged, qty);
        direct.stagedQty += take;
        direct.remainingAfterStaged = Math.max(0, direct.remainingAfterSaved - direct.stagedQty);
        continue;
      }
    }
    unmatchedStaged.push({ itemName: st.itemName, unit: st.unit, qty });
  }

  for (const st of unmatchedStaged) {
    let toDeduct = st.qty;
    const key = normMaterialItemKey(st.itemName, st.unit);
    for (const c of pool) {
      if (toDeduct <= 0) break;
      if (c.remainingAfterStaged <= 0 || normMaterialItemKey(c.procurement.itemName, c.procurement.unit) !== key) continue;
      const take = Math.min(c.remainingAfterStaged, toDeduct);
      c.stagedQty += take;
      c.remainingAfterStaged = Math.max(0, c.remainingAfterSaved - c.stagedQty);
      toDeduct -= take;
    }
  }

  const availableItems = pool.filter((p) => p.remainingAfterStaged > 0);
  const savedAvail = pool.filter((p) => p.remainingAfterSaved > 0);

  return {
    items: pool,
    availableItems,
    availableCount: availableItems.length,
    availableUnits: availableItems.reduce((s, p) => s + p.remainingAfterStaged, 0),
    savedRemainingCount: savedAvail.length,
    savedRemainingUnits: savedAvail.reduce((s, p) => s + p.remainingAfterSaved, 0),
  };
}

export interface DistributionCatalogItem {
  key: string;
  itemName: string;
  unit: string;
  totalQty: number;
  distributedSavedQty: number;
  stagedQty: number;
  remainingAfterSaved: number;
  remainingAfterStaged: number;
  sourceLabel: string;
  primaryProcurementId?: string;
}

export interface PendingDistributionRequestItem {
  itemName: string;
  unit: string;
  approvedQty: number;
  distributedQty: number;
  remainingQty: number;
  sourceProcurementItemId?: string;
}

export interface PendingDistributionRequest {
  request: FinanceMaterialRequest;
  remainingItems: PendingDistributionRequestItem[];
  remainingItemCount: number;
  remainingTotalQty: number;
}

export function computeRemainingForDistribution(
  procurementItems: FinanceProcurementItem[],
  materialRequests: FinanceMaterialRequest[],
  materialDistributions: FinanceMaterialDistribution[],
  stagedRows: Array<{
    recipientName: string;
    itemName: string;
    unit: string;
    quantity: number;
    sourceMaterialRequestId?: string;
    sourceProcurementItemId?: string;
  }> = []
): {
  catalog: DistributionCatalogItem[];
  availableCatalog: DistributionCatalogItem[];
  availableItemCount: number;
  availableTotalUnits: number;
  pendingRequests: PendingDistributionRequest[];
  pendingRequestCount: number;
  pendingRequestTotalItems: number;
  pendingRequestTotalUnits: number;
} {
  // 1. Build combined stock pool grouped by normalized (itemName, unit)
  const stockMap = new Map<string, DistributionCatalogItem>();

  for (const pr of procurementItems) {
    const name = (pr.itemName || '').trim();
    const unit = (pr.unit || 'ឯកតា').trim();
    if (!name) continue;
    const key = normMaterialItemKey(name, unit);
    const qty = Math.max(0, Number(pr.quantity) || 0);
    const existing = stockMap.get(key);
    if (existing) {
      existing.totalQty += qty;
      existing.remainingAfterSaved += qty;
      existing.remainingAfterStaged += qty;
    } else {
      stockMap.set(key, {
        key,
        itemName: name,
        unit,
        totalQty: qty,
        distributedSavedQty: 0,
        stagedQty: 0,
        remainingAfterSaved: qty,
        remainingAfterStaged: qty,
        sourceLabel: 'តារាងគ្រោងទិញ',
        primaryProcurementId: pr.id,
      });
    }
  }

  for (const mr of materialRequests) {
    if (mr.status === 'REJECTED') continue;
    for (const it of mr.items || []) {
      const name = (it.itemName || '').trim();
      const unit = (it.unit || 'ឯកតា').trim();
      if (!name) continue;
      const key = normMaterialItemKey(name, unit);
      if (!stockMap.has(key)) {
        const qty = Math.max(0, Number(it.quantityApproved || it.quantityRequested) || 0);
        stockMap.set(key, {
          key,
          itemName: name,
          unit,
          totalQty: qty,
          distributedSavedQty: 0,
          stagedQty: 0,
          remainingAfterSaved: qty,
          remainingAfterStaged: qty,
          sourceLabel: `ស្នើសុំ (${mr.requesterName})`,
        });
      }
    }
  }

  // Deduct saved distributions from stockMap
  for (const md of materialDistributions) {
    for (const r of md.rows || []) {
      const key = normMaterialItemKey(r.itemName, r.unit);
      const entry =
        (r.sourceProcurementItemId
          ? Array.from(stockMap.values()).find((c) => c.primaryProcurementId === r.sourceProcurementItemId)
          : undefined) || stockMap.get(key);
      if (!entry) continue;
      const qty = Math.max(0, Number(r.quantity) || 0);
      entry.distributedSavedQty += qty;
      entry.remainingAfterSaved = Math.max(0, entry.totalQty - entry.distributedSavedQty);
    }
  }

  for (const c of stockMap.values()) {
    c.remainingAfterStaged = c.remainingAfterSaved;
  }

  // Deduct currently staged mdRows
  for (const r of stagedRows) {
    if (!r.itemName.trim()) continue;
    const key = normMaterialItemKey(r.itemName, r.unit);
    const entry =
      (r.sourceProcurementItemId
        ? Array.from(stockMap.values()).find((c) => c.primaryProcurementId === r.sourceProcurementItemId)
        : undefined) || stockMap.get(key);
    if (!entry) continue;
    const qty = Math.max(0, Number(r.quantity) || 0);
    entry.stagedQty += qty;
    entry.remainingAfterStaged = Math.max(0, entry.remainingAfterSaved - entry.stagedQty);
  }

  const catalog = Array.from(stockMap.values());
  const availableCatalog = catalog.filter((c) => c.remainingAfterStaged > 0);

  // 2. Compute pending Material Requests waiting for distribution
  const allSavedDistRows = materialDistributions.flatMap((md) => md.rows || []);
  const pendingRequests: PendingDistributionRequest[] = [];

  for (const mr of materialRequests) {
    if (mr.status === 'REJECTED') continue;
    const remItems: PendingDistributionRequestItem[] = [];
    for (const it of mr.items || []) {
      const approvedQty = Math.max(1, Number(it.quantityApproved || it.quantityRequested) || 1);
      const itemKey = normMaterialItemKey(it.itemName, it.unit);
      const reqNameNorm = normMaterialText(mr.requesterName);

      const savedDistributed = allSavedDistRows
        .filter((row) => {
          if (normMaterialItemKey(row.itemName, row.unit) !== itemKey) return false;
          if (row.sourceMaterialRequestId) return row.sourceMaterialRequestId === mr.id;
          return normMaterialText(row.recipientName) === reqNameNorm;
        })
        .reduce((s, row) => s + Math.max(0, Number(row.quantity) || 0), 0);

      const stagedDistributed = stagedRows
        .filter((row) => {
          if (normMaterialItemKey(row.itemName, row.unit) !== itemKey) return false;
          if (row.sourceMaterialRequestId) return row.sourceMaterialRequestId === mr.id;
          return normMaterialText(row.recipientName) === reqNameNorm;
        })
        .reduce((s, row) => s + Math.max(0, Number(row.quantity) || 0), 0);

      const totalDistributed = savedDistributed + stagedDistributed;
      const remainingQty = Math.max(0, approvedQty - totalDistributed);
      if (remainingQty > 0) {
        remItems.push({
          itemName: it.itemName,
          unit: it.unit || 'ឯកតា',
          approvedQty,
          distributedQty: totalDistributed,
          remainingQty,
          sourceProcurementItemId: it.sourceProcurementItemId,
        });
      }
    }

    if (remItems.length > 0) {
      pendingRequests.push({
        request: mr,
        remainingItems: remItems,
        remainingItemCount: remItems.length,
        remainingTotalQty: remItems.reduce((s, x) => s + x.remainingQty, 0),
      });
    }
  }

  return {
    catalog,
    availableCatalog,
    availableItemCount: availableCatalog.length,
    availableTotalUnits: availableCatalog.reduce((s, c) => s + c.remainingAfterStaged, 0),
    pendingRequests,
    pendingRequestCount: pendingRequests.length,
    pendingRequestTotalItems: pendingRequests.reduce((s, p) => s + p.remainingItemCount, 0),
    pendingRequestTotalUnits: pendingRequests.reduce((s, p) => s + p.remainingTotalQty, 0),
  };
}

