import React from 'react';
import type { Employee } from '../types.ts';

function normSigName(s?: string | null): string {
  return String(s || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function resolveSafeSignatureSrc(rawUrl?: string | null): string {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  if (s.startsWith('data:image/')) return s;
  if (/^https?:\/\//i.test(s)) {
    return `/api/proxy/image?url=${encodeURIComponent(s)}`;
  }
  return s;
}

export function findEmployeeSignatureUrl(
  signerName: string | undefined | null,
  staffList: Array<Pick<Employee, 'nameKh' | 'signatureUrl'>> = []
): string {
  const target = normSigName(signerName);
  if (!target || !Array.isArray(staffList)) return '';
  const exact = staffList.find((e) => normSigName(e.nameKh) === target && e.signatureUrl?.trim());
  if (exact?.signatureUrl) return exact.signatureUrl.trim();
  const partial = staffList.find(
    (e) =>
      e.signatureUrl?.trim() &&
      (target.includes(normSigName(e.nameKh)) || normSigName(e.nameKh).includes(target))
  );
  return partial?.signatureUrl?.trim() || '';
}

interface StaffSignatureBlockProps {
  signerName?: string;
  explicitSignatureUrl?: string;
  staffList?: Array<Pick<Employee, 'nameKh' | 'signatureUrl'>>;
  stampUrl?: string;
  compact?: boolean;
  align?: 'center' | 'left' | 'right';
  className?: string;
  hideFallbackSpace?: boolean;
}

export const StaffSignatureBlock: React.FC<StaffSignatureBlockProps> = ({
  signerName,
  explicitSignatureUrl,
  staffList = [],
  stampUrl,
  compact = false,
  align = 'center',
  className = '',
  hideFallbackSpace = false,
}) => {
  const rawSig = (explicitSignatureUrl || '').trim() || findEmployeeSignatureUrl(signerName, staffList);
  const sigSrc = resolveSafeSignatureSrc(rawSig);
  const stampSrc = resolveSafeSignatureSrc(stampUrl);

  const alignCls =
    align === 'left'
      ? 'justify-start'
      : align === 'right'
      ? 'justify-end'
      : 'justify-center';

  if (!sigSrc && !stampSrc) {
    if (hideFallbackSpace) return null;
    return <div className={compact ? 'h-9' : 'h-14'} aria-hidden="true" />;
  }

  return (
    <div
      className={`relative flex items-center ${alignCls} ${compact ? 'h-10' : 'h-16'} my-1 select-none ${className}`}
    >
      {stampSrc && (
        <img
          src={stampSrc}
          alt="ត្រា"
          crossOrigin="anonymous"
          className={`${
            compact ? 'h-11 w-11' : 'h-16 w-16'
          } object-contain opacity-85 pointer-events-none mix-blend-multiply`}
        />
      )}
      {sigSrc && (
        <img
          src={sigSrc}
          alt={signerName ? `ហត្ថលេខា ${signerName}` : 'ហត្ថលេខា'}
          crossOrigin="anonymous"
          className={`${
            compact ? 'max-h-10 max-w-[115px]' : 'max-h-16 max-w-[165px]'
          } object-contain ${stampSrc ? '-ml-5 relative z-10' : ''} mix-blend-multiply`}
        />
      )}
    </div>
  );
};
