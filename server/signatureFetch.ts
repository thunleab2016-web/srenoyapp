import dns from 'node:dns/promises';
import net from 'node:net';

const MAX_SIGNATURE_BYTES = 2 * 1024 * 1024; // 2MB
const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 10_000;

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let val = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    val = (val << 8) | n;
  }
  return val >>> 0;
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const n = ipv4ToInt(ip);
  if (n === null) return true;
  const inCidr = (baseStr: string, prefix: number): boolean => {
    const base = ipv4ToInt(baseStr);
    if (base === null) return true;
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    return (n & mask) === (base & mask);
  };
  return (
    inCidr('0.0.0.0', 8) ||
    inCidr('10.0.0.0', 8) ||
    inCidr('100.64.0.0', 10) ||
    inCidr('127.0.0.0', 8) ||
    inCidr('169.254.0.0', 16) ||
    inCidr('172.16.0.0', 12) ||
    inCidr('192.0.0.0', 24) ||
    inCidr('192.0.2.0', 24) ||
    inCidr('192.168.0.0', 16) ||
    inCidr('198.18.0.0', 15) ||
    inCidr('198.51.100.0', 24) ||
    inCidr('203.0.113.0', 24) ||
    inCidr('224.0.0.0', 4) ||
    inCidr('240.0.0.0', 4)
  );
}

export function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = String(ipRaw || '').trim().replace(/^\[|\]$/g, '').split('%')[0];
  const ver = net.isIP(ip);
  if (ver === 4) return isPrivateOrReservedIpv4(ip);
  if (ver === 6) {
    const low = ip.toLowerCase();
    if (low === '::' || low === '::1') return true;
    if (low.startsWith('::ffff:')) {
      const mapped = low.slice(7);
      if (net.isIP(mapped) === 4) return isPrivateOrReservedIpv4(mapped);
    }
    if (/^(fc|fd)/i.test(low)) return true; // Unique local fc00::/7
    if (/^fe[89ab]/i.test(low)) return true; // Link-local fe80::/10
    if (/^ff/i.test(low)) return true; // Multicast ff00::/8
    return false;
  }
  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('តំណភ្ជាប់ URL ហត្ថលេខាមិនត្រឹមត្រូវទេ!');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('អនុញ្ញាតតែតំណភ្ជាប់ HTTP ឬ HTTPS ប៉ុណ្ណោះ!');
  }
  if (parsed.username || parsed.password) {
    throw new Error('តំណភ្ជាប់ URL មិនត្រូវមានព័ត៌មានសម្ងាត់ផ្ទាល់ខ្លួនទេ!');
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.arpa')
  ) {
    throw new Error('មិនអនុញ្ញាតឱ្យទាញទិន្នន័យពីអាសយដ្ឋានបណ្ដាញផ្ទៃក្នុងទេ!');
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('មិនអនុញ្ញាតឱ្យទាញទិន្នន័យពីអាសយដ្ឋាន IP ផ្ទៃក្នុងទេ!');
    }
    return parsed;
  }

  let resolved: Array<{ address: string; family: number }>;
  try {
    resolved = await dns.lookup(host, { all: true });
  } catch {
    throw new Error('មិនអាចភ្ជាប់ទៅកាន់ឈ្មោះគេហទំព័រ (DNS) នៃតំណភ្ជាប់នេះបានទេ!');
  }
  if (!resolved || resolved.length === 0) {
    throw new Error('រកមិនឃើញអាសយដ្ឋានម៉ាស៊ីនមេសម្រាប់តំណភ្ជាប់នេះទេ!');
  }
  for (const rec of resolved) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('តំណភ្ជាប់នេះចង្អុលទៅអាសយដ្ឋានបណ្ដាញផ្ទៃក្នុងដែលត្រូវបានហាមឃាត់!');
    }
  }
  return parsed;
}

export function buildCandidateSignatureUrls(rawInput: string): string[] {
  const raw = String(rawInput || '').trim();
  if (!raw) return [];

  // Extract Google Drive file ID if applicable
  const driveIdMatch =
    raw.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{10,})/i) ||
    raw.match(/drive\.google\.com\/(?:open|uc)\?[^#]*\bid=([a-zA-Z0-9_-]{10,})/i) ||
    raw.match(/lh3\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]{10,})/i);

  if (driveIdMatch?.[1]) {
    const fileId = driveIdMatch[1];
    return [
      `https://lh3.googleusercontent.com/d/${fileId}`,
      `https://drive.google.com/uc?export=download&id=${fileId}`,
    ];
  }

  // Handle Dropbox sharing link -> direct download
  if (/^https?:\/\/(?:www\.)?dropbox\.com\//i.test(raw)) {
    try {
      const u = new URL(raw);
      u.searchParams.set('dl', '1');
      return [u.toString()];
    } catch {
      return [raw];
    }
  }

  return [raw];
}

function detectImageMimeFromMagicBytes(buf: Buffer): 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // GIF: GIF87a / GIF89a
  if (buf.subarray(0, 4).toString('ascii') === 'GIF8') {
    return 'image/gif';
  }
  // WEBP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

async function fetchSingleCandidate(startUrl: string): Promise<{ dataUrl: string; mimeType: string }> {
  let currentUrl = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const safeUrl = await assertSafePublicUrl(currentUrl);
    const res = await fetch(safeUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        Accept: 'image/png,image/jpeg,image/webp,image/gif,*/*;q=0.5',
        'User-Agent': 'SchoolManagementSignatureFetcher/1.0',
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) {
        throw new Error('តំណភ្ជាប់បានបញ្ជូនបន្តដោយគ្មានអាសយដ្ឋានគោលដៅ!');
      }
      currentUrl = new URL(loc, safeUrl).toString();
      continue;
    }

    if (!res.ok) {
      throw new Error(`មិនអាចទាញយករូបហត្ថលេខាពីតំណភ្ជាប់បានទេ (HTTP ${res.status})`);
    }

    const contentLen = Number(res.headers.get('content-length') || 0);
    if (Number.isFinite(contentLen) && contentLen > MAX_SIGNATURE_BYTES) {
      throw new Error('ទំហំរូបហត្ថលេខាធំពេក (លើសពី 2MB)! សូមបង្រួមទំហំរូបជាមុនសិន។');
    }

    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > MAX_SIGNATURE_BYTES) {
            await reader.cancel().catch(() => {});
            throw new Error('ទំហំរូបហត្ថលេខាធំពេក (លើសពី 2MB)!');
          }
          chunks.push(value);
        }
      }
    } else {
      const ab = await res.arrayBuffer();
      totalBytes = ab.byteLength;
      if (totalBytes > MAX_SIGNATURE_BYTES) {
        throw new Error('ទំហំរូបហត្ថលេខាធំពេក (លើសពី 2MB)!');
      }
      chunks.push(new Uint8Array(ab));
    }

    const buffer = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    const detectedMime = detectImageMimeFromMagicBytes(buffer);
    if (!detectedMime) {
      throw new Error(
        'តំណភ្ជាប់នេះមិនមែនជារូបភាព PNG/JPG/WEBP/GIF ទេ (ឬឯកសារមិនទាន់បើកសិទ្ធិមើលជាសាធារណៈ)!'
      );
    }

    const dataUrl = `data:${detectedMime};base64,${buffer.toString('base64')}`;
    return { dataUrl, mimeType: detectedMime };
  }

  throw new Error('តំណភ្ជាប់បញ្ជូនបន្តច្រើនដងពេក! សូមប្រើតំណភ្ជាប់រូបភាពផ្ទាល់។');
}

export async function fetchSafeSignatureImageFromLink(
  rawInput: string
): Promise<{ ok: true; dataUrl: string; mimeType: string } | { ok: false; message: string }> {
  const candidates = buildCandidateSignatureUrls(rawInput);
  if (candidates.length === 0) {
    return { ok: false, message: 'សូមបញ្ចូលតំណភ្ជាប់ (Link) រូបភាពហត្ថលេខាជាមុនសិន!' };
  }

  let lastError = 'មិនអាចទាញយកហត្ថលេខាពីតំណភ្ជាប់នេះបានទេ!';
  for (const candidate of candidates) {
    try {
      const result = await fetchSingleCandidate(candidate);
      return { ok: true, dataUrl: result.dataUrl, mimeType: result.mimeType };
    } catch (err) {
      lastError = err instanceof Error ? err.message : lastError;
    }
  }
  return { ok: false, message: lastError };
}

export function sanitizeSignatureDataOrUrl(
  raw: unknown
): { ok: true; value: string } | { ok: false; message: string } {
  const s = String(raw ?? '').trim();
  if (!s) return { ok: true, value: '' };
  if (s.length > 2_800_000) {
    return { ok: false, message: 'ទំហំហត្ថលេខាធំពេក (លើសពី 2MB)!' };
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s)) {
    return { ok: true, value: s };
  }
  if (/^https?:\/\/[^\s<>"]+$/i.test(s) && s.length <= 1200) {
    return { ok: true, value: s };
  }
  return {
    ok: false,
    message: 'ទម្រង់ហត្ថលេខាមិនត្រឹមត្រូវទេ! សូមប្រើរូបភាព PNG/JPG/WEBP ឬតំណភ្ជាប់ Link។',
  };
}
