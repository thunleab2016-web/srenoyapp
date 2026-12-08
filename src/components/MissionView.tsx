import React, { useMemo, useRef, useState } from 'react';
import { Edit2, FileSpreadsheet, FileText, Plane, Plus, Save, Trash2, X } from 'lucide-react';
import type { Employee, MissionRecord, OrgInfo, UserSession } from '../types';
import { apiDelete, apiPost } from '../utils/api';
import { exportElementToPdf, exportObjectsToExcel, readExcelFileToObjects } from '../utils/export';
import { SESSION_OPTIONS, getKhmerFormattedDates, getTodayYMDLocal, toKhmerNum } from '../utils/khmer';
import { useUi } from './UiFeedback';
import { ExportActionBar } from './ExportActionBar';
import { usePersistedDraft } from '../utils/persistentDraftStore';
import { confirmReplaceOnImport } from '../utils/exportClear';
import { canRequestOnBehalfOfStaff } from '../utils/workspaceNavigation';
import { StaffSignatureBlock } from './StaffSignatureBlock';

interface MissionViewProps {
  user: UserSession;
  orgInfo?: OrgInfo;
  staffList: Employee[];
  missions: MissionRecord[];
  onChanged: () => void;
}

export function MissionView({ user, orgInfo, staffList, missions, onChanged }: MissionViewProps) {
  const { notify, confirmAction } = useUi();
  const canProxyStaff = canRequestOnBehalfOfStaff(user);
  const [editingId, setEditingId] = useState<string | null>(null);
  const { draft, setDraft, updateField, clearDraft } = usePersistedDraft<{
    employee: string;
    missionName: string;
    location: string;
    refLetter: string;
    fromDate: string;
    toDate: string;
    sessionPeriod: 'ពេលព្រឹក' | 'ពេលរសៀល' | 'ពេញមួយថ្ងៃ';
    note: string;
  }>(
    `mission:${user.nameKh}`,
    () => ({
      employee: user.nameKh === 'Admin' && staffList[0] ? staffList[0].nameKh : user.nameKh,
      missionName: '',
      location: '',
      refLetter: '',
      fromDate: getTodayYMDLocal(),
      toDate: getTodayYMDLocal(),
      sessionPeriod: 'ពេញមួយថ្ងៃ',
      note: '',
    }),
    { enabled: editingId === null }
  );

  const employee =
    draft.employee || (user.nameKh === 'Admin' && staffList[0] ? staffList[0].nameKh : user.nameKh);
  const missionName = draft.missionName;
  const location = draft.location;
  const refLetter = draft.refLetter;
  const fromDate = draft.fromDate;
  const toDate = draft.toDate;
  const sessionPeriod = draft.sessionPeriod;
  const note = draft.note;

  const setEmployee = (val: string) => updateField('employee', val);
  const setMissionName = (val: string) => updateField('missionName', val);
  const setLocation = (val: string) => updateField('location', val);
  const setRefLetter = (val: string) => updateField('refLetter', val);
  const setFromDate = (val: string) => updateField('fromDate', val);
  const setToDate = (val: string) => updateField('toDate', val);
  const setSessionPeriod = (val: 'ពេលព្រឹក' | 'ពេលរសៀល' | 'ពេញមួយថ្ងៃ') =>
    updateField('sessionPeriod', val);
  const setNote = (val: string) => updateField('note', val);
  const [submitting, setSubmitting] = useState(false);

  const printRef = useRef<HTMLDivElement>(null);
  const isSameDay = Boolean(fromDate && toDate && fromDate === toDate);

  const days = useMemo(() => {
    if (!fromDate || !toDate) return 1;
    if (fromDate === toDate) return 1; // v6: 1 session = 1 day
    const d1 = new Date(`${fromDate}T00:00:00`);
    const d2 = new Date(`${toDate}T00:00:00`);
    const diff = Math.round((d2.getTime() - d1.getTime()) / 86400000);
    return diff >= 0 ? diff + 1 : 1;
  }, [fromDate, toDate]);

  const resetForm = () => {
    setEditingId(null);
    clearDraft({
      employee: user.nameKh === 'Admin' && staffList[0] ? staffList[0].nameKh : user.nameKh,
    });
  };

  const handleEdit = (m: MissionRecord) => {
    setEditingId(m.id);
    setDraft({
      employee: m.employee,
      missionName: m.missionName,
      location: m.location || '',
      refLetter: m.refLetter || '',
      fromDate: m.fromDate,
      toDate: m.toDate,
      sessionPeriod:
        m.sessionPeriod === 'ពេលព្រឹក' || m.sessionPeriod === 'ពេលរសៀល'
          ? m.sessionPeriod
          : 'ពេញមួយថ្ងៃ',
      note: m.note || '',
    });
  };

  const [localMissions, setLocalMissions] = useState<MissionRecord[]>(missions);
  React.useEffect(() => {
    setLocalMissions(missions);
  }, [missions]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!missionName.trim()) {
      notify('សូមបញ្ចូលឈ្មោះបេសកកម្ម!', 'warning');
      return;
    }
    if (toDate < fromDate) {
      notify('ថ្ងៃបញ្ចប់មិនអាចតូចជាងថ្ងៃចាប់ផ្ដើមបានទេ!', 'warning');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiPost<{ success: boolean; message: string; record?: MissionRecord }>(
        '/api/missions',
        {
          id: editingId || undefined,
          employee: canProxyStaff ? employee : user.nameKh,
          missionName: missionName.trim(),
          location: location.trim(),
          refLetter: refLetter.trim(),
          fromDate,
          toDate,
          sessionPeriod: isSameDay ? sessionPeriod : '',
          assignedBy: user.nameKh,
          note: note.trim(),
        }
      );
      if (res.success) {
        if (res.record) {
          setLocalMissions((prev) => {
            const exists = prev.some((x) => x.id === res.record!.id);
            return exists
              ? prev.map((x) => (x.id === res.record!.id ? res.record! : x))
              : [res.record!, ...prev];
          });
        }
        resetForm();
        notify(res.message, 'success');
        onChanged();
      } else {
        notify(res.message, 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការរក្សាទុកបេសកកម្ម!', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    const ok = await confirmAction('តើអ្នកចង់លុបកំណត់ត្រាបេសកកម្មនេះមែនទេ?');
    if (!ok) return;
    const prevSnapshot = localMissions;
    setLocalMissions((prev) => prev.filter((x) => x.id !== id));
    if (editingId === id) resetForm();
    try {
      await apiDelete(`/api/missions/${id}`);
      notify('បានលុបបេសកកម្ម!', 'success');
      onChanged();
    } catch (err: any) {
      setLocalMissions(prevSnapshot);
      notify(err?.message || 'មិនអាចលុបបេសកកម្មបានទេ!', 'error');
    }
  };

  const visibleMissions = user.isAdmin
    ? localMissions
    : localMissions.filter(
        (m) => m.employee === user.nameKh || (canProxyStaff && m.assignedBy === user.nameKh)
      );

  const handleExportExcel = () => {
    if (!visibleMissions.length) {
      notify('មិនទាន់មានទិន្នន័យបេសកកម្មសម្រាប់ទាញចេញទេ!', 'warning');
      return;
    }
    const rows = visibleMissions.map((m, idx) => ({
      'ល.រ': idx + 1,
      ឈ្មោះបុគ្គលិក: m.employee,
      ឈ្មោះបេសកកម្ម: m.missionName,
      លិខិតយោង: m.refLetter || '-',
      ទីកន្លែង: m.location || '-',
      ថ្ងៃចាប់ផ្ដើម: m.fromDate,
      ថ្ងៃបញ្ចប់: m.toDate,
      ពេល: m.sessionPeriod || '-',
      ចំនួនថ្ងៃ: m.days,
      អ្នកចាត់តាំង: m.assignedBy,
      ផ្សេងៗ: m.note || '-',
    }));
    exportObjectsToExcel(rows, 'Missions', `បេសកកម្ម_${getTodayYMDLocal()}.xlsx`);
    notify('បានទាញយកឯកសារ Excel បេសកកម្មរួចរាល់!', 'success');
  };

  const handleExportPdf = async () => {
    if (!printRef.current) return;
    notify('កំពុងរៀបចំឯកសារ PDF...', 'info');
    try {
      await exportElementToPdf(printRef.current, `បញ្ជីបេសកកម្ម_${getTodayYMDLocal()}.pdf`, 'landscape');
      notify('បានទាញយកឯកសារ PDF បេសកកម្មរួចរាល់!', 'success');
    } catch (err) {
      console.error('Mission PDF export failed:', err);
      notify('មិនអាចទាញយកឯកសារ PDF បានទេ សូមព្យាយាមម្ដងទៀត!', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-muol text-sm md:text-base text-slate-900">
              ✈️ {editingId ? 'កែប្រែកំណត់ត្រាបេសកកម្ម' : 'គ្រប់គ្រងបេសកកម្ម'}
            </h2>
            <p className="text-xs text-slate-500">
              កត់ត្រាបេសកកម្មខាងក្រៅ លិខិតយោង និងកិច្ចការរដ្ឋបាលផ្លូវការ
            </p>
          </div>
          <div className="text-xs font-bold px-3 py-1.5 rounded-xl bg-sky-50 text-sky-900 border border-sky-200">
            រយៈពេលបេសកកម្ម៖ {toKhmerNum(days)} ថ្ងៃ
            {isSameDay ? ` (${sessionPeriod})` : ''}
          </div>
        </div>

        <form onSubmit={handleSubmit} data-persisted-form="manual" className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">ឈ្មោះបុគ្គលិក</label>
              {canProxyStaff ? (
                <select
                  value={employee}
                  onChange={(e) => setEmployee(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                >
                  {staffList.map((e) => (
                    <option key={e.id} value={e.nameKh}>
                      {e.nameKh}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-bold">
                  {user.nameKh}
                </div>
              )}
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">ឈ្មោះបេសកកម្ម *</label>
              <input
                type="text"
                value={missionName}
                onChange={(e) => setMissionName(e.target.value)}
                placeholder="ឧ. ប្រជុំនៅមន្ទីរអប់រំ..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">ថ្ងៃចាប់ផ្ដើម *</label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  if (e.target.value > toDate) setToDate(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono-num"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">ថ្ងៃមកវិញ / បញ្ចប់ *</label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono-num"
              />
            </div>
          </div>

          {/* v6 #3: Same-day session selector (ពេលព្រឹក, ពេលរសៀល, ពេញមួយថ្ងៃ) */}
          {isSameDay && (
            <div className="bg-sky-50 border border-sky-200 rounded-xl p-3 space-y-1.5">
              <div className="font-bold text-sky-900">
                🕒 ជ្រើសរើសពេលបេសកកម្ម (ថ្ងៃចាប់ផ្ដើម និងថ្ងៃមកវិញដូចគ្នា — ១ពេលស្មើ ១ថ្ងៃដូចគ្នា)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {SESSION_OPTIONS.map((opt) => (
                  <label
                    key={opt.value}
                    className={`flex items-center gap-2 px-3 py-2 rounded-xl border cursor-pointer font-semibold ${
                      sessionPeriod === opt.value
                        ? 'bg-sky-700 text-white border-sky-700'
                        : 'bg-white text-slate-800 border-sky-200 hover:bg-sky-100/60'
                    }`}
                  >
                    <input
                      type="radio"
                      name="missionSessionPeriod"
                      value={opt.value}
                      checked={sessionPeriod === opt.value}
                      onChange={() => setSessionPeriod(opt.value)}
                      className="sr-only"
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="ទីកន្លែងបំពេញបេសកកម្ម..."
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white"
            />
            <input
              type="text"
              value={refLetter}
              onChange={(e) => setRefLetter(e.target.value)}
              placeholder="លេខលិខិតយោង / លិខិតឧទ្ទេសនាម (បើមាន)..."
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white"
            />
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="កំណត់សម្គាល់បន្ថែម..."
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white font-bold shadow-xs"
            >
              {editingId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>{editingId ? 'រក្សាទុកការកែប្រែ' : 'កត់ត្រាបេសកកម្ម'}</span>
            </button>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-700 font-bold hover:bg-slate-50"
              >
                <X className="w-4 h-4" />
                <span>បោះបង់ការកែ</span>
              </button>
            )}
          </div>
        </form>
      </section>

      {/* Mission Table */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
            <Plane className="w-4 h-4 text-sky-700" />
            <span>បញ្ជីប្រវត្តិបេសកកម្ម</span>
          </div>
          <ExportActionBar
            onExportExcel={handleExportExcel}
            onImportExcelFile={
              user.isAdmin
                ? async (file) => {
                    const rows = await readExcelFileToObjects(file);
                    if (!rows.length) {
                      notify('មិនមានទិន្នន័យក្នុងឯកសារ Excel ទេ!', 'warning');
                      return;
                    }
                    const confirmed = await confirmReplaceOnImport(confirmAction, 'បញ្ជីបេសកកម្ម');
                    if (!confirmed) return;
                    const res = await apiPost<{ success: boolean; message: string }>('/api/missions/import', {
                      isAdmin: user.isAdmin,
                      rows,
                      mode: 'replace',
                    });
                    notify(res.message, res.success ? 'success' : 'error');
                    if (res.success) onChanged();
                  }
                : undefined
            }
            showImport={user.isAdmin}
            onExportPdf={handleExportPdf}
            printRef={printRef}
            fileName={`បញ្ជីបេសកកម្ម_${getTodayYMDLocal()}`}
            orientation="landscape"
            shareTitle="បញ្ជីប្រវត្តិបេសកកម្ម — វិទ្យាល័យ ស្រែណូយ"
            shareText={`បេសកកម្មសរុប ${visibleMissions.length} កំណត់ត្រា`}
            clearModuleKey="missions"
            clearModuleLabel="បញ្ជីប្រវត្តិបេសកកម្ម"
            userForClear={user}
            canClearOnExport={user.isAdmin}
            onAfterClear={onChanged}
            compact
          />
        </div>

        <div ref={printRef} className="overflow-x-auto bg-white rounded-xl border border-slate-200 p-2">
          <div className="text-center font-muol text-xs text-slate-800 pb-2 hidden print:block">
            {orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ'} — បញ្ជីបេសកកម្មបុគ្គលិក
          </div>
          <table className="official-table">
            <thead>
              <tr>
                <th className="w-10">ល.រ</th>
                <th>បុគ្គលិក</th>
                <th>ឈ្មោះបេសកកម្ម</th>
                <th>លិខិតយោង</th>
                <th>ទីកន្លែង</th>
                <th>កាលបរិច្ឆេទ / ពេល</th>
                <th>ចំនួនថ្ងៃ</th>
                <th>អ្នកចាត់តាំង</th>
                {user.isAdmin && <th className="w-20 no-print">សកម្មភាព</th>}
              </tr>
            </thead>
            <tbody>
              {visibleMissions.length === 0 ? (
                <tr>
                  <td colSpan={user.isAdmin ? 9 : 8} className="text-center py-6 text-slate-400">
                    មិនទាន់មានកំណត់ត្រាបេសកកម្មទេ
                  </td>
                </tr>
              ) : (
                visibleMissions.map((m, idx) => (
                  <tr key={m.id}>
                    <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                    <td className="font-bold whitespace-nowrap">{m.employee}</td>
                    <td className="font-semibold text-sky-900">{m.missionName}</td>
                    <td className="text-center text-slate-600">{m.refLetter || '-'}</td>
                    <td>{m.location || '-'}</td>
                    <td className="text-center font-mono-num whitespace-nowrap">
                      {m.fromDate === m.toDate ? (
                        <div>
                          <div>{m.fromDate}</div>
                          {m.sessionPeriod && (
                            <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[11px] font-bold">
                              {m.sessionPeriod}
                            </span>
                          )}
                        </div>
                      ) : (
                        `${m.fromDate} ➔ ${m.toDate}`
                      )}
                    </td>
                    <td className="text-center font-bold tabular-nums">{toKhmerNum(m.days)} ថ្ងៃ</td>
                    <td className="text-center">{m.assignedBy}</td>
                    {user.isAdmin && (
                      <td className="text-center whitespace-nowrap space-x-1 no-print">
                        <button
                          type="button"
                          onClick={() => handleEdit(m)}
                          className="p-1 text-blue-700 hover:bg-blue-50 rounded"
                          title="កែប្រែ"
                        >
                          <Edit2 className="w-3.5 h-3.5 inline" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(m.id)}
                          className="p-1 text-red-600 hover:bg-red-50 rounded"
                          title="លុប"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
          {(() => {
            const dt = getKhmerFormattedDates(undefined, orgInfo?.placeShort);
            const principalName = staffList.find((e) => /នាយក/.test(e.duty || ''))?.nameKh;
            return (
              <div className="hidden print:flex justify-end pt-4 pr-4 text-[11px] leading-relaxed text-slate-900">
                <div className="text-center min-w-[240px] space-y-0.5">
                  <div>{dt.lunarLine}</div>
                  <div>{dt.solarLine}</div>
                  <div className="font-bold mt-1">នាយកសាលា</div>
                  <StaffSignatureBlock
                    signerName={principalName}
                    staffList={staffList}
                    compact
                    align="center"
                  />
                  {principalName && <div className="font-semibold">{principalName}</div>}
                </div>
              </div>
            );
          })()}
        </div>
      </section>
    </div>
  );
}
