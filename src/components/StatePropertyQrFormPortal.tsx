import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Car,
  CheckCircle2,
  Cpu,
  Landmark,
  Loader2,
  Package,
  Plus,
  Send,
  ShieldAlert,
} from 'lucide-react';
import type { OrgInfo } from '../types';
import { apiGet, apiPost } from '../utils/api';
import { getTodayYMDLocal, toKhmerNum } from '../utils/khmer';

export type PropQrFormId = '5' | '6' | '7' | '8' | '9';

interface BuildingSummary {
  index: number;
  landNo: string;
  bldgNo1: string;
  bldgNo2: string;
  address: string;
  area: string;
  fields: Record<string, string | boolean>;
}

interface InitResponse {
  success: boolean;
  message?: string;
  orgInfo?: OrgInfo;
  landFields?: Record<string, string | boolean>;
  buildings?: BuildingSummary[];
  counts?: {
    buildings: number;
    s6: number;
    s7: number;
    s8: number;
  };
}

interface Props {
  initialFormId: PropQrFormId;
  token: string;
  defaultOrgInfo: OrgInfo;
  previewMode?: boolean;
  canReturnToApp?: boolean;
  onExit: () => void;
}

const FORM_TABS: Array<{ id: PropQrFormId; short: string; title: string; icon: React.ReactNode }> = [
  { id: '5', short: 'តារាង ៥ (ដី)', title: '5-សលាកប័ត្រលម្អិតអំពីដី', icon: <Landmark className="w-4 h-4" /> },
  { id: '6', short: 'តារាង ៦ (អគារ)', title: '6-សលាកប័ត្រលម្អិតអំពីអគារ', icon: <Building2 className="w-4 h-4" /> },
  { id: '7', short: 'តារាង ៧ (បច្ចេកទេស)', title: '7-តារាងបរិក្ខារបច្ចេកទេស និងឧស្សាហកម្ម', icon: <Cpu className="w-4 h-4" /> },
  { id: '8', short: 'តារាង ៨ (យានយន្ត)', title: '8-តារាងយានយន្ត និងគ្រឿងចក្រ', icon: <Car className="w-4 h-4" /> },
  { id: '9', short: 'តារាង ៩ (សម្ភារៈ)', title: '9-តារាងសម្ភារៈ និងសង្ហារិម', icon: <Package className="w-4 h-4" /> },
];

const KH_DIGITS = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
function parseFlexNum(val: unknown): number {
  let s = String(val ?? '').trim();
  KH_DIGITS.forEach((d, i) => {
    s = s.split(d).join(String(i));
  });
  const n = parseFloat(s.replace(/,/g, '').replace(/[^\d.-]/g, ''));
  return Number.isNaN(n) ? 0 : n;
}

export function StatePropertyQrFormPortal({
  initialFormId,
  token,
  defaultOrgInfo,
  previewMode = false,
  canReturnToApp = false,
  onExit,
}: Props) {
  const [activeForm, setActiveForm] = useState<PropQrFormId>(initialFormId);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState('');
  const [orgInfo, setOrgInfo] = useState<OrgInfo>(defaultOrgInfo);
  const [buildings, setBuildings] = useState<BuildingSummary[]>([]);
  const [counts, setCounts] = useState({ buildings: 1, s6: 0, s7: 0, s8: 0 });

  const [submitterName, setSubmitterName] = useState<string>(() => {
    try {
      return localStorage.getItem('prop_qr_submitter_name') || '';
    } catch {
      return '';
    }
  });
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Form 5 (Land) state
  const [f5, setF5] = useState<Record<string, string | boolean>>({});

  // Form 6 (Building) state: -1 means add new building sheet
  const [targetBuildingIndex, setTargetBuildingIndex] = useState<number>(-1);
  const [f6, setF6] = useState<Record<string, string | boolean>>({});

  // Form 7 (Technical equipment)
  const [f7, setF7] = useState<Record<string, string>>({
    c2: '',
    c3: '',
    c4: getTodayYMDLocal(),
    c5: '',
    c6: 'ល្អ',
    c7: '',
    c8: '',
    c9: '',
  });

  // Form 8 (Vehicles & Machinery)
  const [f8, setF8] = useState<Record<string, string>>({
    c2: 'រដជ',
    c3: '',
    c4: getTodayYMDLocal(),
    id_maker: '',
    id_model: '',
    ch_year: '',
    ch_hp: '',
    ch_chassis: '',
    ch_engine: '',
    ch_plate: '',
    ch_other: '',
    c7: '',
    c8: 'ល្អ',
    c9: 'ថវិការដ្ឋ',
    c10: '',
  });

  // Form 9 (Equipment & Furniture)
  const [f9, setF9] = useState<Record<string, string>>({
    c2: 'សភការិ',
    c3: '',
    c4: getTodayYMDLocal(),
    c5: '',
    c6: '',
    c7: '',
    c8: '1',
    c9: '',
    c10: 'ល្អ',
    c11: 'ថវិការដ្ឋ',
    c12: '',
    c13: '',
  });

  const loadInit = useCallback(async () => {
    setLoading(true);
    setAuthError('');
    try {
      const url = `/api/state-properties/public/init?token=${encodeURIComponent(token)}${previewMode ? '&preview=true' : ''}`;
      const res = await apiGet<InitResponse>(url);
      if (!res.success) {
        setAuthError(res.message || 'កូដ QR មិនត្រឹមត្រូវ ឬផុតកំណត់ហើយ!');
        return;
      }
      if (res.orgInfo?.orgName) setOrgInfo(res.orgInfo);
      if (res.landFields) setF5(res.landFields);
      if (Array.isArray(res.buildings)) setBuildings(res.buildings);
      if (res.counts) setCounts(res.counts);
    } catch {
      setAuthError('មិនអាចភ្ជាប់ទៅម៉ាស៊ីនមេបានទេ សូមពិនិត្យអ៊ីនធឺណិត!');
    } finally {
      setLoading(false);
    }
  }, [previewMode, token]);

  useEffect(() => {
    void loadInit();
  }, [loadInit]);

  const handleSelectBuildingTarget = (idx: number) => {
    setTargetBuildingIndex(idx);
    if (idx >= 0 && buildings[idx]) {
      setF6({ ...buildings[idx].fields });
    } else {
      setF6({
        s5_bldg_no1: toKhmerNum(buildings.length + 1),
        s5_bldg_no2: toKhmerNum(buildings.length + 1),
      });
    }
  };

  const setF6Val = (key: string, val: string | boolean) => {
    setF6((prev) => {
      const next = { ...prev, [key]: val };
      if (key === 's5_width' || key === 's5_length') {
        const w = parseFlexNum(key === 's5_width' ? val : next.s5_width);
        const l = parseFlexNum(key === 's5_length' ? val : next.s5_length);
        if (w > 0 && l > 0) {
          const area = w * l;
          next.s5_area = Number.isInteger(area) ? String(area) : area.toFixed(2);
        }
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    try {
      if (submitterName.trim()) localStorage.setItem('prop_qr_submitter_name', submitterName.trim());
    } catch {
      // ignore
    }

    let payloadData: Record<string, string | boolean> = {};
    if (activeForm === '5') payloadData = f5;
    else if (activeForm === '6') payloadData = f6;
    else if (activeForm === '7') payloadData = f7;
    else if (activeForm === '8') payloadData = f8;
    else payloadData = f9;

    setSubmitting(true);
    try {
      const res = await apiPost<{ success: boolean; message?: string }>('/api/state-properties/public/submit', {
        token,
        preview: previewMode,
        formId: activeForm,
        submitterName: submitterName.trim() || 'ក្រុមការងារសារពើភណ្ឌ',
        targetBuildingIndex: activeForm === '6' ? targetBuildingIndex : undefined,
        data: payloadData,
      });

      if (!res.success) {
        setErrorMsg(res.message || 'មិនអាចរក្សាទុកទិន្នន័យបានទេ!');
        return;
      }

      setSuccessMsg(res.message || 'បានរក្សាទុកទិន្នន័យចូលបញ្ជីសារពើភណ្ឌសាលាជោគជ័យ!');
      if (activeForm === '6' && targetBuildingIndex === -1) {
        setF6({});
      } else if (activeForm === '7') {
        setF7({ c2: '', c3: '', c4: getTodayYMDLocal(), c5: '', c6: 'ល្អ', c7: '', c8: '', c9: '' });
      } else if (activeForm === '8') {
        setF8({
          c2: 'រដជ',
          c3: '',
          c4: getTodayYMDLocal(),
          id_maker: '',
          id_model: '',
          ch_year: '',
          ch_hp: '',
          ch_chassis: '',
          ch_engine: '',
          ch_plate: '',
          ch_other: '',
          c7: '',
          c8: 'ល្អ',
          c9: 'ថវិការដ្ឋ',
          c10: '',
        });
      } else if (activeForm === '9') {
        setF9({
          c2: f9.c2 || 'សភការិ',
          c3: '',
          c4: getTodayYMDLocal(),
          c5: '',
          c6: '',
          c7: '',
          c8: '1',
          c9: '',
          c10: 'ល្អ',
          c11: f9.c11 || 'ថវិការដ្ឋ',
          c12: f9.c12 || '',
          c13: '',
        });
      }
      await loadInit();
    } catch {
      setErrorMsg('មិនអាចភ្ជាប់ទៅម៉ាស៊ីនមេដើម្បីផ្ញើទិន្នន័យបានទេ!');
    } finally {
      setSubmitting(false);
    }
  };

  const activeTabMeta = FORM_TABS.find((t) => t.id === activeForm)!;

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 pb-14">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-gradient-to-r from-blue-900 via-blue-800 to-indigo-900 text-white shadow-md">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] text-blue-200 font-semibold truncate">
              {orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'} — បញ្ជីសារពើភណ្ឌទ្រព្យសម្បត្តិរដ្ឋ
            </div>
            <h1 className="text-sm sm:text-base font-extrabold truncate">
              📱 បំពេញទិន្នន័យតាម QR (តារាងទី ៥ – ៩)
            </h1>
          </div>
          {(previewMode || canReturnToApp) && (
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>ត្រឡប់ក្រោយ</span>
            </button>
          )}
        </div>

        {/* Form Selector Tabs (5, 6, 7, 8, 9) */}
        <div className="max-w-3xl mx-auto px-3 pb-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {FORM_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setActiveForm(t.id);
                setSuccessMsg('');
                setErrorMsg('');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition ${
                activeForm === t.id
                  ? 'bg-white text-blue-900 shadow-sm'
                  : 'bg-white/10 text-blue-100 hover:bg-white/20'
              }`}
            >
              {t.icon}
              <span>{t.short}</span>
            </button>
          ))}
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-3 sm:px-4 pt-4">
        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
            <Loader2 className="w-7 h-7 animate-spin text-blue-700 mx-auto" />
            <div className="text-xs font-bold text-slate-600">កំពុងផ្ទុកទម្រង់បញ្ជីសារពើភណ្ឌទ្រព្យសម្បត្តិរដ្ឋ...</div>
          </div>
        ) : authError ? (
          <div className="bg-white rounded-2xl border border-rose-200 p-6 text-center space-y-3">
            <ShieldAlert className="w-10 h-10 text-rose-600 mx-auto" />
            <div className="font-extrabold text-rose-800 text-sm">{authError}</div>
            <p className="text-xs text-slate-500">
              សូមស្កែន QR Code ផ្លូវការចេញពីផ្ទាំង «ទ្រព្យសម្បត្តិរដ្ឋ» របស់សាលា។
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Submitter & Active Form Banner */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="inline-block px-2.5 py-0.5 rounded-lg bg-blue-100 text-blue-800 text-[11px] font-extrabold">
                    តារាងទី {toKhmerNum(activeForm)}
                  </span>
                  <h2 className="font-extrabold text-sm sm:text-base text-slate-900 mt-1">
                    {activeTabMeta.title}
                  </h2>
                </div>
                <div className="text-[11px] text-slate-500 text-right">
                  <div>អគារ: <strong>{toKhmerNum(counts.buildings)}</strong> · បច្ចេកទេស: <strong>{toKhmerNum(counts.s6)}</strong></div>
                  <div>យានយន្ត: <strong>{toKhmerNum(counts.s7)}</strong> · សម្ភារៈ: <strong>{toKhmerNum(counts.s8)}</strong></div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  ឈ្មោះអ្នកបំពេញទិន្នន័យ (គ្រូ / ក្រុមការងារសារពើភណ្ឌ)
                </label>
                <input
                  type="text"
                  value={submitterName}
                  onChange={(e) => setSubmitterName(e.target.value)}
                  placeholder="ឧ. លោកគ្រូ សុខ ដារ៉ា"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-slate-50 focus:bg-white focus:border-blue-600 outline-none"
                />
              </div>
            </div>

            {successMsg && (
              <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-3.5 flex items-start gap-2.5 text-emerald-900 text-xs font-bold">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div>{successMsg}</div>
                  <div className="text-[11px] font-normal text-emerald-700 mt-0.5">
                    ទិន្នន័យត្រូវបានបញ្ចូលផ្ទាល់ទៅក្នុងសៀវភៅបញ្ជីសារពើភណ្ឌផ្លូវការរបស់សាលាហើយ! អ្នកអាចបំពេញធាតុបន្ទាប់ទៀតបានភ្លាមៗ។
                  </div>
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-2xl border border-rose-300 bg-rose-50 p-3.5 text-rose-800 text-xs font-bold">
                ⚠️ {errorMsg}
              </div>
            )}

            {/* ================= FORM 5: 5-សលាកប័ត្រលម្អិតអំពីដី ================= */}
            {activeForm === '5' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4 text-xs sm:text-sm">
                <div className="space-y-2">
                  <div className="font-bold text-slate-800">ការប្រើប្រាស់ (៣)</div>
                  <div className="flex flex-wrap gap-3">
                    {[
                      { k: 's4_use_urban_built', label: 'ដីក្រុងសង់រួច' },
                      { k: 's4_use_urban_unbuilt', label: 'ដីក្រុងមិនទាន់សង់' },
                      { k: 's4_use_rural_agri', label: 'ដីជនបទសម្រាប់ប្រើប្រាស់ផ្នែកកសិកម្ម' },
                    ].map((cb) => (
                      <label key={cb.k} className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(f5[cb.k])}
                          onChange={(e) => setF5((p) => ({ ...p, [cb.k]: e.target.checked }))}
                          className="w-4 h-4 accent-blue-700"
                        />
                        <span>{cb.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ចំនួនអគារនៅលើដី (៤)</label>
                    <input type="text" value={String(f5.s4_bldg_count || '')} onChange={(e) => setF5((p) => ({ ...p, s4_bldg_count: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">លេខចុះបញ្ជីសុរិយោដី (៩)</label>
                    <input type="text" value={String(f5.s4_cadastral_no || '')} onChange={(e) => setF5((p) => ({ ...p, s4_cadastral_no: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ទីតាំង - ខេត្តឬក្រុង (៥)</label>
                    <input type="text" value={String(f5.s4_loc_prov || '')} onChange={(e) => setF5((p) => ({ ...p, s4_loc_prov: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ស្រុក ឬ ខណ្ឌ</label>
                    <input type="text" value={String(f5.s4_loc_dist || '')} onChange={(e) => setF5((p) => ({ ...p, s4_loc_dist: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-bold text-slate-700 mb-1">អាសយដ្ឋានពិតប្រាកដ</label>
                    <input type="text" value={String(f5.s4_loc_addr || '')} onChange={(e) => setF5((p) => ({ ...p, s4_loc_addr: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ប្រើប្រាស់ចាប់ពីថ្ងៃ (៨)</label>
                    <input type="text" value={String(f5.s4_start_date || '')} onChange={(e) => setF5((p) => ({ ...p, s4_start_date: e.target.value }))} placeholder="ថ្ងៃ/ខែ/ឆ្នាំ" className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ទំនេរ (១៣)</label>
                    <input type="text" value={String(f5.s4_vacant || '')} onChange={(e) => setF5((p) => ({ ...p, s4_vacant: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                </div>

                {/* Checkboxes (12) */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                  <div className="font-bold text-slate-800">លក្ខណៈទីតាំងដី (១២)</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {[
                      { label: 'ទីតាំងព័ទ្ធរបង', yes: 's4_fence_yes', no: 's4_fence_no' },
                      { label: 'លិចទឹក', yes: 's4_flood_yes', no: 's4_flood_no' },
                      { label: 'ផ្លូវថ្នល់ចូលដល់ទីតាំង', yes: 's4_road_yes', no: 's4_road_no' },
                      { label: 'មានទឹកគ្រប់គ្រាន់', yes: 's4_water_yes', no: 's4_water_no' },
                      { label: 'មានអគ្គិសនីគ្រប់គ្រាន់', yes: 's4_elec_yes', no: 's4_elec_no' },
                    ].map((row) => (
                      <div key={row.yes} className="flex items-center justify-between bg-white px-3 py-1.5 rounded-lg border border-slate-200">
                        <span className="font-semibold text-xs">{row.label}</span>
                        <div className="flex items-center gap-3 text-xs">
                          <label className="inline-flex items-center gap-1">
                            <input type="checkbox" checked={Boolean(f5[row.yes])} onChange={(e) => setF5((p) => ({ ...p, [row.yes]: e.target.checked }))} /> មាន
                          </label>
                          <label className="inline-flex items-center gap-1">
                            <input type="checkbox" checked={Boolean(f5[row.no])} onChange={(e) => setF5((p) => ({ ...p, [row.no]: e.target.checked }))} /> គ្មាន
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Borders (14) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">(១៤) ព្រំប្រទល់ខាងកើត</label>
                    <input type="text" value={String(f5.s4_border_east || '')} onChange={(e) => setF5((p) => ({ ...p, s4_border_east: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ព្រំប្រទល់ខាងលិច</label>
                    <input type="text" value={String(f5.s4_border_west || '')} onChange={(e) => setF5((p) => ({ ...p, s4_border_west: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ព្រំប្រទល់ខាងជើង</label>
                    <input type="text" value={String(f5.s4_border_north || '')} onChange={(e) => setF5((p) => ({ ...p, s4_border_north: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ព្រំប្រទល់ខាងត្បូង</label>
                    <input type="text" value={String(f5.s4_border_south || '')} onChange={(e) => setF5((p) => ({ ...p, s4_border_south: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                </div>

                {/* Lease (15) & Other (16) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ឈ្មោះអ្នកជួល (១៥ បើមាន)</label>
                    <input type="text" value={String(f5.s4_lease_name || '')} onChange={(e) => setF5((p) => ({ ...p, s4_lease_name: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">តម្លៃឈ្នួលប្រចាំឆ្នាំ</label>
                    <input type="text" value={String(f5.s4_lease_price || '')} onChange={(e) => setF5((p) => ({ ...p, s4_lease_price: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-bold text-slate-700 mb-1">ព័ត៌មានផ្សេងៗទៀត (១៦)</label>
                    <textarea rows={3} value={String(f5.s4_other_info || '')} onChange={(e) => setF5((p) => ({ ...p, s4_other_info: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                </div>
              </div>
            )}

            {/* ================= FORM 6: 6-សលាកប័ត្រលម្អិតអំពីអគារ (1 សន្លឹក = 1 អគារ) ================= */}
            {activeForm === '6' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4 text-xs sm:text-sm">
                <div className="rounded-xl bg-blue-50 border border-blue-200 p-3 space-y-2">
                  <div className="font-extrabold text-blue-900 text-xs">
                    🏢 ជ្រើសរើសសន្លឹកអគារ (១ សន្លឹក = ១ អគារ)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSelectBuildingTarget(-1)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold border ${
                        targetBuildingIndex === -1
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-white text-blue-800 border-blue-200'
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>បន្ថែមសន្លឹកអគារថ្មី (អគារទី {toKhmerNum(buildings.length + 1)})</span>
                    </button>
                    {buildings.map((b) => (
                      <button
                        key={b.index}
                        type="button"
                        onClick={() => handleSelectBuildingTarget(b.index)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                          targetBuildingIndex === b.index
                            ? 'bg-indigo-700 text-white border-indigo-700'
                            : 'bg-white text-slate-700 border-slate-200'
                        }`}
                      >
                        កែប្រែ អគារទី {toKhmerNum(b.index + 1)} {b.area ? `(${b.area}ម²)` : ''}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">លើដីលេខ (១)</label>
                    <input type="text" value={String(f6.s5_land_no || '')} onChange={(e) => setF6Val('s5_land_no', e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">អគារលេខ (២)</label>
                    <input type="text" value={String(f6.s5_bldg_no1 || '')} onChange={(e) => setF6Val('s5_bldg_no1', e.target.value)} placeholder={toKhmerNum(buildings.length + 1)} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">សរុប / (៣)</label>
                    <input type="text" value={String(f6.s5_bldg_no2 || '')} onChange={(e) => setF6Val('s5_bldg_no2', e.target.value)} placeholder={toKhmerNum(buildings.length + 1)} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                </div>

                <div>
                  <div className="font-bold text-slate-700 mb-1.5">ការប្រើប្រាស់ (៤)</div>
                  <div className="flex flex-wrap gap-3">
                    {[
                      { k: 's5_use_office', label: 'ការិយាល័យ' },
                      { k: 's5_use_tech', label: 'អគារបច្ចេកទេស' },
                      { k: 's5_use_res', label: 'លំនៅដ្ឋាន' },
                    ].map((cb) => (
                      <label key={cb.k} className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50">
                        <input type="checkbox" checked={Boolean(f6[cb.k])} onChange={(e) => setF6Val(cb.k, e.target.checked)} className="w-4 h-4 accent-blue-700" />
                        <span>{cb.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ទទឹង ម៉ែត្រ (៦)</label>
                    <input type="text" value={String(f6.s5_width || '')} onChange={(e) => setF6Val('s5_width', e.target.value)} placeholder="0" className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">បណ្តោយ ម៉ែត្រ</label>
                    <input type="text" value={String(f6.s5_length || '')} onChange={(e) => setF6Val('s5_length', e.target.value)} placeholder="0" className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ផ្ទៃក្រឡា ម៉ែត្រក្រឡា (៧) (គណនាស្វ័យប្រវត្តិ)</label>
                    <input type="text" value={String(f6.s5_area || '')} onChange={(e) => setF6Val('s5_area', e.target.value)} className="w-full px-3 py-2 rounded-xl border border-blue-300 bg-blue-50/50 font-bold" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">តម្លៃអគារសរុប រៀល (៨)</label>
                    <input type="text" value={String(f6.s5_total_value || '')} onChange={(e) => setF6Val('s5_total_value', e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-bold text-slate-700 mb-1">អាសយដ្ឋានពិតប្រាកដ / ទីតាំងអគារ (៥)</label>
                    <input type="text" value={String(f6.s5_loc_addr || '')} onChange={(e) => setF6Val('s5_loc_addr', e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">កាលបរិច្ឆេទសាងសង់ (១១)</label>
                    <input type="text" value={String(f6.s5_build_start || '')} onChange={(e) => setF6Val('s5_build_start', e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">កាលបរិច្ឆេទបញ្ចប់ (១២)</label>
                    <input type="text" value={String(f6.s5_build_end || '')} onChange={(e) => setF6Val('s5_build_end', e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">កាលបរិច្ឆេទប្រើប្រាស់ (១៣)</label>
                    <input type="text" value={String(f6.s5_use_date || '')} onChange={(e) => setF6Val('s5_use_date', e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ចំនួនជាន់ (១៤) & បរិយាយជាន់ (១៥)</label>
                    <div className="grid grid-cols-2 gap-2">
                      <input type="text" value={String(f6.s5_floors || '')} onChange={(e) => setF6Val('s5_floors', e.target.value)} placeholder="ចំនួនជាន់" className="px-3 py-2 rounded-xl border border-slate-300" />
                      <input type="text" value={String(f6.s5_floor_desc || '')} onChange={(e) => setF6Val('s5_floor_desc', e.target.value)} placeholder="បរិយាយ" className="px-3 py-2 rounded-xl border border-slate-300" />
                    </div>
                  </div>
                </div>

                {/* Construction material (9) & Utilities (16) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                    <div className="font-bold text-xs">ប្រភេទសំណង់ (៩)</div>
                    <div className="flex flex-wrap gap-3 text-xs">
                      <label className="inline-flex items-center gap-1"><input type="checkbox" checked={Boolean(f6.s5_mat_stone)} onChange={(e) => setF6Val('s5_mat_stone', e.target.checked)} /> ធ្វើអំពីថ្ម</label>
                      <label className="inline-flex items-center gap-1"><input type="checkbox" checked={Boolean(f6.s5_mat_wood)} onChange={(e) => setF6Val('s5_mat_wood', e.target.checked)} /> ធ្វើអំពីឈើ</label>
                      <label className="inline-flex items-center gap-1"><input type="checkbox" checked={Boolean(f6.s5_mat_mix)} onChange={(e) => setF6Val('s5_mat_mix', e.target.checked)} /> ធ្វើចំរុះ</label>
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                    <div className="font-bold text-xs">បរិក្ខារទឹក / ទូរស័ព្ទ / អគ្គិសនី (១៦)</div>
                    <div className="flex flex-wrap gap-3 text-xs">
                      <label className="inline-flex items-center gap-1"><input type="checkbox" checked={Boolean(f6.s5_water_yes)} onChange={(e) => setF6Val('s5_water_yes', e.target.checked)} /> មានទឹក</label>
                      <label className="inline-flex items-center gap-1"><input type="checkbox" checked={Boolean(f6.s5_phone_yes)} onChange={(e) => setF6Val('s5_phone_yes', e.target.checked)} /> មានទូរស័ព្ទ</label>
                      <label className="inline-flex items-center gap-1"><input type="checkbox" checked={Boolean(f6.s5_elec_yes)} onChange={(e) => setF6Val('s5_elec_yes', e.target.checked)} /> មានអគ្គិសនី</label>
                    </div>
                  </div>
                </div>

                {/* General Condition (18) */}
                <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                  <div className="font-bold text-xs">ស្ថានភាពទូទៅ (១៨)</div>
                  {[
                    { label: 'មានតែជញ្ជាំង', good: 's5_cond_wall_good', med: 's5_cond_wall_med', poor: 's5_cond_wall_poor' },
                    { label: 'ដំបូល', good: 's5_cond_roof_good', med: 's5_cond_roof_med', poor: 's5_cond_roof_poor' },
                    { label: 'រៀបចំខាងក្នុង', good: 's5_cond_int_good', med: 's5_cond_int_med', poor: 's5_cond_int_poor' },
                  ].map((r) => (
                    <div key={r.good} className="flex items-center justify-between text-xs bg-slate-50 px-3 py-1.5 rounded-lg">
                      <span className="font-bold">{r.label}</span>
                      <div className="flex items-center gap-3">
                        <label className="inline-flex items-center gap-1"><input type="checkbox" checked={Boolean(f6[r.good])} onChange={(e) => setF6Val(r.good, e.target.checked)} /> ល្អ</label>
                        <label className="inline-flex items-center gap-1"><input type="checkbox" checked={Boolean(f6[r.med])} onChange={(e) => setF6Val(r.med, e.target.checked)} /> មធ្យម</label>
                        <label className="inline-flex items-center gap-1"><input type="checkbox" checked={Boolean(f6[r.poor])} onChange={(e) => setF6Val(r.poor, e.target.checked)} /> អន់</label>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ================= FORM 7: 7-តារាងបរិក្ខារបច្ចេកទេស និងឧស្សាហកម្ម ================= */}
            {activeForm === '7' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">បរិយាយបរិក្ខារ (៤) *</label>
                  <input required type="text" value={f7.c2} onChange={(e) => setF7((p) => ({ ...p, c2: e.target.value }))} placeholder="ឧ. ម៉ាស៊ីនភ្លើង 15KVA / ម៉ាស៊ីនបូមទឹក" className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">ឈ្មោះអ្នកផលិត (៥)</label>
                  <input type="text" value={f7.c3} onChange={(e) => setF7((p) => ({ ...p, c3: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">ថ្ងៃខែឆ្នាំប្រើប្រាស់ (៦)</label>
                  <input type="text" value={f7.c4} onChange={(e) => setF7((p) => ({ ...p, c4: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">តម្លៃ រៀល (៧)</label>
                  <input type="text" value={f7.c5} onChange={(e) => setF7((p) => ({ ...p, c5: e.target.value }))} placeholder="0" className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">ស្ថានភាព (៨)(ក)</label>
                  <select value={f7.c6} onChange={(e) => setF7((p) => ({ ...p, c6: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white">
                    <option value="ល្អ">ល្អ</option>
                    <option value="មធ្យម">មធ្យម</option>
                    <option value="អន់">អន់</option>
                    <option value="ខូច">ខូច</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">ទីតាំងស្ថិតនៅ (៩)</label>
                  <input type="text" value={f7.c7} onChange={(e) => setF7((p) => ({ ...p, c7: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">លេខដី (១០)</label>
                  <input type="text" value={f7.c8} onChange={(e) => setF7((p) => ({ ...p, c8: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">លេខអគារ (១១)</label>
                  <input type="text" value={f7.c9} onChange={(e) => setF7((p) => ({ ...p, c9: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
              </div>
            )}

            {/* ================= FORM 8: 8-តារាងយានយន្ត និងគ្រឿងចក្រ ================= */}
            {activeForm === '8' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">តាមប្រភេទ (៤)(ក)</label>
                  <select value={f8.c2} onChange={(e) => setF8((p) => ({ ...p, c2: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white">
                    <option value="រដជ">រដជ (រថយន្ត/ម៉ូតូ)</option>
                    <option value="គច">គច (គ្រឿងចក្រ)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">ថ្ងៃខែឆ្នាំប្រើប្រាស់ (៦)</label>
                  <input type="text" value={f8.c4} onChange={(e) => setF8((p) => ({ ...p, c4: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">បរិយាយ (៥) *</label>
                  <input required type="text" value={f8.c3} onChange={(e) => setF8((p) => ({ ...p, c3: e.target.value }))} placeholder="ឧ. ម៉ូតូ Honda Dream 125 / ម៉ាស៊ីនកាត់ស្មៅ" className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">(៧) ឈ្មោះអ្នកផលិត</label>
                  <input type="text" value={f8.id_maker} onChange={(e) => setF8((p) => ({ ...p, id_maker: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">(៧) ឈ្មោះសម្គាល់</label>
                  <input type="text" value={f8.id_model} onChange={(e) => setF8((p) => ({ ...p, id_model: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">(៨) ថ្ងៃខែឆ្នាំធ្វើ</label>
                  <input type="text" value={f8.ch_year} onChange={(e) => setF8((p) => ({ ...p, ch_year: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">(៨) កម្លាំង (សេះ)</label>
                  <input type="text" value={f8.ch_hp} onChange={(e) => setF8((p) => ({ ...p, ch_hp: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">(៨) លេខតួ</label>
                  <input type="text" value={f8.ch_chassis} onChange={(e) => setF8((p) => ({ ...p, ch_chassis: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">(៨) លេខម៉ាស៊ីន</label>
                  <input type="text" value={f8.ch_engine} onChange={(e) => setF8((p) => ({ ...p, ch_engine: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">(៨) ផ្លាកលេខ</label>
                  <input type="text" value={f8.ch_plate} onChange={(e) => setF8((p) => ({ ...p, ch_plate: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">(៨) ផ្សេងៗ</label>
                  <input type="text" value={f8.ch_other} onChange={(e) => setF8((p) => ({ ...p, ch_other: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">តំលៃ រៀល (៩)</label>
                  <input type="text" value={f8.c7} onChange={(e) => setF8((p) => ({ ...p, c7: e.target.value }))} placeholder="0" className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">ស្ថានភាព (១០)</label>
                  <select value={f8.c8} onChange={(e) => setF8((p) => ({ ...p, c8: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white">
                    <option value="ល្អ">ល្អ</option>
                    <option value="មធ្យម">មធ្យម</option>
                    <option value="អន់">អន់</option>
                    <option value="ខូច">ខូច</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">ប្រភព</label>
                  <input type="text" value={f8.c9} onChange={(e) => setF8((p) => ({ ...p, c9: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">អ្នកប្រើប្រាស់</label>
                  <input type="text" value={f8.c10} onChange={(e) => setF8((p) => ({ ...p, c10: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
              </div>
            )}

            {/* ================= FORM 9: 9-តារាងសម្ភារៈ និងសង្ហារិម ================= */}
            {activeForm === '9' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">តាមប្រភេទ (៤)(ក)</label>
                  <select value={f9.c2} onChange={(e) => setF9((p) => ({ ...p, c2: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white">
                    <option value="សការិ">សការិ (សង្ហារិមការិយាល័យ)</option>
                    <option value="សភការិ">សភការិ (សម្ភារៈការិយាល័យ)</option>
                    <option value="សភពវ">សភពវ (សម្ភារៈព័ត៌មានវិទ្យា)</option>
                    <option value="សភបទ">សភបទ (សម្ភារៈបច្ចេកទេស/បន្ទប់ពិសោធន៍)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">ថ្ងៃខែឆ្នាំប្រើប្រាស់ (៦)</label>
                  <input type="text" value={f9.c4} onChange={(e) => setF9((p) => ({ ...p, c4: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">បរិយាយ (៥) *</label>
                  <input required type="text" value={f9.c3} onChange={(e) => setF9((p) => ({ ...p, c3: e.target.value }))} placeholder="ឧ. កុំព្យូទ័រលើតុ Dell / តុសិស្សឈើ / ម៉ាស៊ីនព្រីន Epson" className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">(៧) ឈ្មោះអ្នកផលិត</label>
                  <input type="text" value={f9.c5} onChange={(e) => setF9((p) => ({ ...p, c5: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">(៧) ឈ្មោះសំគាល់</label>
                  <input type="text" value={f9.c6} onChange={(e) => setF9((p) => ({ ...p, c6: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">(៧) លេខតាមធុន (Serial)</label>
                  <input type="text" value={f9.c7} onChange={(e) => setF9((p) => ({ ...p, c7: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">បរិមាណ (៨)</label>
                  <input type="text" value={f9.c8} onChange={(e) => setF9((p) => ({ ...p, c8: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">តម្លៃ រៀល (៩)</label>
                  <input type="text" value={f9.c9} onChange={(e) => setF9((p) => ({ ...p, c9: e.target.value }))} placeholder="0" className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">ស្ថានភាព (១០)(ខ)</label>
                  <select value={f9.c10} onChange={(e) => setF9((p) => ({ ...p, c10: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white">
                    <option value="ល្អ">ល្អ</option>
                    <option value="មធ្យម">មធ្យម</option>
                    <option value="អន់">អន់</option>
                    <option value="ខូច">ខូច</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">ប្រភព</label>
                  <input type="text" value={f9.c11} onChange={(e) => setF9((p) => ({ ...p, c11: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">អ្នកប្រើប្រាស់ / បន្ទប់</label>
                  <input type="text" value={f9.c12} onChange={(e) => setF9((p) => ({ ...p, c12: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">ស្លាកសំគាល់លើសម្ភារៈ (ទុកទទេដើម្បីបង្កើតស្វ័យប្រវត្តិ)</label>
                  <input type="text" value={f9.c13} onChange={(e) => setF9((p) => ({ ...p, c13: e.target.value }))} placeholder="ឧ. SRN-PROP-2026-0001" className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono" />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 py-3.5 px-5 rounded-2xl bg-blue-700 hover:bg-blue-800 text-white font-extrabold text-sm shadow-lg disabled:opacity-60 transition"
            >
              {submitting ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
              <span>{submitting ? 'កំពុងបញ្ជូនទិន្នន័យ...' : `ផ្ញើបញ្ចូលក្នុង${activeTabMeta.short}`}</span>
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
