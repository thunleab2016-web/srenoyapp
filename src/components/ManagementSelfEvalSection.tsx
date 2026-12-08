import React, { useMemo, useRef, useState } from 'react';
import { Printer, RotateCcw, Save, Trash2, Eye, History } from 'lucide-react';
import type {
  Employee,
  ManagementSelfEvalScore,
  ManagementSelfEvaluation,
  OrgInfo,
  StaffMonthlySelfInspection,
  UserSession,
} from '../types';
import { apiDelete, apiPost } from '../utils/api';
import { exportObjectsToExcel, readExcelFileToObjects } from '../utils/export';
import { getKhmerFormattedDates, getTodayYMDLocal, KH_MONTHS, toKhmerNum } from '../utils/khmer';
import { MANAGEMENT_SELF_EVAL_ITEMS } from '../utils/managementSelfEval';
import { ExportActionBar } from './ExportActionBar';
import { KhmerDateInput } from './KhmerDateInput';
import { StaffSignatureBlock } from './StaffSignatureBlock';
import { useUi } from './UiFeedback';
import { confirmReplaceOnImport } from '../utils/exportClear';

interface ManagementSelfEvalSectionProps {
  user: UserSession;
  orgInfo: OrgInfo;
  parentOrgLine: string;
  items: ManagementSelfEvaluation[];
  staffList?: Employee[];
  staffSelfInspections?: StaffMonthlySelfInspection[];
  onReload: () => void;
  canImport?: boolean;
}

type ScoreMap = Record<number, { score: 'GOOD' | 'IMPROVE' | 'UNSET'; evidenceNote: string }>;

function createDefaultScoreMap(defaultScore: 'GOOD' | 'IMPROVE' | 'UNSET' = 'GOOD'): ScoreMap {
  const m: ScoreMap = {};
  MANAGEMENT_SELF_EVAL_ITEMS.forEach((it) => {
    m[it.index] = { score: defaultScore, evidenceNote: '' };
  });
  return m;
}

export const ManagementSelfEvalSection: React.FC<ManagementSelfEvalSectionProps> = ({
  user,
  orgInfo,
  parentOrgLine,
  items,
  staffList = [],
  staffSelfInspections = [],
  onReload,
  canImport = false,
}) => {
  const { notify, confirmAction } = useUi();
  const initialDt = useMemo(
    () => getKhmerFormattedDates(new Date(), orgInfo.placeShort),
    [orgInfo.placeShort]
  );

  const [evalId, setEvalId] = useState('');
  const [date, setDate] = useState(getTodayYMDLocal);
  const [periodLabel, setPeriodLabel] = useState('');
  const [evaluatorName, setEvaluatorName] = useState(user.nameKh || '');
  const [roleTitle, setRoleTitle] = useState('គណៈគ្រប់គ្រងសាលា');
  const [lunarDate, setLunarDate] = useState(initialDt.lunarLine);
  const [solarDate, setSolarDate] = useState(initialDt.solarLine);
  const [scoreMap, setScoreMap] = useState<ScoreMap>(() => createDefaultScoreMap('GOOD'));
  const [saving, setSaving] = useState(false);

  const previewRef = useRef<HTMLDivElement>(null);

  const totalScore = useMemo(
    () => Object.values(scoreMap).filter((v) => v.score === 'GOOD').length,
    [scoreMap]
  );

  const hasAnyScored = useMemo(
    () => Object.values(scoreMap).some((v) => v.score !== 'UNSET'),
    [scoreMap]
  );

  const onDateChange = (nextYmd: string) => {
    setDate(nextYmd);
    if (nextYmd) {
      const fmt = getKhmerFormattedDates(nextYmd, orgInfo.placeShort);
      setLunarDate(fmt.lunarLine);
      setSolarDate(fmt.solarLine);
    }
  };

  const resetForm = () => {
    const dt = getKhmerFormattedDates(new Date(), orgInfo.placeShort);
    setEvalId('');
    setDate(getTodayYMDLocal());
    setPeriodLabel('');
    setEvaluatorName(user.nameKh || '');
    setRoleTitle('គណៈគ្រប់គ្រងសាលា');
    setLunarDate(dt.lunarLine);
    setSolarDate(dt.solarLine);
    setScoreMap(createDefaultScoreMap('GOOD'));
  };

  const handleAutoFillFromOldSelfInspection = () => {
    // Prefer summarizing prior management self-eval + staff historical self-inspections
    const priorMgmt = items.find((it) => it.id !== evalId);
    const oldStaffRecords = [...(staffSelfInspections || [])].sort(
      (a, b) => Number(b.year) * 100 + Number(b.month) - (Number(a.year) * 100 + Number(a.month))
    );

    if (!priorMgmt && oldStaffRecords.length === 0) {
      notify('មិនទាន់មានទិន្នន័យចាស់ពីស្វ័យអធិការកិច្ចដើម្បីទាញបំពេញទេ!', 'warning');
      return;
    }

    const nextMap: ScoreMap = createDefaultScoreMap('GOOD');
    if (priorMgmt) {
      (priorMgmt.scores || []).forEach((s) => {
        if (nextMap[s.index]) {
          nextMap[s.index] = {
            score: s.score === 'IMPROVE' ? 'IMPROVE' : 'GOOD',
            evidenceNote: s.evidenceNote || '',
          };
        }
      });
    }

    if (oldStaffRecords.length > 0) {
      const latestRec = oldStaffRecords[0];
      const mLabel = KH_MONTHS[(latestRec.month || 1) - 1] || String(latestRec.month);
      const latestPeriod = `ខែ${mLabel} ${toKhmerNum(latestRec.year)}`;
      const samePeriodStaff = oldStaffRecords.filter(
        (r) => Number(r.month) === Number(latestRec.month) && Number(r.year) === Number(latestRec.year)
      );
      const supportReqCount = samePeriodStaff.filter((r) => r.needsInspectionSupport).length;
      const highlights = samePeriodStaff
        .map((r) => r.completedHighlights?.trim())
        .filter(Boolean)
        .slice(0, 3);
      const improvePlans = samePeriodStaff
        .map((r) => r.selfImprovementPlan?.trim())
        .filter(Boolean)
        .slice(0, 2);
      const avgPct =
        samePeriodStaff.length > 0
          ? Math.round(
              samePeriodStaff.reduce(
                (s, r) =>
                  s + (Number(r.maxScore) > 0 ? (Number(r.totalScore || 0) / Number(r.maxScore)) * 100 : 0),
                0
              ) / samePeriodStaff.length
            )
          : 0;

      if (!periodLabel.trim()) {
        setPeriodLabel(`ប្រចាំ${latestPeriod}`);
      }
      const staffNoteSummary = `ផ្អែកលើស្វ័យអធិការកិច្ចបុគ្គលិក ${latestPeriod} (${toKhmerNum(
        samePeriodStaff.length
      )} នាក់ · មធ្យម ${toKhmerNum(avgPct)}%)`;
      if (nextMap[4]) {
        nextMap[4].evidenceNote = [nextMap[4].evidenceNote, staffNoteSummary].filter(Boolean).join(' | ');
      }
      if (nextMap[5] && highlights.length > 0) {
        nextMap[5].evidenceNote = highlights.join(' · ');
      }
      if (nextMap[9] && improvePlans.length > 0) {
        nextMap[9].evidenceNote = improvePlans.join(' · ');
      }
      if (nextMap[11] && supportReqCount > 0) {
        nextMap[11].evidenceNote = `មានសំណើគាំទ្របច្ចេកទេស ${toKhmerNum(supportReqCount)} នាក់`;
      }
    }

    setScoreMap(nextMap);
    notify('បានទាញទិន្នន័យចាស់ពីស្វ័យអធិការកិច្ចមកបំពេញក្នុងប័ណ្ណស្វ័យវាយតម្លៃរួចរាល់! សូមពិនិត្យ និងចុចរក្សាទុក។', 'success');
  };

  const handleEdit = (rec: ManagementSelfEvaluation) => {
    setEvalId(rec.id);
    setDate(rec.date || getTodayYMDLocal());
    setPeriodLabel(rec.periodLabel || '');
    setEvaluatorName(rec.evaluatorName || '');
    setRoleTitle(rec.roleTitle || 'គណៈគ្រប់គ្រងសាលា');
    setLunarDate(rec.lunarDate || initialDt.lunarLine);
    setSolarDate(rec.solarDate || initialDt.solarLine);
    const nextMap = createDefaultScoreMap('UNSET');
    (rec.scores || []).forEach((s) => {
      if (nextMap[s.index]) {
        nextMap[s.index] = {
          score: s.score || 'UNSET',
          evidenceNote: s.evidenceNote || '',
        };
      }
    });
    setScoreMap(nextMap);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const scores: ManagementSelfEvalScore[] = MANAGEMENT_SELF_EVAL_ITEMS.map((it) => {
        const cur = scoreMap[it.index] || { score: 'UNSET', evidenceNote: '' };
        return {
          index: it.index,
          score: cur.score,
          evidenceNote: cur.evidenceNote.trim(),
        };
      });
      const res = await apiPost<{
        success: boolean;
        message: string;
        selfEvaluation?: ManagementSelfEvaluation;
      }>('/api/tech-inspect/self-evals', {
        id: evalId || undefined,
        date,
        periodLabel: periodLabel.trim(),
        evaluatorName: evaluatorName.trim(),
        roleTitle: roleTitle.trim() || 'គណៈគ្រប់គ្រងសាលា',
        lunarDate: lunarDate.trim(),
        solarDate: solarDate.trim(),
        scores,
        totalScore,
      });
      if (res.success) {
        if (res.selfEvaluation?.id) setEvalId(res.selfEvaluation.id);
        notify(res.message, 'success');
        onReload();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!(await confirmAction('តើអ្នកពិតជាចង់លុបប័ណ្ណស្វ័យវាយតម្លៃនេះមែនទេ?'))) return;
    const res = await apiDelete<{ success: boolean; message: string }>(
      `/api/tech-inspect/self-evals/${id}`
    );
    if (res.success) {
      if (evalId === id) resetForm();
      notify(res.message, 'info');
      onReload();
    }
  };

  const handleExportExcel = () => {
    const rows = MANAGEMENT_SELF_EVAL_ITEMS.map((it) => {
      const cur = scoreMap[it.index] || { score: 'UNSET', evidenceNote: '' };
      return {
        'ល.រ': it.khNo,
        ខ្លឹមសារ: it.content,
        'កែលម្អ (០)': cur.score === 'IMPROVE' ? '✓ (០)' : '',
        'ល្អ (១)': cur.score === 'GOOD' ? '✓ (១)' : '',
        ឯកសារភ័ស្តុតាង: [
          ...it.evidences.map((ev) => ev.text),
          cur.evidenceNote ? `បន្ថែម៖ ${cur.evidenceNote}` : '',
        ]
          .filter(Boolean)
          .join(' | '),
      };
    });
    rows.push({
      'ល.រ': '',
      ខ្លឹមសារ: 'សរុប',
      'កែលម្អ (០)': '',
      'ល្អ (១)': hasAnyScored ? `${totalScore} / 13 ពិន្ទុ` : '13 ពិន្ទុ',
      ឯកសារភ័ស្តុតាង: periodLabel || date,
    });
    exportObjectsToExcel(
      rows,
      'ManagementSelfEval',
      `ប័ណ្ណស្វ័យវាយតម្លៃគណៈគ្រប់គ្រង_${date || getTodayYMDLocal()}.xlsx`
    );
  };

  const handleImportExcel = async (file: File) => {
    try {
      const rows = await readExcelFileToObjects(file);
      if (!rows.length) {
        notify('ឯកសារ Excel មិនមានទិន្នន័យទេ!', 'warning');
        return;
      }
      const confirmed = await confirmReplaceOnImport(confirmAction, 'ប័ណ្ណស្វ័យវាយតម្លៃគណៈគ្រប់គ្រង');
      if (!confirmed) return;
      const khDigits = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
      const toNum = (val: string) => {
        const normalized = String(val || '').replace(/[០-៩]/g, (c) => {
          const i = khDigits.indexOf(c);
          return i >= 0 ? String(i) : c;
        });
        const parsed = parseInt(normalized.replace(/[^\d]/g, ''), 10);
        return Number.isFinite(parsed) ? parsed : 0;
      };

      const nextMap: ScoreMap = createDefaultScoreMap('UNSET');
      let updated = 0;

      rows.forEach((raw) => {
        const contentStr = String(raw['ខ្លឹមសារ'] || raw['content'] || '').trim();
        if (contentStr === 'សរុប') return;

        const idxVal = toNum(String(raw['ល.រ'] || raw['no'] || raw['index'] || ''));
        const item =
          MANAGEMENT_SELF_EVAL_ITEMS.find((it) => it.index === idxVal) ||
          MANAGEMENT_SELF_EVAL_ITEMS.find(
            (it) => contentStr && it.content.slice(0, 24) === contentStr.slice(0, 24)
          );
        if (!item) return;

        const impCell = String(raw['កែលម្អ (០)'] || raw['improve'] || '').trim();
        const goodCell = String(raw['ល្អ (១)'] || raw['good'] || '').trim();
        const evCell = String(raw['ឯកសារភ័ស្តុតាង'] || raw['evidenceNote'] || '').trim();

        let nextScore: 'GOOD' | 'IMPROVE' | 'UNSET' = 'UNSET';
        if (impCell && /✓|1|0|x|yes|កែលម្អ/i.test(impCell)) nextScore = 'IMPROVE';
        else if (goodCell && /✓|1|x|yes|ល្អ/i.test(goodCell)) nextScore = 'GOOD';

        let nextNote = '';
        const extraMatch = evCell.match(/បន្ថែម៖\s*(.+)$/);
        if (extraMatch?.[1]) {
          nextNote = extraMatch[1].trim();
        } else if (raw['កំណត់សម្គាល់'] || raw['evidenceNote']) {
          nextNote = String(raw['កំណត់សម្គាល់'] || raw['evidenceNote'] || '').trim();
        }

        nextMap[item.index] = {
          score: nextScore,
          evidenceNote: nextNote || nextMap[item.index]?.evidenceNote || '',
        };
        updated++;
      });

      if (updated === 0) {
        notify('រកមិនឃើញជួរទិន្នន័យប័ណ្ណស្វ័យវាយតម្លៃ (១–១៣) ក្នុងឯកសារ Excel ទេ!', 'warning');
        return;
      }

      setScoreMap(nextMap);
      notify(`បាននាំចូលពិន្ទុស្វ័យវាយតម្លៃចំនួន ${toKhmerNum(updated)} ចំណុចពី Excel រួចរាល់! សូមចុចរក្សាទុក។`, 'success');
    } catch (err: any) {
      notify(err?.message || 'មិនអាចអានឯកសារ Excel បានទេ!', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSave}
        className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
          <div>
            <h3 className="font-bold text-sm text-slate-900">
              ប័ណ្ណស្វ័យវាយតម្លៃការងារអធិការកិច្ចអចិន្ត្រៃយ៍សម្រាប់គណៈគ្រប់គ្រងសាលារៀន
            </h3>
            <p className="text-[11px] text-slate-500">
              ចំនួន ១៣ ចំណុច (ពិន្ទុអតិបរមា ១៣ ពិន្ទុ) • ទម្រង់ A4 ផ្ដេក (Landscape)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleAutoFillFromOldSelfInspection}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-50 border border-sky-300 text-sky-800 hover:bg-sky-100 font-bold whitespace-nowrap shrink-0"
              title="ទាញពិន្ទុ និងភ័ស្តុតាងពីស្វ័យអធិការកិច្ចចាស់"
            >
              <History className="w-3.5 h-3.5" />
              <span>ទាញទិន្នន័យចាស់ស្វ័យអធិការកិច្ច</span>
            </button>
            <button
              type="button"
              onClick={() => setScoreMap(createDefaultScoreMap('GOOD'))}
              className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 font-semibold whitespace-nowrap shrink-0"
            >
              កំណត់ «ល្អ (១)» ទាំងអស់
            </button>
            <button
              type="button"
              onClick={() => setScoreMap(createDefaultScoreMap('UNSET'))}
              className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 font-semibold whitespace-nowrap shrink-0"
            >
              សម្អាតពិន្ទុ (ទម្រង់ទទេ)
            </button>
            <div className="px-3 py-1.5 rounded-lg bg-emerald-100 text-emerald-900 font-extrabold border border-emerald-300 tabular-nums whitespace-nowrap shrink-0">
              ពិន្ទុសរុប៖ {toKhmerNum(totalScore)} / ១៣ ពិន្ទុ
            </div>
          </div>
        </div>

        {/* Metadata Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <div>
            <KhmerDateInput
              dateLabel="កាលបរិច្ឆេទ"
              dateValue={date}
              lunarValue={lunarDate}
              solarValue={solarDate}
              showLunarAndSolarInputs={false}
              onChange={(next) => onDateChange(next.date)}
              placeShort={orgInfo.placeShort}
              compact
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">ដំណាក់កាល / ប្រចាំ</label>
            <input
              type="text"
              value={periodLabel}
              onChange={(e) => setPeriodLabel(e.target.value)}
              placeholder="ឧ. ឆមាសទី១ / ខែវិច្ឆិកា ២០២៦"
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">អ្នកវាយតម្លៃ</label>
            <input
              type="text"
              value={evaluatorName}
              onChange={(e) => setEvaluatorName(e.target.value)}
              placeholder="ឈ្មោះ..."
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">តួនាទីហត្ថលេខា</label>
            <input
              type="text"
              value={roleTitle}
              onChange={(e) => setRoleTitle(e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">ថ្ងៃចន្ទគតិ / ព.ស.</label>
            <input
              type="text"
              value={lunarDate}
              onChange={(e) => setLunarDate(e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">ថ្ងៃសុរិយគតិ</label>
            <input
              type="text"
              value={solarDate}
              onChange={(e) => setSolarDate(e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
            />
          </div>
        </div>

        {/* Interactive 13-Criteria Table */}
        <div className="overflow-x-auto rounded-xl border border-slate-300 bg-white">
          <table className="official-table text-xs">
            <thead>
              <tr>
                <th className="w-12">ល.រ</th>
                <th>ខ្លឹមសារ</th>
                <th className="w-24">
                  កែលម្អ
                  <br />
                  (០)
                </th>
                <th className="w-24">
                  ល្អ
                  <br />
                  (១)
                </th>
                <th className="w-80">ឯកសារភ័ស្តុតាង</th>
              </tr>
            </thead>
            <tbody>
              {MANAGEMENT_SELF_EVAL_ITEMS.map((item) => {
                const cur = scoreMap[item.index] || { score: 'UNSET', evidenceNote: '' };
                return (
                  <tr key={item.index}>
                    <td className="text-center font-bold">{item.khNo}</td>
                    <td className={item.justify ? 'text-justify' : ''}>
                      {item.contentBoldPrefix ? (
                        <>
                          <strong>{item.contentBoldPrefix}</strong>
                          {item.contentRest}
                        </>
                      ) : (
                        item.content
                      )}
                    </td>
                    <td className="text-center">
                      <button
                        type="button"
                        onClick={() =>
                          setScoreMap((prev) => ({
                            ...prev,
                            [item.index]: {
                              ...cur,
                              score: cur.score === 'IMPROVE' ? 'UNSET' : 'IMPROVE',
                            },
                          }))
                        }
                        className={`w-8 h-7 rounded-md border font-bold text-xs transition-colors ${
                          cur.score === 'IMPROVE'
                            ? 'bg-amber-500 border-amber-600 text-white'
                            : 'bg-white border-slate-300 text-slate-500 hover:bg-amber-50'
                        }`}
                        title="ចុចដើម្បីជ្រើស កែលម្អ (០)"
                      >
                        {cur.score === 'IMPROVE' ? '✓' : '០'}
                      </button>
                    </td>
                    <td className="text-center">
                      <button
                        type="button"
                        onClick={() =>
                          setScoreMap((prev) => ({
                            ...prev,
                            [item.index]: {
                              ...cur,
                              score: cur.score === 'GOOD' ? 'UNSET' : 'GOOD',
                            },
                          }))
                        }
                        className={`w-8 h-7 rounded-md border font-bold text-xs transition-colors ${
                          cur.score === 'GOOD'
                            ? 'bg-emerald-600 border-emerald-700 text-white'
                            : 'bg-white border-slate-300 text-slate-500 hover:bg-emerald-50'
                        }`}
                        title="ចុចដើម្បីជ្រើស ល្អ (១)"
                      >
                        {cur.score === 'GOOD' ? '✓' : '១'}
                      </button>
                    </td>
                    <td className="space-y-1.5">
                      <div className="space-y-0.5 text-[11px] text-slate-700">
                        {item.evidences.map((ev, eIdx) => (
                          <p key={eIdx}>
                            {ev.boldPrefix ? (
                              <>
                                <strong>{ev.boldPrefix}</strong>
                                {ev.rest}
                              </>
                            ) : (
                              ev.text
                            )}
                          </p>
                        ))}
                      </div>
                      <input
                        type="text"
                        value={cur.evidenceNote}
                        onChange={(e) =>
                          setScoreMap((prev) => ({
                            ...prev,
                            [item.index]: { ...cur, evidenceNote: e.target.value },
                          }))
                        }
                        placeholder="កំណត់សម្គាល់ភ័ស្តុតាងបន្ថែម (បើមាន)..."
                        className="w-full px-2 py-1 rounded border border-slate-200 text-[11px] bg-slate-50/60"
                      />
                    </td>
                  </tr>
                );
              })}
              <tr className="bg-slate-100 font-bold">
                <td colSpan={3} className="text-right pr-3">
                  សរុប
                </td>
                <td className="text-center tabular-nums text-emerald-800">
                  {hasAnyScored ? toKhmerNum(totalScore) : ''}
                </td>
                <td className="tabular-nums">
                  {hasAnyScored ? `${toKhmerNum(totalScore)} / ` : ''}១៣ ពិន្ទុ
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white px-4 py-2 rounded-xl font-bold"
            >
              <Save className="w-4 h-4" />
              <span>
                {saving
                  ? 'កំពុងរក្សាទុក...'
                  : evalId
                  ? 'កែប្រែប័ណ្ណស្វ័យវាយតម្លៃ'
                  : 'រក្សាទុកប័ណ្ណស្វ័យវាយតម្លៃ'}
              </span>
            </button>
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1.5 bg-slate-200 hover:bg-slate-300 text-slate-800 px-3.5 py-2 rounded-xl font-semibold"
            >
              <RotateCcw className="w-4 h-4" />
              <span>ថ្មី</span>
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ExportActionBar
              onExportExcel={handleExportExcel}
              showImport={canImport}
              onImportExcelFile={handleImportExcel}
              printRef={previewRef}
              fileName={`ប័ណ្ណស្វ័យវាយតម្លៃគណៈគ្រប់គ្រង_${date || getTodayYMDLocal()}`}
              orientation="landscape"
              shareTitle="ប័ណ្ណស្វ័យវាយតម្លៃការងារអធិការកិច្ចអចិន្ត្រៃយ៍សម្រាប់គណៈគ្រប់គ្រងសាលារៀន"
              shareText={`ពិន្ទុសរុប ${toKhmerNum(totalScore)} / ១៣ ពិន្ទុ`}
              clearModuleKey="tech_inspect_self_eval"
              clearModuleLabel="ប័ណ្ណស្វ័យវាយតម្លៃគណៈគ្រប់គ្រង"
              userForClear={user}
              clearAuth={{
                isAdmin: user.isAdmin,
                canTechInspect: user.canTechInspect,
                canInspect: user.canInspect,
                canManage: canImport,
              }}
              canClearOnExport={canImport}
              onAfterClear={() => {
                resetForm();
                onReload();
              }}
            />
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 bg-slate-700 hover:bg-slate-800 text-white px-3.5 py-2 rounded-xl font-bold"
            >
              <Printer className="w-4 h-4" />
              <span>បោះពុម្ព (A4 ផ្ដេក)</span>
            </button>
          </div>
        </div>
      </form>

      {/* Saved Cards Table */}
      <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-100 border-b border-slate-200">
            <tr>
              <th className="p-2.5 text-center w-12">ល.រ</th>
              <th className="p-2.5">កាលបរិច្ឆេទ</th>
              <th className="p-2.5">ដំណាក់កាល / ប្រចាំ</th>
              <th className="p-2.5">អ្នកវាយតម្លៃ</th>
              <th className="p-2.5 text-center">ពិន្ទុ (/១៣)</th>
              <th className="p-2.5 text-center w-36">សកម្មភាព</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-4 text-center text-slate-400">
                  មិនទាន់មានប័ណ្ណស្វ័យវាយតម្លៃគណៈគ្រប់គ្រងនៅឡើយទេ
                </td>
              </tr>
            ) : (
              items.map((rec, idx) => (
                <tr key={rec.id} className="hover:bg-slate-50">
                  <td className="p-2.5 text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                  <td className="p-2.5 font-mono-num">{rec.date || '-'}</td>
                  <td className="p-2.5 font-semibold">{rec.periodLabel || '-'}</td>
                  <td className="p-2.5">{rec.evaluatorName || rec.roleTitle || '-'}</td>
                  <td className="p-2.5 text-center font-bold text-emerald-700 tabular-nums">
                    {toKhmerNum(rec.totalScore)} / ១៣
                  </td>
                  <td className="p-2.5 text-center space-x-1">
                    <button
                      type="button"
                      onClick={() => handleEdit(rec)}
                      className="inline-flex items-center gap-1 bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1 rounded text-[11px] font-semibold"
                    >
                      <Eye className="w-3 h-3" />
                      <span>មើល/កែ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(rec.id)}
                      className="inline-flex items-center gap-1 bg-red-500 hover:bg-red-600 text-white px-2 py-1 rounded text-[11px] font-semibold"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>លុប</span>
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Live Official A4 Landscape Preview matching attached HTML */}
      <div className="space-y-1.5">
        <p className="text-xs font-bold text-slate-700">
          📄 ទម្រង់មើលមុនបោះពុម្ព A4 ផ្ដេក (Preview)
        </p>
        <div
          ref={previewRef}
          className="print-target bg-white border border-slate-300 rounded-xl p-5 md:p-7 overflow-x-auto"
          style={{
            backgroundColor: '#ffffff',
            color: '#000000',
            fontFamily: "'Khmer OS Siemreap', 'Siemreap', sans-serif",
            fontSize: '11pt',
            lineHeight: 1.5,
          }}
        >
          {/* National Motto */}
          <div
            className="font-muol"
            style={{
              textAlign: 'center',
              fontSize: '11pt',
              lineHeight: 1.7,
              marginBottom: '6px',
              color: '#000000',
            }}
          >
            <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
            <div>ជាតិ &nbsp;សាសនា ព្រះមហាក្សត្រ</div>
          </div>

          {/* Organization Details */}
          <div
            className="font-muol"
            style={{
              fontSize: '10.5pt',
              lineHeight: 1.75,
              marginBottom: '8px',
              color: '#000000',
            }}
          >
            <div>មន្ទីរអប់រំ យុវជន និងកីឡា {orgInfo.province || '…………………'}</div>
            <div>{parentOrgLine || 'ការិយាល័យអប់រំ យុវជននិងកីឡា ………………..'}</div>
            <div>{orgInfo.orgName || 'សាលា ……………………….'}</div>
          </div>

          {/* Document Title */}
          <div
            className="font-muol"
            style={{
              textAlign: 'center',
              fontSize: '11.5pt',
              lineHeight: 1.7,
              marginBottom: periodLabel ? '4px' : '12px',
              color: '#000000',
            }}
          >
            ប័ណ្ណស្វ័យវាយតម្លៃការងារអធិការកិច្ចអចិន្ត្រៃយ៍សម្រាប់គណៈគ្រប់គ្រងសាលារៀន
          </div>
          {periodLabel && (
            <div
              style={{
                textAlign: 'center',
                fontWeight: 700,
                fontSize: '10.5pt',
                marginBottom: '10px',
                color: '#000000',
              }}
            >
              {periodLabel}
            </div>
          )}

          {/* Evaluation Table */}
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              tableLayout: 'fixed',
              fontFamily: "'Khmer OS Siemreap', 'Siemreap', sans-serif",
              fontSize: '10.5pt',
              color: '#000000',
              backgroundColor: '#ffffff',
            }}
          >
            <colgroup>
              <col style={{ width: '7.41%' }} />
              <col style={{ width: '52.81%' }} />
              <col style={{ width: '6.46%' }} />
              <col style={{ width: '5.91%' }} />
              <col style={{ width: '27.41%' }} />
            </colgroup>
            <thead>
              <tr>
                <th
                  className="font-muol"
                  style={{
                    border: '1px solid #000000',
                    padding: '8px 6px',
                    textAlign: 'center',
                    verticalAlign: 'middle',
                    fontWeight: 'normal',
                    fontSize: '11pt',
                    backgroundColor: '#ffffff',
                    color: '#000000',
                  }}
                >
                  ល.រ
                </th>
                <th
                  className="font-muol"
                  style={{
                    border: '1px solid #000000',
                    padding: '8px 6px',
                    textAlign: 'center',
                    verticalAlign: 'middle',
                    fontWeight: 'normal',
                    fontSize: '11pt',
                    backgroundColor: '#ffffff',
                    color: '#000000',
                  }}
                >
                  ខ្លឹមសារ
                </th>
                <th
                  className="font-muol"
                  style={{
                    border: '1px solid #000000',
                    padding: '8px 4px',
                    textAlign: 'center',
                    verticalAlign: 'middle',
                    fontWeight: 'normal',
                    fontSize: '10pt',
                    lineHeight: 1.5,
                    backgroundColor: '#ffffff',
                    color: '#000000',
                  }}
                >
                  កែលម្អ
                  <br />
                  (០)
                </th>
                <th
                  className="font-muol"
                  style={{
                    border: '1px solid #000000',
                    padding: '8px 4px',
                    textAlign: 'center',
                    verticalAlign: 'middle',
                    fontWeight: 'normal',
                    fontSize: '10pt',
                    lineHeight: 1.5,
                    backgroundColor: '#ffffff',
                    color: '#000000',
                  }}
                >
                  ល្អ
                  <br />
                  (១)
                </th>
                <th
                  className="font-muol"
                  style={{
                    border: '1px solid #000000',
                    padding: '8px 6px',
                    textAlign: 'center',
                    verticalAlign: 'middle',
                    fontWeight: 'normal',
                    fontSize: '11pt',
                    backgroundColor: '#ffffff',
                    color: '#000000',
                  }}
                >
                  ឯកសារភ័ស្តុតាង
                </th>
              </tr>
            </thead>
            <tbody>
              {MANAGEMENT_SELF_EVAL_ITEMS.map((item) => {
                const cur = scoreMap[item.index] || { score: 'UNSET', evidenceNote: '' };
                return (
                  <tr key={item.index} style={{ pageBreakInside: 'avoid' }}>
                    <td
                      style={{
                        border: '1px solid #000000',
                        padding: '6px 8px',
                        textAlign: 'center',
                        verticalAlign: 'middle',
                      }}
                    >
                      {item.khNo}
                    </td>
                    <td
                      style={{
                        border: '1px solid #000000',
                        padding: '6px 8px',
                        verticalAlign: 'top',
                        textAlign: item.justify ? 'justify' : 'left',
                      }}
                    >
                      {item.contentBoldPrefix ? (
                        <>
                          <strong>{item.contentBoldPrefix}</strong>
                          {item.contentRest}
                        </>
                      ) : (
                        item.content
                      )}
                    </td>
                    <td
                      style={{
                        border: '1px solid #000000',
                        padding: '6px 8px',
                        textAlign: 'center',
                        verticalAlign: 'middle',
                        fontWeight: 700,
                      }}
                    >
                      {cur.score === 'IMPROVE' ? '✓' : ''}
                    </td>
                    <td
                      style={{
                        border: '1px solid #000000',
                        padding: '6px 8px',
                        textAlign: 'center',
                        verticalAlign: 'middle',
                        fontWeight: 700,
                      }}
                    >
                      {cur.score === 'GOOD' ? '✓' : ''}
                    </td>
                    <td
                      style={{
                        border: '1px solid #000000',
                        padding: '6px 8px',
                        verticalAlign: 'top',
                      }}
                    >
                      {item.evidences.map((ev, eIdx) => (
                        <p
                          key={eIdx}
                          style={{
                            margin:
                              eIdx === item.evidences.length - 1 && !cur.evidenceNote
                                ? '0'
                                : '0 0 6px 0',
                          }}
                        >
                          {ev.boldPrefix ? (
                            <>
                              <strong>{ev.boldPrefix}</strong>
                              {ev.rest}
                            </>
                          ) : (
                            ev.text
                          )}
                        </p>
                      ))}
                      {cur.evidenceNote && (
                        <p style={{ margin: 0, fontStyle: 'italic' }}>* {cur.evidenceNote}</p>
                      )}
                    </td>
                  </tr>
                );
              })}
              <tr>
                <td
                  colSpan={3}
                  className="font-muol"
                  style={{
                    border: '1px solid #000000',
                    padding: '8px 12px',
                    textAlign: 'right',
                    verticalAlign: 'middle',
                    fontSize: '11pt',
                  }}
                >
                  សរុប
                </td>
                <td
                  className="tabular-nums"
                  style={{
                    border: '1px solid #000000',
                    padding: '8px 6px',
                    textAlign: 'center',
                    verticalAlign: 'middle',
                    fontWeight: 700,
                  }}
                >
                  {hasAnyScored ? toKhmerNum(totalScore) : ''}
                </td>
                <td
                  className="tabular-nums"
                  style={{
                    border: '1px solid #000000',
                    padding: '8px 10px',
                    verticalAlign: 'middle',
                    fontWeight: 700,
                  }}
                >
                  {hasAnyScored ? `${toKhmerNum(totalScore)} / ` : ''}១៣ ពិន្ទុ
                </td>
              </tr>
            </tbody>
          </table>

          {/* Footer Date & Signature */}
          <div
            style={{
              marginTop: '22px',
              display: 'flex',
              justifyContent: 'flex-end',
              pageBreakInside: 'avoid',
            }}
          >
            <div
              style={{
                textAlign: 'center',
                fontSize: '10.5pt',
                lineHeight: 1.9,
                minWidth: '48%',
              }}
            >
              <div>
                {lunarDate ||
                  'ថ្ងៃ....................................ខែ...............ឆ្នាំ............................ព.ស. ២៥៦.......'}
              </div>
              <div>
                {solarDate || '...............ថ្ងៃទី..........ខែ...........ឆ្នាំ២០២.......'}
              </div>
              <div style={{ marginTop: '10px' }}>
                <div style={{ fontWeight: 700 }}>{roleTitle || 'គណៈគ្រប់គ្រងសាលា'}</div>
                <StaffSignatureBlock
                  signerName={evaluatorName || ''}
                  staffList={staffList}
                  compact
                  align="center"
                />
                {evaluatorName && <div style={{ fontWeight: 700 }}>{evaluatorName}</div>}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
