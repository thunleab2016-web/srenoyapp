/**
 * Shared QR Code payload & parser utilities for Library books.
 * Encodes each physical book's unique code + title into a compact, fast-scanning QR payload
 * and reliably extracts the book code when scanned from any QR reader or pasted manually.
 */

export function buildBookQrPayload(code: string, title?: string): string {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) return '';
  const cleanTitle = String(title || '')
    .replace(/[\r\n|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 52);
  return cleanTitle ? `BOOK:${cleanCode} | ${cleanTitle}` : `BOOK:${cleanCode}`;
}

export function extractBookCodeFromQr(raw: string): string {
  const text = String(raw || '').trim();
  if (!text) return '';

  // 1. Standard format: "BOOK:LIB-2026-004 | Book Title" or "BOOK:LIB-2026-004"
  const prefixed = text.match(/^BOOK\s*:\s*([^|\r\n]+?)(?:\s*\||$)/i);
  if (prefixed && prefixed[1]) {
    return prefixed[1].trim().toUpperCase();
  }

  // 2. JSON format: {"code": "LIB-2026-004", ...} or {"bookCode": "..."}
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const parsed = JSON.parse(text);
      const code = parsed?.code || parsed?.bookCode || parsed?.barcode || parsed?.id;
      if (typeof code === 'string' && code.trim()) {
        return code.trim().toUpperCase();
      }
    } catch {
      // ignore invalid JSON
    }
  }

  // 3. URL query param: ?book=LIB-2026-004 or ?code=LIB-2026-004
  if (/^https?:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      const param = url.searchParams.get('book') || url.searchParams.get('code') || url.searchParams.get('bookCode');
      if (param && param.trim()) {
        return param.trim().toUpperCase();
      }
    } catch {
      // ignore invalid URL
    }
  }

  // 4. Pipe-separated fallback: "LIB-2026-004 | Title"
  if (text.includes('|')) {
    const firstPart = text.split('|')[0].replace(/^BOOK\s*:/i, '').trim();
    if (firstPart) return firstPart.toUpperCase();
  }

  // 5. Known library code pattern anywhere inside text (e.g. LIB-2026-004)
  const libPattern = text.match(/\b([A-Z]{2,6}-\d{2,4}-\d{2,6})\b/i);
  if (libPattern && libPattern[1]) {
    return libPattern[1].toUpperCase();
  }

  // 6. Plain raw code (legacy barcodes or manually typed code)
  return text.toUpperCase();
}
