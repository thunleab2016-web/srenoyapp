import * as XLSX from 'xlsx';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import { clearAutoLogoutSuspension, suspendAutoLogout } from './sessionGuard.ts';

export function exportObjectsToExcel(
  rows: Record<string, string | number>[],
  sheetName: string,
  fileName: string
): void {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

export function exportAoAToExcel(
  aoa: (string | number)[][],
  sheetName: string,
  fileName: string,
  options?: {
    merges?: XLSX.Range[];
    cols?: XLSX.ColInfo[];
  }
): void {
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  if (options?.merges?.length) ws['!merges'] = options.merges;
  if (options?.cols?.length) ws['!cols'] = options.cols;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

export function exportTableToExcel(tableEl: HTMLTableElement | null, sheetName: string, fileName: string): void {
  if (!tableEl) return;
  const wb = XLSX.utils.table_to_book(tableEl, { sheet: sheetName.slice(0, 31) });
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

export async function readExcelFileToObjects(file: File): Promise<Record<string, string>[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return [];
  const ws = wb.Sheets[firstSheet];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '', raw: false });
  return rawRows.map((r) => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(r)) {
      const cleanKey = String(k || '').trim();
      if (cleanKey) out[cleanKey] = String(v ?? '').trim();
    }
    return out;
  });
}

export async function readExcelFileToMatrix(file: File): Promise<string[][]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return [];
  const ws = wb.Sheets[firstSheet];
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', raw: false });
  return aoa
    .map((row) => (Array.isArray(row) ? row.map((c) => String(c ?? '').trim()) : []))
    .filter((row) => row.some((c) => c !== ''));
}

export function matrixToTsv(matrix: string[][]): string {
  return matrix.map((row) => row.map((c) => c.replace(/\t|\r|\n/g, ' ')).join('\t')).join('\n');
}

export function toProxyImageUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return trimmed;
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:') || trimmed.startsWith('/api/proxy/image')) {
    return trimmed;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    if (typeof window !== 'undefined' && trimmed.startsWith(window.location.origin)) {
      return trimmed;
    }
    return `/api/proxy/image?url=${encodeURIComponent(trimmed)}`;
  }
  return trimmed;
}

export function rewriteExternalImagesToProxy(root: HTMLElement): void {
  root.querySelectorAll('img').forEach((img) => {
    const rawSrc = img.getAttribute('src') || img.src || '';
    const proxied = toProxyImageUrl(rawSrc);
    if (proxied && proxied !== rawSrc) {
      img.setAttribute('crossorigin', 'anonymous');
      img.crossOrigin = 'anonymous';
      img.setAttribute('src', proxied);
    } else if (/^https?:\/\//i.test(rawSrc)) {
      img.setAttribute('crossorigin', 'anonymous');
      img.crossOrigin = 'anonymous';
    }
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const header = parts[0] || '';
  const body = parts[1] || '';
  const mimeMatch = header.match(/data:([^;]+)/i);
  const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
  const binStr = atob(body);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export function triggerSafeBlobDownload(blob: Blob, fileName: string): void {
  suspendAutoLogout(5_000);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  link.style.position = 'fixed';
  link.style.left = '-9999px';
  link.style.top = '0';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    try {
      document.body.removeChild(link);
    } catch {
      // ignore
    }
    URL.revokeObjectURL(url);
  }, 15000);
}

function sanitizeFileName(raw: string, ext: string): string {
  const cleaned = String(raw || 'document')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .trim();
  const lower = cleaned.toLowerCase();
  if (ext === '.jpg' && (lower.endsWith('.jpg') || lower.endsWith('.jpeg'))) return cleaned;
  if (lower.endsWith(ext)) return cleaned;
  return `${cleaned}${ext}`;
}

function prepareCloneForCapture(_clonedDoc: Document, clonedEl: HTMLElement): void {
  const siemreapStack = "'Khmer OS Siemreap', 'Siemreap', system-ui, sans-serif";
  const muolStack = "'Khmer OS Muol Light', 'Moul', serif";
  const monoStack = "'JetBrains Mono', 'Khmer OS Siemreap', 'Siemreap', monospace";

  // Ensure root element is cleanly visible and expanded for full-width table capture
  clonedEl.style.fontFamily = siemreapStack;
  clonedEl.style.backgroundColor = '#ffffff';
  clonedEl.style.overflow = 'visible';
  clonedEl.style.maxHeight = 'none';
  if (clonedEl.style.position === 'fixed') {
    clonedEl.style.left = '0';
    clonedEl.style.top = '0';
  }

  // Rewrite external images to same-origin proxy so html2canvas never taints canvas
  rewriteExternalImagesToProxy(clonedEl);

  // Hide action buttons / no-print columns in exported files
  clonedEl.querySelectorAll<HTMLElement>('.no-print, .print\\:hidden, .print-hide-col').forEach((node) => {
    node.style.display = 'none';
  });

  // Reveal official print-only headers & lunar-date footers inside captured exports
  clonedEl.querySelectorAll<HTMLElement>('.print\\:block').forEach((node) => {
    node.style.display = 'block';
  });
  clonedEl.querySelectorAll<HTMLElement>('.print\\:flex').forEach((node) => {
    node.style.display = 'flex';
  });

  // Expand horizontal scroll wrappers so wide landscape tables are not clipped on mobile
  clonedEl
    .querySelectorAll<HTMLElement>('.overflow-x-auto, .overflow-auto, .overflow-y-auto')
    .forEach((node) => {
      node.style.overflow = 'visible';
      node.style.maxHeight = 'none';
    });

  // Apply explicit Khmer font stacks so html2canvas-pro renders glyphs consistently
  clonedEl.querySelectorAll<HTMLElement>('*').forEach((node) => {
    if (node.classList.contains('font-muol') || node.classList.contains('font-moul')) {
      node.style.fontFamily = muolStack;
    } else if (node.classList.contains('font-mono-num')) {
      node.style.fontFamily = monoStack;
    } else if (!node.style.fontFamily) {
      node.style.fontFamily = siemreapStack;
    }
  });
}

export async function waitForImagesAndPrewarmProxies(element: HTMLElement): Promise<void> {
  const imgs = Array.from(element.querySelectorAll('img'));
  await Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          const rawSrc = img.getAttribute('src') || img.src || '';
          const proxied = toProxyImageUrl(rawSrc);
          if (proxied && proxied !== rawSrc) {
            const pre = new Image();
            pre.crossOrigin = 'anonymous';
            const done = () => resolve();
            pre.onload = done;
            pre.onerror = done;
            pre.src = proxied;
            setTimeout(done, 4000);
            return;
          }
          if (img.complete) {
            resolve();
            return;
          }
          const done = () => resolve();
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
          setTimeout(done, 3000);
        })
    )
  );
}

async function renderElementToCanvas(
  element: HTMLElement,
  orientation: 'portrait' | 'landscape' = 'portrait'
): Promise<HTMLCanvasElement> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font readiness error
    }
  }
  await waitForImagesAndPrewarmProxies(element);

  // Measure actual full content dimensions (including horizontally scrollable tables)
  const hasTable = Boolean(element.querySelector('table'));
  let maxChildWidth = element.scrollWidth || element.offsetWidth || 800;
  element.querySelectorAll<HTMLElement>('table, .overflow-x-auto').forEach((child) => {
    if (child.scrollWidth > maxChildWidth) {
      maxChildWidth = child.scrollWidth + 24;
    }
  });

  // Guarantee clean desktop/A4 proportions even when exporting from a narrow phone screen
  const minReadableWidth =
    orientation === 'landscape'
      ? hasTable
        ? 980
        : 860
      : hasTable || element.classList.contains('print-target')
      ? 720
      : 360;

  const targetWidth = Math.max(element.offsetWidth || 0, maxChildWidth, minReadableWidth);
  const estHeight = Math.max(element.scrollHeight || 0, element.offsetHeight || 0, 200);

  // Keep total canvas pixels safely within mobile browser memory limits (~12M pixels)
  const rawPixels = targetWidth * estHeight;
  const scale = rawPixels > 4_000_000 ? 1.5 : 2;

  const canvas = await html2canvas(element, {
    scale,
    useCORS: true,
    allowTaint: false,
    backgroundColor: '#ffffff',
    logging: false,
    width: targetWidth,
    windowWidth: Math.max(targetWidth + 40, 1024),
    scrollX: 0,
    scrollY: 0,
    onclone: (clonedDoc, clonedEl) => {
      clonedEl.style.width = `${targetWidth}px`;
      clonedEl.style.minWidth = `${targetWidth}px`;
      clonedEl.style.boxSizing = 'border-box';
      prepareCloneForCapture(clonedDoc, clonedEl);
    },
  });

  if (!canvas || canvas.width === 0 || canvas.height === 0) {
    throw new Error('មិនអាចបង្កើតរូបភាពឯកសារបានទេ (ផ្ទៃទទេ)');
  }
  return canvas;
}

function buildPdfFromCanvas(
  canvas: HTMLCanvasElement,
  orientation: 'portrait' | 'landscape' = 'portrait'
): jsPDF {
  const pdf = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 8;
  const usableWidth = pageWidth - margin * 2;
  const usableHeight = pageHeight - margin * 2;

  // How many source canvas pixels fit into one PDF page height at usableWidth
  const pxPerMm = canvas.width / usableWidth;
  const sliceHeightPx = Math.max(1, Math.floor(usableHeight * pxPerMm));

  let offsetY = 0;
  let pageIndex = 0;

  while (offsetY < canvas.height) {
    const currentSlicePx = Math.min(sliceHeightPx, canvas.height - offsetY);
    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = currentSlicePx;

    const ctx = sliceCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
      ctx.drawImage(
        canvas,
        0,
        offsetY,
        canvas.width,
        currentSlicePx,
        0,
        0,
        canvas.width,
        currentSlicePx
      );
    }

    const sliceData = sliceCanvas.toDataURL('image/jpeg', 0.94);
    const sliceHeightMm = currentSlicePx / pxPerMm;

    if (pageIndex > 0) {
      pdf.addPage();
    }
    pdf.addImage(sliceData, 'JPEG', margin, margin, usableWidth, sliceHeightMm, undefined, 'FAST');

    offsetY += currentSlicePx;
    pageIndex++;
  }

  return pdf;
}

async function canvasToBlobSafe(
  canvas: HTMLCanvasElement,
  mimeType: 'image/jpeg' | 'image/png',
  quality?: number
): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, mimeType, quality)
  );
  if (blob && blob.size > 0) return blob;
  const dataUrl = canvas.toDataURL(mimeType, quality);
  return dataUrlToBlob(dataUrl);
}

export async function exportElementToPdf(
  element: HTMLElement | null,
  fileName: string,
  orientation: 'portrait' | 'landscape' = 'portrait'
): Promise<void> {
  if (!element) {
    throw new Error('រកមិនឃើញទិន្នន័យសម្រាប់ទាញយក PDF ទេ');
  }
  const canvas = await renderElementToCanvas(element, orientation);
  const pdf = buildPdfFromCanvas(canvas, orientation);
  const blob = pdf.output('blob');
  triggerSafeBlobDownload(blob, sanitizeFileName(fileName, '.pdf'));
}

export async function exportElementToPdfFile(
  element: HTMLElement | null,
  fileName: string,
  orientation: 'portrait' | 'landscape' = 'portrait'
): Promise<File | null> {
  if (!element) return null;
  const canvas = await renderElementToCanvas(element, orientation);
  const pdf = buildPdfFromCanvas(canvas, orientation);
  const blob = pdf.output('blob');
  const finalName = sanitizeFileName(fileName, '.pdf');
  return new File([blob], finalName, { type: 'application/pdf' });
}

export async function exportElementAsJpg(
  element: HTMLElement | null,
  fileName: string
): Promise<void> {
  if (!element) {
    throw new Error('រកមិនឃើញទិន្នន័យសម្រាប់ទាញយក JPG ទេ');
  }
  const hasWideTable = Boolean(element.querySelector('table'));
  const canvas = await renderElementToCanvas(element, hasWideTable ? 'landscape' : 'portrait');
  const blob = await canvasToBlobSafe(canvas, 'image/jpeg', 0.94);
  triggerSafeBlobDownload(blob, sanitizeFileName(fileName, '.jpg'));
}

export async function exportElementToJpgFile(
  element: HTMLElement | null,
  fileName: string
): Promise<{ file: File; previewUrl: string } | null> {
  if (!element) return null;
  const hasWideTable = Boolean(element.querySelector('table'));
  const canvas = await renderElementToCanvas(element, hasWideTable ? 'landscape' : 'portrait');
  const previewUrl = canvas.toDataURL('image/jpeg', 0.92);
  const blob = await canvasToBlobSafe(canvas, 'image/jpeg', 0.92);
  const finalName = sanitizeFileName(fileName, '.jpg');
  return {
    file: new File([blob], finalName, { type: 'image/jpeg' }),
    previewUrl,
  };
}

export async function exportElementAsPng(
  element: HTMLElement | null,
  fileName: string,
  orientation?: 'portrait' | 'landscape'
): Promise<void> {
  if (!element) {
    throw new Error('រកមិនឃើញទិន្នន័យសម្រាប់ទាញយក PNG ទេ');
  }
  const resolvedOrientation = orientation ?? (element.querySelector('table') ? 'landscape' : 'portrait');
  const canvas = await renderElementToCanvas(element, resolvedOrientation);
  const blob = await canvasToBlobSafe(canvas, 'image/png');
  triggerSafeBlobDownload(blob, sanitizeFileName(fileName, '.png'));
}

export async function exportElementToPngFile(
  element: HTMLElement | null,
  fileName: string,
  orientation?: 'portrait' | 'landscape'
): Promise<{ file: File; previewUrl: string } | null> {
  if (!element) return null;
  const resolvedOrientation = orientation ?? (element.querySelector('table') ? 'landscape' : 'portrait');
  const canvas = await renderElementToCanvas(element, resolvedOrientation);
  const previewUrl = canvas.toDataURL('image/png');
  const blob = await canvasToBlobSafe(canvas, 'image/png');
  const finalName = sanitizeFileName(fileName, '.png');
  return {
    file: new File([blob], finalName, { type: 'image/png' }),
    previewUrl,
  };
}

export function printElementTarget(element: HTMLElement | null): void {
  if (typeof window === 'undefined') return;
  suspendAutoLogout(90_000);
  if (!element) {
    window.addEventListener('afterprint', () => clearAutoLogoutSuspension(450), { once: true });
    window.print();
    return;
  }
  const previousTargets = Array.from(document.querySelectorAll<HTMLElement>('.print-target')).filter(
    (node) => node !== element
  );
  const hadOwnClass = element.classList.contains('print-target');

  previousTargets.forEach((node) => node.classList.remove('print-target'));
  element.classList.add('print-target');

  let cleaned = false;
  const restore = () => {
    if (cleaned) return;
    cleaned = true;
    clearAutoLogoutSuspension(450);
    if (!hadOwnClass) {
      element.classList.remove('print-target');
    }
    previousTargets.forEach((node) => node.classList.add('print-target'));
    window.removeEventListener('afterprint', restore);
  };

  window.addEventListener('afterprint', restore, { once: true });
  setTimeout(restore, 15000);
  window.print();
}

