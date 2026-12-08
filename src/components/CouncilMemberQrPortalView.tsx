import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, FileText, ShieldCheck, Users } from 'lucide-react';
import type { OrgInfo, YouthCouncilBranch } from '../types';
import { apiGet } from '../utils/api';
import { toKhmerAcademicYear } from '../utils/academicYear';
import {
  MOEYS_COUNCIL_SECTORS,
  getBranchLabel,
  getSectorFullName,
} from './youthCouncilDefaults';

interface PublicCouncilMemberPayload {
  success: boolean;
  message?: string;
  orgInfo?: OrgInfo | null;
  academicYear?: string;
  member?: {
    id: string;
    memberCode: string;
    fullName: string;
    gender: string;
    className: string;
    branch: YouthCouncilBranch;
    role: string;
    sectorId: number;
    photo?: string;
    status: string;
    academicYear: string;
  };
  directive?: {
    docNumber: string;
    title: string;
    solarDate: string;
    signTitle: string;
    signName: string;
  } | null;
}

interface CouncilMemberQrPortalViewProps {
  memberCode: string;
  defaultOrgInfo: OrgInfo;
  canReturnToApp: boolean;
  onExit: () => void;
}

export function CouncilMemberQrPortalView({
  memberCode,
  defaultOrgInfo,
  canReturnToApp,
  onExit,
}: CouncilMemberQrPortalViewProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState<PublicCouncilMemberPayload | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    apiGet<PublicCouncilMemberPayload>(
      `/api/public/council-member/${encodeURIComponent(memberCode)}`
    )
      .then((res) => {
        if (cancelled) return;
        if (res.success && res.member) {
          setData(res);
        } else {
          setError(res.message || 'រកមិនឃើញព័ត៌មានសមាជិកក្រុមប្រឹក្សាក្នុងប្រព័ន្ធទេ។');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'មិនអាចតភ្ជាប់ទៅប្រព័ន្ធផ្ទៀងផ្ទាត់បានទេ។');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [memberCode]);

  const org = data?.orgInfo || defaultOrgInfo;
  const member = data?.member;
  const directive = data?.directive;
  const sectorObj = member?.sectorId
    ? MOEYS_COUNCIL_SECTORS.find((s) => s.id === member.sectorId)
    : null;

  const accentBg =
    member?.branch === 'ADVISORY'
      ? 'bg-slate-900'
      : member?.branch === 'YOUTH'
        ? 'bg-blue-900'
        : 'bg-teal-800';

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 py-6 px-3 sm:px-6 flex flex-col items-center">
      <div className="w-full max-w-lg">
        {canReturnToApp && (
          <div className="mb-3">
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:text-blue-700 whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" />
              ត្រឡប់ទៅប្រព័ន្ធគ្រប់គ្រង
            </button>
          </div>
        )}

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm">
          {/* Institutional Header */}
          <div className={`${accentBg} text-white px-5 py-5 text-center`}>
            <p className="text-xs opacity-90">{org.parentOrg} {org.district}</p>
            <h1 className="font-moul text-base mt-1 leading-relaxed">{org.orgName}</h1>
            <p className="text-xs font-medium mt-1.5 opacity-95">
              ប្រព័ន្ធផ្ទៀងផ្ទាត់ផ្លាកឈ្មោះសមាជិកក្រុមប្រឹក្សាកុមារ-យុវជន
            </p>
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">
              កំពុងផ្ទៀងផ្ទាត់លេខសម្គាល់សមាជិក...
            </div>
          ) : error || !member ? (
            <div className="p-8 text-center">
              <p className="text-sm font-semibold text-red-600">{error}</p>
              <p className="text-xs text-slate-500 mt-1 font-mono">Code: {memberCode}</p>
            </div>
          ) : (
            <div className="p-5 sm:p-6 space-y-5">
              {/* Verification Line */}
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                  <ShieldCheck className="w-4 h-4" />
                  បញ្ជាក់សមាជិកភាពផ្លូវការ ({member.status})
                </span>
                <span className="font-mono font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                  {member.memberCode}
                </span>
              </div>

              {/* Member Identity */}
              <div className="flex items-start gap-4">
                <div className="w-20 h-24 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 shrink-0 flex items-center justify-center">
                  {member.photo ? (
                    <img
                      src={member.photo}
                      alt={member.fullName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-xl font-bold text-slate-500">
                      {member.fullName.slice(0, 2)}
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white leading-snug">
                    {member.fullName}
                  </h2>
                  <p className="text-sm font-semibold text-blue-800 dark:text-blue-400 mt-0.5">
                    {member.role}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                    {getBranchLabel(member.branch)}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    ភេទ៖ <span className="font-medium text-slate-800 dark:text-slate-200">{member.gender || '-'}</span>
                    <span className="mx-1.5">·</span>
                    ថ្នាក់/មុខងារ៖{' '}
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {member.className || '-'}
                    </span>
                  </p>
                </div>
              </div>

              {/* Role & Sector Details */}
              <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2.5 text-sm">
                <div className="flex items-start gap-2.5">
                  <Users className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs text-slate-500">ផ្នែកជំនាញទទួលបន្ទុក</div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {getSectorFullName(member.sectorId)}
                    </div>
                    {sectorObj && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                        {sectorObj.duties}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                  <span>ឆ្នាំសិក្សាអាណត្តិ</span>
                  <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                    {toKhmerAcademicYear(member.academicYear)}
                  </span>
                </div>
              </div>

              {/* Linked Appointment Directive */}
              {directive && (
                <div className="border-t border-slate-200 dark:border-slate-800 pt-4 text-xs space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                    <FileText className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                    លិខិតបង្គាប់ការយោង៖ {directive.docNumber}
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                    {directive.title}
                  </p>
                  <p className="text-slate-500">
                    ចុះហត្ថលេខាដោយ {directive.signTitle} {directive.signName} · {directive.solarDate}
                  </p>
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                ទិន្នន័យផ្ទៀងផ្ទាត់ផ្ទាល់ពីប្រព័ន្ធគ្រប់គ្រង {org.orgName}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
