import type { StructuredAddress } from '../types.ts';

/**
 * Official 25 Provinces & Municipality of Cambodia (in standard Khmer spelling)
 */
export const CAMBODIA_PROVINCES: readonly string[] = [
  'រាជធានីភ្នំពេញ',
  'កណ្ដាល',
  'កំពង់ចាម',
  'កំពង់ឆ្នាំង',
  'កំពង់ស្ពឺ',
  'កំពង់ធំ',
  'កំពត',
  'កែប',
  'កោះកុង',
  'ក្រចេះ',
  'តាកែវ',
  'ត្បូងឃ្មុំ',
  'បន្ទាយមានជ័យ',
  'បាត់ដំបង',
  'ប៉ៃលិន',
  'ពោធិ៍សាត់',
  'ព្រះសីហនុ',
  'ព្រះវិហារ',
  'ព្រៃវែង',
  'មណ្ឌលគិរី',
  'រតនគិរី',
  'សៀមរាប',
  'ស្ទឹងត្រែង',
  'ស្វាយរៀង',
  'ឧត្ដរមានជ័យ',
] as const;

const PROVINCE_ALIASES: Record<string, string> = {
  ភ្នំពេញ: 'រាជធានីភ្នំពេញ',
  ក្រុងភ្នំពេញ: 'រាជធានីភ្នំពេញ',
  រាជធានីភ្នំពេញ: 'រាជធានីភ្នំពេញ',
  កណ្តាល: 'កណ្ដាល',
  កណ្ដាល: 'កណ្ដាល',
  កំពង់ចាម: 'កំពង់ចាម',
  កំពង់ឆ្នាំង: 'កំពង់ឆ្នាំង',
  កំពង់ស្ពឺ: 'កំពង់ស្ពឺ',
  កំពង់ធំ: 'កំពង់ធំ',
  កំពត: 'កំពត',
  កែប: 'កែប',
  កោះកុង: 'កោះកុង',
  ក្រចេះ: 'ក្រចេះ',
  តាកែវ: 'តាកែវ',
  ត្បូងឃ្មុំ: 'ត្បូងឃ្មុំ',
  បន្ទាយមានជ័យ: 'បន្ទាយមានជ័យ',
  បាត់ដំបង: 'បាត់ដំបង',
  ប៉ៃលិន: 'ប៉ៃលិន',
  ពោធិ៍សាត់: 'ពោធិ៍សាត់',
  ពោធិសាត់: 'ពោធិ៍សាត់',
  ព្រះសីហនុ: 'ព្រះសីហនុ',
  ក្រុងព្រះសីហនុ: 'ព្រះសីហនុ',
  កំពង់សោម: 'ព្រះសីហនុ',
  ព្រះវិហារ: 'ព្រះវិហារ',
  ព្រៃវែង: 'ព្រៃវែង',
  មណ្ឌលគិរី: 'មណ្ឌលគិរី',
  រតនគិរី: 'រតនគិរី',
  សៀមរាប: 'សៀមរាប',
  ស្ទឹងត្រែង: 'ស្ទឹងត្រែង',
  ស្វាយរៀង: 'ស្វាយរៀង',
  ឧត្តរមានជ័យ: 'ឧត្ដរមានជ័យ',
  ឧត្ដរមានជ័យ: 'ឧត្ដរមានជ័យ',
};

export function emptyStructuredAddress(): StructuredAddress {
  return { village: '', commune: '', district: '', province: '' };
}

function cleanToken(raw: string): string {
  return String(raw || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[,;]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeCambodiaProvince(raw: string): string {
  const cleaned = cleanToken(raw)
    .replace(/^ខេត្ត\s*/, '')
    .replace(/^រាជធានី\s*/, 'រាជធានី')
    .replace(/\s+/g, '');
  if (!cleaned) return '';
  if (PROVINCE_ALIASES[cleaned]) return PROVINCE_ALIASES[cleaned];
  if (cleaned.includes('ភ្នំពេញ')) return 'រាជធានីភ្នំពេញ';
  for (const [alias, canonical] of Object.entries(PROVINCE_ALIASES)) {
    if (cleaned === alias || cleaned.endsWith(alias)) {
      return canonical;
    }
  }
  return '';
}

function stripVillagePrefix(v: string): string {
  return cleanToken(v).replace(/^ភូមិ\s*/, '').trim();
}

function stripCommunePrefix(v: string): string {
  return cleanToken(v).replace(/^(?:ឃុំ|សង្កាត់)\s*/, '').trim();
}

function stripDistrictPrefix(v: string): string {
  let s = cleanToken(v)
    .replace(/^(?:ស្រុក|ខណ្ឌ)\s*/, '')
    .trim();
  // Fix common typo seen in real roster data ("៉ារិន" -> "វ៉ារិន")
  if (s === '៉ារិន' || s === 'រ៉ារិន') s = 'វ៉ារិន';
  return s;
}

export function hasAnyAddressPart(addr?: Partial<StructuredAddress> | null): boolean {
  if (!addr) return false;
  return Boolean(
    (addr.village && addr.village.trim()) ||
      (addr.commune && addr.commune.trim()) ||
      (addr.district && addr.district.trim()) ||
      (addr.province && addr.province.trim())
  );
}

export function sanitizeStructuredAddress(addr?: Partial<StructuredAddress> | null): StructuredAddress {
  if (!addr) return emptyStructuredAddress();
  const provNorm = normalizeCambodiaProvince(addr.province || '');
  return {
    village: stripVillagePrefix(addr.village || ''),
    commune: stripCommunePrefix(addr.commune || ''),
    district: stripDistrictPrefix(addr.district || ''),
    province: provNorm || cleanToken(addr.province || '').replace(/^ខេត្ត\s*/, ''),
  };
}

/**
 * Parses a raw Khmer address string into { village, commune, district, province }.
 * Example:
 *  "ដៃអាវ ស្រែណូយ ស្រុកវ៉ារិន សៀមរាប"
 *    -> { village: "ដៃអាវ", commune: "ស្រែណូយ", district: "វ៉ារិន", province: "សៀមរាប" }
 *  "ភូមិវត្ត ឃុំស្រែណូយ ស្រុកវ៉ារិន ខេត្តសៀមរាប"
 *    -> { village: "វត្ត", commune: "ស្រែណូយ", district: "វ៉ារិន", province: "សៀមរាប" }
 */
export function parseCambodiaAddress(
  raw: string,
  villageLookup?: Map<string, StructuredAddress>
): StructuredAddress {
  const text = cleanToken(raw)
    .replace(/^(?:ទីកន្លែងកំណើត|កំណើត|អាសយដ្ឋានបច្ចុប្បន្ន|អាសយដ្ឋាន|ទីលំនៅបច្ចុប្បន្ន)\s*[:៖]?\s*/, '')
    .trim();
  if (!text || text === '-' || text === '--' || text === 'គ្មាន') {
    return emptyStructuredAddress();
  }

  // Case 0: Dot- or slash-delimited format common in INFOR sheet (e.g. "វត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប" or "ឧទ័យ /ល្វាក្រាំង /វ៉ារិន /សៀមរាប")
  if (/[./]/.test(text)) {
    const delimParts = text
      .split(/[./]+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (delimParts.length >= 4) {
      const lastProv =
        normalizeCambodiaProvince(delimParts[delimParts.length - 1]) ||
        cleanToken(delimParts[delimParts.length - 1]).replace(/^ខេត្ត\s*/, '');
      const district = stripDistrictPrefix(delimParts[delimParts.length - 2] || '');
      const commune = stripCommunePrefix(delimParts[delimParts.length - 3] || '');
      const village = stripVillagePrefix(delimParts.slice(0, delimParts.length - 3).join(' '));
      return { village, commune, district, province: lastProv };
    }
    if (delimParts.length === 3) {
      const lastProv = normalizeCambodiaProvince(delimParts[2]);
      if (lastProv) {
        return {
          village: stripVillagePrefix(delimParts[0]),
          commune: stripCommunePrefix(delimParts[1]),
          district: '',
          province: lastProv,
        };
      }
      return {
        village: stripVillagePrefix(delimParts[0]),
        commune: stripCommunePrefix(delimParts[1]),
        district: stripDistrictPrefix(delimParts[2]),
        province: '',
      };
    }
  }

  // Case 1: Explicit labeled format (e.g. "ភូមិដៃអាវ ឃុំស្រែណូយ ស្រុកវ៉ារិន ខេត្តសៀមរាប")
  const hasExplicitLabels =
    /(?:ភូមិ|ឃុំ|សង្កាត់|ស្រុក|ក្រុង|ខណ្ឌ|ខេត្ត|រាជធានី)/.test(text) &&
    (/(?:ឃុំ|សង្កាត់)/.test(text) || /(?:ខេត្ត|រាជធានី)/.test(text));

  if (hasExplicitLabels && /(?:ឃុំ|សង្កាត់)/.test(text)) {
    const vMatch = text.match(/ភូមិ\s*([^\s]+(?:\s+(?!ឃុំ|សង្កាត់|ស្រុក|ក្រុង|ខណ្ឌ|ខេត្ត|រាជធានី)[^\s]+)*)/);
    const cMatch = text.match(/(?:ឃុំ|សង្កាត់)\s*([^\s]+(?:\s+(?!ស្រុក|ក្រុង|ខណ្ឌ|ខេត្ត|រាជធានី)[^\s]+)*)/);
    const dMatch = text.match(/(?:ស្រុក|ក្រុង|ខណ្ឌ)\s*([^\s]+(?:\s+(?!ខេត្ត|រាជធានី)[^\s]+)*)/);
    const pMatch = text.match(/(?:ខេត្ត|រាជធានី)\s*(.+)$/);

    const village = stripVillagePrefix(vMatch?.[1] || '');
    const commune = stripCommunePrefix(cMatch?.[1] || '');
    const rawDist = dMatch?.[1] || '';
    const district = stripDistrictPrefix(rawDist);
    const province = normalizeCambodiaProvince(pMatch?.[0] || '') || cleanToken(pMatch?.[1] || '');
    if (village || commune || district || province) {
      return { village, commune, district, province };
    }
  }

  // Tokenize by spaces, merging standalone prefix tokens ("ភូមិ ត្មាតពង" -> "ភូមិត្មាតពង")
  const rawTokens = text.split(/\s+/).filter(Boolean);
  const tokens: string[] = [];
  for (let i = 0; i < rawTokens.length; i++) {
    const t = rawTokens[i];
    if (
      (t === 'ភូមិ' || t === 'ឃុំ' || t === 'សង្កាត់' || t === 'ស្រុក' || t === 'ខណ្ឌ' || t === 'ខេត្ត') &&
      i + 1 < rawTokens.length
    ) {
      tokens.push(`${t}${rawTokens[i + 1]}`);
      i++;
    } else if (t === 'រាជធានី' && i + 1 < rawTokens.length) {
      tokens.push(`${t}${rawTokens[i + 1]}`);
      i++;
    } else {
      tokens.push(t);
    }
  }

  // Case 2: 4 or more tokens — standard Cambodia roster order: [Village] [Commune] [District] [Province]
  if (tokens.length >= 4) {
    // Check if last 2 tokens combine to form a province (rare) or last token is province
    let province = normalizeCambodiaProvince(tokens[tokens.length - 1]);
    let rest = tokens.slice(0, tokens.length - 1);
    if (!province && tokens.length >= 5) {
      const twoWordProv = normalizeCambodiaProvince(`${tokens[tokens.length - 2]}${tokens[tokens.length - 1]}`);
      if (twoWordProv) {
        province = twoWordProv;
        rest = tokens.slice(0, tokens.length - 2);
      }
    }
    if (!province) {
      province = cleanToken(tokens[tokens.length - 1]).replace(/^ខេត្ត\s*/, '');
    }

    const district = stripDistrictPrefix(rest[rest.length - 1] || '');
    const commune = stripCommunePrefix(rest[rest.length - 2] || '');
    const village = stripVillagePrefix(rest.slice(0, Math.max(1, rest.length - 2)).join(' '));
    return { village, commune, district, province };
  }

  // Case 3: 3 tokens
  if (tokens.length === 3) {
    const lastProv = normalizeCambodiaProvince(tokens[2]);
    if (lastProv) {
      return {
        village: stripVillagePrefix(tokens[0]),
        commune: '',
        district: stripDistrictPrefix(tokens[1]),
        province: lastProv,
      };
    }
    return {
      village: stripVillagePrefix(tokens[0]),
      commune: stripCommunePrefix(tokens[1]),
      district: stripDistrictPrefix(tokens[2]),
      province: '',
    };
  }

  // Case 4: 2 tokens
  if (tokens.length === 2) {
    const secondProv = normalizeCambodiaProvince(tokens[1]);
    if (secondProv) {
      return {
        village: stripVillagePrefix(tokens[0]),
        commune: '',
        district: '',
        province: secondProv,
      };
    }
    const vClean = stripVillagePrefix(tokens[0]);
    const lookupHit = villageLookup?.get(vClean);
    if (lookupHit) {
      return { ...lookupHit, village: vClean };
    }
    return {
      village: vClean,
      commune: stripCommunePrefix(tokens[1]),
      district: '',
      province: '',
    };
  }

  // Case 5: Single token (e.g. "ដៃអាវ", "វត្ត", "ព្រៃខ្នុរ")
  const singleVillage = stripVillagePrefix(tokens[0]);
  const lookupHit = villageLookup?.get(singleVillage);
  if (lookupHit) {
    return {
      village: singleVillage,
      commune: lookupHit.commune,
      district: lookupHit.district,
      province: lookupHit.province,
    };
  }

  return {
    village: singleVillage,
    commune: '',
    district: '',
    province: '',
  };
}

/**
 * Builds a village -> most-common StructuredAddress lookup table from a list of full address strings
 * so bare village names like "ដៃអាវ" or "វត្ត" automatically resolve to their real commune/district/province.
 */
export function buildVillageAddressLookup(rawAddresses: string[]): Map<string, StructuredAddress> {
  const counts = new Map<string, Map<string, { addr: StructuredAddress; count: number }>>();

  for (const raw of rawAddresses) {
    const parsed = parseCambodiaAddress(raw);
    if (parsed.village && parsed.commune && parsed.district && parsed.province) {
      const vKey = parsed.village.trim();
      const sig = `${parsed.commune}|${parsed.district}|${parsed.province}`;
      let vMap = counts.get(vKey);
      if (!vMap) {
        vMap = new Map();
        counts.set(vKey, vMap);
      }
      const prev = vMap.get(sig);
      if (prev) {
        prev.count += 1;
      } else {
        vMap.set(sig, { addr: parsed, count: 1 });
      }
    }
  }

  const result = new Map<string, StructuredAddress>();
  for (const [vKey, vMap] of counts.entries()) {
    let best: { addr: StructuredAddress; count: number } | null = null;
    for (const entry of vMap.values()) {
      if (!best || entry.count > best.count) {
        best = entry;
      }
    }
    if (best) {
      result.set(vKey, best.addr);
    }
  }

  // Known local spelling variants in Srae Nouy / Varin / Siem Reap
  const sraenoyDefault: StructuredAddress = {
    village: '',
    commune: 'ស្រែណូយ',
    district: 'វ៉ារិន',
    province: 'សៀមរាប',
  };
  const khunReamDefault: StructuredAddress = {
    village: '',
    commune: 'ឃុនរាម',
    district: 'បន្ទាយស្រី',
    province: 'សៀមរាប',
  };
  const localSraeNouyAliases = [
    'វត្ត',
    'វត្ដ',
    'វត្ថ',
    'ដៃអាវ',
    'ព្រៃខ្នុរ',
    'ព្រខ្នុរ',
    'ព្រៃខ្នុល',
    'ត្រពាំងក្រសាំង',
    'ត្រពាំងកក្រសាំង',
    'ត្រពាំំងក្រសាំង',
    'រលំរុនថ្មី',
    'រលំរុន',
    'ស្រែណូយ',
    'ល្វា',
    'ស្រែសមុទ្រ',
    'ស្រែសមុទ',
    'គោកវត្ត',
    'ស្រែពោធិ៍',
    'ស្រែពោធិ័',
    'ស្រែពោធ៍',
    'ស្រៃពោធិ៍',
    'អូររំចេក',
    'អូរំចេក',
    'អុររំចេក',
    'អណ្ដូងចាន់',
    'អណ្តូងចាន់',
    'អណ្ត្តូងចាន់',
    'ខ្នារផ្ទោល',
    'ព្រៃខ្មាំង',
    'ខ្សាច់ពពិល',
    'ជប់រំដេង',
    'ជប់កំភ្លឹង',
    'ជប់កំប្លឹង',
    'ចម្ការកៅស៊ូ',
    'ចំការកៅស៊ូ',
    'សែនជ័យ',
    'គោកចាន់',
    'គោកកណ្ដាល',
  ];
  for (const alias of localSraeNouyAliases) {
    if (!result.has(alias)) {
      result.set(alias, { ...sraenoyDefault, village: alias });
    }
  }
  for (const alias of ['ទួលគ្រួស', 'ទួលក្រួស', 'ទួលគ្រួល', 'ត្រពាំងថ្ម', 'ខ្នាររង្វាស']) {
    if (!result.has(alias)) {
      result.set(alias, { ...khunReamDefault, village: alias });
    }
  }

  return result;
}

/**
 * Formats a StructuredAddress into a clean standard Khmer address string.
 * Example: "ភូមិដៃអាវ ឃុំស្រែណូយ ស្រុកវ៉ារិន ខេត្តសៀមរាប"
 */
export function formatCambodiaAddress(addr?: Partial<StructuredAddress> | null): string {
  if (!addr) return '';
  const clean = sanitizeStructuredAddress(addr);
  const parts: string[] = [];
  if (clean.village) {
    parts.push(`ភូមិ${clean.village}`);
  }
  if (clean.commune) {
    const prefix = clean.province === 'រាជធានីភ្នំពេញ' ? 'សង្កាត់' : 'ឃុំ';
    parts.push(`${prefix}${clean.commune}`);
  }
  if (clean.district) {
    const hasPrefix = /^(?:ក្រុង|ខណ្ឌ|ស្រុក)/.test(clean.district);
    if (hasPrefix) {
      parts.push(clean.district);
    } else {
      const prefix = clean.province === 'រាជធានីភ្នំពេញ' ? 'ខណ្ឌ' : 'ស្រុក';
      parts.push(`${prefix}${clean.district}`);
    }
  }
  if (clean.province) {
    if (clean.province.startsWith('រាជធានី') || clean.province.startsWith('ខេត្ត')) {
      parts.push(clean.province);
    } else {
      parts.push(`ខេត្ត${clean.province}`);
    }
  }
  return parts.join(' ');
}
