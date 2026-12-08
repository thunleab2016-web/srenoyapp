import React from 'react';
import { LETTER_GRADES } from '../utils/homeroomGrading';
import type { ReportTier, SubjectAllMatrixRow } from '../utils/homeroomReportSummary';
import { toKhmerNum } from '../utils/khmer';

interface HomeroomSubjectMatrixTableProps {
  rows: SubjectAllMatrixRow[];
  subjectNames: string[];
  emptyMessage?: string;
}

function getTierStyles(tier: ReportTier): { row: string; sticky: string } {
  if (tier === 'grand') {
    return {
      row: 'bg-indigo-100 font-bold text-indigo-950',
      sticky: 'bg-indigo-100 font-bold text-indigo-950',
    };
  }
  if (tier === 'level79') {
    return {
      row: 'bg-emerald-50 font-bold text-emerald-950',
      sticky: 'bg-emerald-50 font-bold text-emerald-950',
    };
  }
  if (tier === 'level1012') {
    return {
      row: 'bg-sky-50 font-bold text-sky-950',
      sticky: 'bg-sky-50 font-bold text-sky-950',
    };
  }
  if (tier === 'grade') {
    return {
      row: 'bg-slate-100 font-bold text-slate-900',
      sticky: 'bg-slate-100 font-bold text-slate-900',
    };
  }
  return {
    row: 'bg-white',
    sticky: 'bg-white',
  };
}

function renderCellCount(t: number, f: number, isSummaryRow: boolean, isTotalCol = false) {
  if (t === 0 && !isSummaryRow) {
    return <span className="text-slate-300">០</span>;
  }
  return (
    <div className="leading-tight">
      <div className={isTotalCol ? 'font-bold text-slate-900' : 'font-semibold text-slate-900'}>
        {toKhmerNum(t)}
      </div>
      <div className="text-[9px] text-rose-600 font-normal">(ស:{toKhmerNum(f)})</div>
    </div>
  );
}

export const HomeroomSubjectMatrixTable: React.FC<HomeroomSubjectMatrixTableProps> = ({
  rows,
  subjectNames,
  emptyMessage = 'មិនទាន់មានទិន្នន័យនិទ្ទេសមុខវិជ្ជា ABCDEF ទេ',
}) => {
  if (subjectNames.length === 0 || rows.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 py-6 text-center text-xs text-slate-400">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="text-[10px] text-slate-500 flex flex-wrap items-center justify-between gap-2">
        <span>
          ជួរឈរ៖ ថ្នាក់ទី និងសរុបតាមកម្រិត • ជួរដេក៖ មុខវិជ្ជាទាំងអស់ ({toKhmerNum(subjectNames.length)} មុខវិជ្ជា) តាមនិទ្ទេស ABCDEF
        </span>
        <span>លេខខាងលើ = សរុប • (ស:...) = ស្រី</span>
      </div>
      <div className="overflow-x-auto border border-slate-200 rounded-lg">
        <table className="official-table text-[11px] w-full border-collapse">
          <thead>
            <tr>
              <th
                rowSpan={2}
                className="min-w-[165px] sticky left-0 z-20 bg-slate-100 text-slate-950 font-bold text-left px-2"
              >
                ថ្នាក់ / កម្រិត
              </th>
              {subjectNames.map((subj, idx) => (
                <th
                  key={subj}
                  colSpan={7}
                  className={`whitespace-nowrap px-2 py-1.5 border-l-2 border-slate-400 font-bold ${
                    idx % 2 === 0
                      ? 'bg-indigo-50 text-indigo-950'
                      : 'bg-emerald-50 text-emerald-950'
                  }`}
                >
                  {subj}
                </th>
              ))}
            </tr>
            <tr>
              {subjectNames.map((subj, idx) => {
                const subTint = idx % 2 === 0 ? 'bg-indigo-50/50' : 'bg-emerald-50/50';
                return (
                  <React.Fragment key={`${subj}-sub`}>
                    <th className={`border-l-2 border-slate-400 text-[10px] min-w-[38px] px-1 ${subTint}`}>
                      សរុប
                    </th>
                    {LETTER_GRADES.map((g) => (
                      <th key={`${subj}-${g}`} className={`text-[10px] min-w-[34px] px-1 ${subTint}`}>
                        {g}
                      </th>
                    ))}
                  </React.Fragment>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const st = getTierStyles(row.tier);
              const isSummaryRow = row.tier !== 'class';
              return (
                <tr key={row.key} className={st.row}>
                  <td
                    className={`sticky left-0 z-10 whitespace-nowrap font-bold px-2 py-1.5 border-r border-slate-300 ${st.sticky}`}
                  >
                    {row.label}
                  </td>
                  {subjectNames.map((subj) => {
                    const b = row.bySubject[subj];
                    const total = b?.totalStudents || 0;
                    const female = b?.femaleStudents || 0;
                    return (
                      <React.Fragment key={`${row.key}-${subj}`}>
                        <td
                          className={`text-center tabular-nums px-1 py-1 border-l-2 border-slate-400 ${
                            row.tier === 'class' ? 'bg-slate-50/50' : ''
                          }`}
                        >
                          {renderCellCount(total, female, isSummaryRow, true)}
                        </td>
                        {LETTER_GRADES.map((g) => {
                          const c = b?.counts?.[g] || { t: 0, f: 0 };
                          return (
                            <td
                              key={`${row.key}-${subj}-${g}`}
                              className="text-center tabular-nums px-1 py-1"
                            >
                              {renderCellCount(c.t, c.f, isSummaryRow, false)}
                            </td>
                          );
                        })}
                      </React.Fragment>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
