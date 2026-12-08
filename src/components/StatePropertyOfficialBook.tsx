import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import * as XLSX from 'xlsx';
import type { Employee, OrgInfo, StatePropertyBookData, StatePropertyItem, UserSession } from '../types';
import { apiGet, apiPost } from '../utils/api';
import { getTodayYMDLocal, toKhmerNum } from '../utils/khmer';
import { exportElementAsJpg, exportElementToPdf } from '../utils/export';
import { useUi } from './UiFeedback';
import { confirmClearModuleAfterExport } from '../utils/exportClear';
import { KhmerDateInput } from './KhmerDateInput';
import { StaffSignatureBlock } from './StaffSignatureBlock';
import type { PropQrFormId } from './StatePropertyQrFormPortal';

const STORAGE_KEY = 'moeys_school_inventory_v1';

interface SheetDef {
  id: number;
  name: string;
  hasTable: boolean;
  orientation: 'portrait' | 'landscape';
}

const SHEETS: SheetDef[] = [
  { id: 1, name: '1-គម្របមុខ', hasTable: false, orientation: 'landscape' },
  { id: 2, name: '2-បញ្ជីឈ្មោះអង្គភាព', hasTable: true, orientation: 'landscape' },
  { id: 3, name: '4-តារាងដី និងអគារ', hasTable: true, orientation: 'landscape' },
  { id: 4, name: '5-សលាកប័ត្រលម្អិតអំពីដី', hasTable: false, orientation: 'landscape' },
  { id: 5, name: '6-សលាកប័ត្រលម្អិតអំពីអគារ', hasTable: false, orientation: 'landscape' },
  { id: 6, name: '7-តារាងបច្ចេកទេសនិងឧស្សាហកម្ម', hasTable: true, orientation: 'landscape' },
  { id: 7, name: '8-តារាងយានយន្តនិងគ្រឿងចក្រ', hasTable: true, orientation: 'landscape' },
  { id: 8, name: '9-តារាងសម្ភារៈ និងសង្ហារឹម', hasTable: true, orientation: 'landscape' },
  { id: 9, name: 'ហត្ថលេខាផ្ទៃក្នុង', hasTable: false, orientation: 'landscape' },
  { id: 10, name: '10-ឧបសម្ព័ន្ធកើនឡើង ៥តារាង', hasTable: true, orientation: 'landscape' },
  { id: 11, name: '11-ប្រើប្រាស់រយៈពេលខ្លី ≤១ឆ្នាំ', hasTable: true, orientation: 'portrait' },
  { id: 12, name: '12-តារាងសង្ខេបតម្លៃ (I–IV)', hasTable: false, orientation: 'landscape' },
  { id: 13, name: '13-ឧបសម្ព័ន្ធថយចុះ/ជម្រះ ៥តារាង', hasTable: true, orientation: 'landscape' },
  { id: 14, name: '14-តារាងពិនិត្យតាមដាន DMSP', hasTable: false, orientation: 'portrait' },
  { id: 15, name: '15-កិច្ចសន្យាស្នាក់នៅបណ្តោះអាសន្ន', hasTable: false, orientation: 'portrait' },
];

type AnnexSubKey = 'land' | 'bldg' | 'tech' | 'veh' | 'furn';

type BookTableKey =
  | 's2'
  | 's3'
  | 's6'
  | 's7'
  | 's8'
  | 's_inc_land'
  | 's_inc_bldg'
  | 's_inc_tech'
  | 's_inc_veh'
  | 's_inc_furn'
  | 's_short'
  | 's_val_summary'
  | 's_dec_land'
  | 's_dec_bldg'
  | 's_dec_tech'
  | 's_dec_veh'
  | 's_dec_furn'
  | 'dmsp_land'
  | 'dmsp_bldg'
  | 'dmsp_tech'
  | 'dmsp_veh'
  | 'dmsp_furn';

const ANNEX_SUB_TABS: Array<{ key: AnnexSubKey; label: string }> = [
  { key: 'land', label: 'ដី' },
  { key: 'bldg', label: 'អគារ' },
  { key: 'tech', label: 'បរិក្ខារបច្ចេកទេស' },
  { key: 'veh', label: 'យានយន្ត និងគ្រឿងចក្រ' },
  { key: 'furn', label: 'សម្ភារៈ និងសង្ហារិម' },
];

function stripTagRange(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/-\d{2,3}\s*~\s*\d{2,3}$/, '')
    .trim();
}

const KHMER_DIGITS = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];

function parseFlexibleNumber(str: unknown): number {
  if (!str) return 0;
  let normalized = String(str).trim();
  KHMER_DIGITS.forEach((kd, idx) => {
    normalized = normalized.split(kd).join(String(idx));
  });
  normalized = normalized.replace(/,/g, '').replace(/[^\d.-]/g, '');
  const val = parseFloat(normalized);
  return Number.isNaN(val) ? 0 : val;
}

const DMSP_LAND_LABELS = ['ដីសាលារៀន', 'ដីសកម្មភាព( កសិកម្ម )', 'ដីទំនេរមិនប្រើប្រាស់'];
const DMSP_VEH_LABELS = [
  'រថយន្ត',
  'ម៉ូតូ',
  'ម៉ាស៊ីនភ្លើង',
  'ម៉ាស៊ីនបូមទឹក',
  'ម៉ាស៊ីនកាត់ស្មៅ',
  'ត្រាក់ទ័រ',
  'គោយន្ត',
  'កាណូត',
];
const DMSP_FURN_LABELS = [
  'កុំព្យូទ័រ Desktop',
  'កុំព្យូទ័រ Laptop',
  'ម៉ាស៊ីនព្រីនធ័រ',
  'ម៉ាស៊ីនហ្វូតូកូពី',
  'LCD Projector',
  'តុការិយាល័យ',
  'កៅអីការិយាល័យ',
  'តុប្រជុំ',
  'កៅអីប្រជុំ',
  'តុគ្រូ',
  'កៅអីគ្រូ',
  'ទូដាក់ឯកសារ',
  'តុសិស្ស',
  'កៅអីសិស្ស',
  '',
  '',
];

function createEmptyTableRow(tableKey: BookTableKey, idx: number): Record<string, string> {
  if (tableKey === 's2') {
    return { c1: '', c2: '', c3: idx === 1 ? 'រប' : '', c4: toKhmerNum(idx), c5: '' };
  }
  if (tableKey === 's3' || tableKey === 's8') {
    return {
      c1: toKhmerNum(idx),
      c2: '',
      c3: '',
      c4: '',
      c5: '',
      c6: '',
      c7: '',
      c8: '',
      c9: '',
      c10: '',
      c11: '',
      c12: '',
      c13: '',
    };
  }
  if (tableKey === 's6' || tableKey === 's_inc_tech') {
    return { c1: toKhmerNum(idx), c2: '', c3: '', c4: '', c5: '', c6: '', c7: '', c8: '', c9: '' };
  }
  if (tableKey === 's7' || tableKey === 's_inc_veh' || tableKey === 's_dec_veh') {
    return {
      c1: toKhmerNum(idx),
      c2: '',
      c3: '',
      c4: '',
      id_maker: '',
      id_model: '',
      ch_year: '',
      ch_hp: '',
      ch_chassis: '',
      ch_engine: '',
      ch_plate: '',
      ch_other: '',
      c7: '',
      c8: '',
      c9: '',
      c10: '',
    };
  }
  if (
    tableKey === 's_inc_land' ||
    tableKey === 's_inc_bldg' ||
    tableKey === 's_inc_furn' ||
    tableKey === 's_dec_land' ||
    tableKey === 's_dec_tech'
  ) {
    return {
      c1: toKhmerNum(idx),
      c2: '',
      c3: '',
      c4: '',
      c5: '',
      c6: '',
      c7: '',
      c8: '',
      c9: '',
      c10: '',
    };
  }
  if (tableKey === 's_dec_bldg') {
    return {
      c1: toKhmerNum(idx),
      c2: '',
      c3: '',
      c4: '',
      c5: '',
      c6: '',
      c7: '',
      c8: '',
      c9: '',
      c10: '',
      c11: '',
    };
  }
  if (tableKey === 's_dec_furn') {
    return {
      c1: toKhmerNum(idx),
      c2: '',
      c3: '',
      c4: '',
      c5: '',
      c6: '',
      c7: '',
      c8: '',
      c9: '',
      c10: '',
      c11: '',
      c12: '',
      c13: '',
    };
  }
  if (tableKey === 's_short') {
    return { c1: toKhmerNum(idx), c2: '', c3: '', c4: '', c5: '', c6: '', c7: '' };
  }
  if (tableKey === 'dmsp_land' || tableKey === 'dmsp_bldg') {
    return {
      c1: toKhmerNum(idx),
      c2: DMSP_LAND_LABELS[idx - 1] || '',
      c3: '',
      c4: '',
      c5: '',
      c6: '',
      c7: '',
      c8: '',
      c9: '',
      c10: '',
      c11: '',
      c12: '',
      c13: '',
    };
  }
  if (tableKey === 'dmsp_tech') {
    return {
      c1: toKhmerNum(idx),
      c2: idx === 1 ? 'ម៉ាស៊ីនភ្លើងកម្លាំង១៥០KWA' : '',
      c3: '',
      c4: '',
      c5: '',
      c6: '',
      c7: '',
      c8: '',
      c9: '',
      c10: '',
    };
  }
  if (tableKey === 'dmsp_veh') {
    return {
      c1: toKhmerNum(idx),
      c2: DMSP_VEH_LABELS[idx - 1] || '',
      c3: '',
      c4: '',
      c5: '',
      c6: '',
      c7: '',
      c8: '',
      c9: '',
      c10: '',
    };
  }
  if (tableKey === 'dmsp_furn') {
    return {
      c1: String(idx),
      c2: DMSP_FURN_LABELS[idx - 1] || '',
      c3: '',
      c4: '',
      c5: '',
      c6: '',
      c7: '',
      c8: '',
      c9: '',
      c10: '',
      c11: '',
    };
  }
  return { no: '', label: '', val: '', note: '' };
}

function makeDefaultRows(tableKey: BookTableKey): Array<Record<string, string>> {
  if (tableKey === 's_val_summary') {
    return [
      { no: 'I', label: 'អចលនទ្រព្យ ( ដី និងអគារ )', val: '', note: '' },
      { no: '១', label: 'ដី', val: '', note: '' },
      { no: '២', label: 'អគារ', val: '', note: '' },
      { no: 'II', label: 'សម្ភារបរិក្ខារបច្ចេកទេស និងឧស្សាហកម្ម', val: '', note: '' },
      { no: 'III', label: 'យានយន្ត និងគ្រឿងចក្រ', val: '', note: '' },
      { no: 'IV', label: 'សម្ភារៈ និងសង្ហារិម', val: '', note: '' },
      { no: 'សរុបរួម', label: 'សរុបរួម', val: '', note: '' },
    ];
  }
  const counts: Record<BookTableKey, number> = {
    s2: 5,
    s3: 3,
    s6: 6,
    s7: 2,
    s8: 8,
    s_inc_land: 3,
    s_inc_bldg: 3,
    s_inc_tech: 3,
    s_inc_veh: 2,
    s_inc_furn: 6,
    s_short: 6,
    s_val_summary: 7,
    s_dec_land: 3,
    s_dec_bldg: 3,
    s_dec_tech: 3,
    s_dec_veh: 2,
    s_dec_furn: 6,
    dmsp_land: 3,
    dmsp_bldg: 3,
    dmsp_tech: 2,
    dmsp_veh: 8,
    dmsp_furn: 16,
  };
  const count = counts[tableKey] || 3;
  return Array.from({ length: count }, (_, i) => createEmptyTableRow(tableKey, i + 1));
}

function buildDefaultFields(orgInfo: OrgInfo): Record<string, string | boolean> {
  const yearKh = toKhmerNum(new Date().getFullYear());
  const prov = (orgInfo.province || '').replace(/^ខេត្ត\s*/, '').trim();
  const dist = (orgInfo.district || '').replace(/^ស្រុក\s*/, '').trim();
  const school = (orgInfo.orgName || '').trim();
  return {
    s1_province: prov,
    s1_district: dist,
    s1_school: school,
    s1_year: yearKh,
    s1_footer_school: school,
    s1_footer_year: yearKh,
    s2_province: prov,
    s2_district: dist,
    s2_school: school,
    s3_province: prov,
    s3_district: dist,
    s3_school: school,
    s3_type: 'រប',
    s4_province: prov,
    s4_district: dist,
    s4_school: school,
    s4_type: 'រប',
    s5_province: prov,
    s5_district: dist,
    s5_school: school,
    s5_type: 'រប',
    s6_province: prov,
    s6_district: dist,
    s6_school: school,
    s6_type: 'រប',
    s7_province: prov,
    s7_district: dist,
    s7_school: school,
    s7_type: 'រប',
    s8_province: prov,
    s8_district: dist,
    s8_school: school,
    s8_type: 'រប',
    s9_year: yearKh,
    s9_province: prov,
    s9_district: dist,
    s9_school: school,
    s9_type: 'រប',
    s10_year: yearKh,
    s10_province: prov,
    s10_school: school,
    s11_year: yearKh,
    s11_province: prov,
    s11_school: school,
    s12_year: yearKh,
    s12_province: prov,
    s12_school: school,
    s13_year: yearKh,
    s13_province: prov,
    s13_school: school,
    dmsp_province: prov,
    dmsp_school: school,
    dmsp_year: yearKh,
    contract_province: prov,
    contract_unit: school,
    contract_seen_year: yearKh,
    contract_sign_year: yearKh,
  };
}

function buildDefaultBuildingSheet(
  orgInfo: OrgInfo,
  bldgIndex = 1,
  totalBuildings = 1
): Record<string, string | boolean> {
  const prov = (orgInfo.province || '').replace(/^ខេត្ត\s*/, '').trim();
  const dist = (orgInfo.district || '').replace(/^ស្រុក\s*/, '').trim();
  const school = (orgInfo.orgName || '').trim();
  return {
    s5_province: prov,
    s5_type: 'រប',
    s5_district: dist,
    s5_school: school,
    s5_bldg_no1: toKhmerNum(bldgIndex),
    s5_bldg_no2: toKhmerNum(totalBuildings),
  };
}

function buildDefaultBook(orgInfo: OrgInfo): StatePropertyBookData {
  return {
    fields: buildDefaultFields(orgInfo),
    buildingSheets: [buildDefaultBuildingSheet(orgInfo, 1, 1)],
    tables: {
      s2: makeDefaultRows('s2'),
      s3: makeDefaultRows('s3'),
      s6: makeDefaultRows('s6'),
      s7: makeDefaultRows('s7'),
      s8: makeDefaultRows('s8'),
      s_inc_land: makeDefaultRows('s_inc_land'),
      s_inc_bldg: makeDefaultRows('s_inc_bldg'),
      s_inc_tech: makeDefaultRows('s_inc_tech'),
      s_inc_veh: makeDefaultRows('s_inc_veh'),
      s_inc_furn: makeDefaultRows('s_inc_furn'),
      s_short: makeDefaultRows('s_short'),
      s_val_summary: makeDefaultRows('s_val_summary'),
      s_dec_land: makeDefaultRows('s_dec_land'),
      s_dec_bldg: makeDefaultRows('s_dec_bldg'),
      s_dec_tech: makeDefaultRows('s_dec_tech'),
      s_dec_veh: makeDefaultRows('s_dec_veh'),
      s_dec_furn: makeDefaultRows('s_dec_furn'),
      dmsp_land: makeDefaultRows('dmsp_land'),
      dmsp_bldg: makeDefaultRows('dmsp_bldg'),
      dmsp_tech: makeDefaultRows('dmsp_tech'),
      dmsp_veh: makeDefaultRows('dmsp_veh'),
      dmsp_furn: makeDefaultRows('dmsp_furn'),
    },
  };
}

function escapePrintHtml(str: string): string {
  return String(str ?? '').replace(/[&<>"']/g, (m) => {
    switch (m) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

const QR_FORM_CARDS: Array<{
  id: PropQrFormId | 'all';
  badge: string;
  title: string;
  desc: string;
  color: string;
}> = [
  {
    id: '5',
    badge: 'តារាងទី ៥',
    title: '5-សលាកប័ត្រលម្អិតអំពីដី',
    desc: 'ស្កែនដើម្បីបំពេញ/កែប្រែព័ត៌មានដី ព្រំប្រទល់ របង ទឹក អគ្គិសនី និងលេខសុរិយោដី',
    color: '#047857',
  },
  {
    id: '6',
    badge: 'តារាងទី ៦',
    title: '6-សលាកប័ត្រលម្អិតអំពីអគារ',
    desc: 'ស្កែនដើម្បីបន្ថែមសន្លឹកអគារថ្មី (១សន្លឹក=១អគារ) ទំហំ ផ្ទៃក្រឡា និងស្ថានភាពអគារ',
    color: '#1d4ed8',
  },
  {
    id: '7',
    badge: 'តារាងទី ៧',
    title: '7-តារាងបរិក្ខារបច្ចេកទេស និងឧស្សាហកម្ម',
    desc: 'ស្កែនដើម្បីបញ្ចូលម៉ាស៊ីនភ្លើង ម៉ាស៊ីនបូមទឹក និងឧបករណ៍បច្ចេកទេសផ្សេងៗ',
    color: '#6d28d9',
  },
  {
    id: '8',
    badge: 'តារាងទី ៨',
    title: '8-តារាងយានយន្ត និងគ្រឿងចក្រ',
    desc: 'ស្កែនដើម្បីបញ្ចូលរថយន្ត ម៉ូតូ ឬគ្រឿងចក្រ (លេខតួ លេខម៉ាស៊ីន ផ្លាកលេខ)',
    color: '#b45309',
  },
  {
    id: '9',
    badge: 'តារាងទី ៩',
    title: '9-តារាងសម្ភារៈ និងសង្ហារិម',
    desc: 'ស្កែនដើម្បីបញ្ចូលតុ កៅអី កុំព្យូទ័រ ព្រីនធ័រ និងបង្កើតស្លាក QR សម្ភារៈស្វ័យប្រវត្តិ',
    color: '#0f766e',
  },
  {
    id: 'all',
    badge: 'រួមទាំង ៥ តារាង',
    title: 'QR រួមសម្រាប់បំពេញតារាងទី ៥ – ៩ ទាំងអស់',
    desc: 'ស្កែន QR តែមួយអាចប្តូរជ្រើសរើសបំពេញបានទាំងតារាងទី ៥, ៦, ៧, ៨ និង ៩',
    color: '#1e293b',
  },
];

const OFFICIAL_SCOPED_CSS = `
.moeys-book-scope {
  font-family: 'Khmer OS Siemreap', 'Siemreap', serif;
  background-color: #e5e7eb;
  color: #000000;
}
.moeys-book-scope .font-moul { font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif; font-weight: normal; }
.moeys-book-scope .font-body { font-family: 'Khmer OS Siemreap', 'Siemreap', serif; }
.moeys-book-scope .sheet-wrapper {
  display: none;
  justify-content: center;
  padding: 24px 12px 60px 12px;
  overflow-x: auto;
}
.moeys-book-scope .sheet-wrapper.active {
  display: flex;
}
.moeys-book-scope .paper {
  background: #ffffff;
  box-shadow: 0 10px 25px rgba(0, 0, 0, 0.15);
  box-sizing: border-box;
  position: relative;
  color: #000000;
  flex-shrink: 0;
}
.moeys-book-scope .paper-portrait {
  width: 210mm;
  min-height: 297mm;
  padding: 15mm 15mm 15mm 15mm;
}
.moeys-book-scope .paper-landscape {
  width: 297mm;
  min-height: 210mm;
  padding: 12mm 12mm 12mm 12mm;
}
.moeys-book-scope table.official-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  line-height: 1.4;
  color: #000000;
}
.moeys-book-scope table.official-table th,
.moeys-book-scope table.official-table td {
  border: 1px solid #000000;
  padding: 4px 5px;
  vertical-align: middle;
  color: #000000;
}
.moeys-book-scope table.official-table th {
  background-color: #f8fafc;
  font-weight: 700;
  text-align: center;
}
.moeys-book-scope .doc-input {
  background: transparent;
  border: none;
  border-bottom: 1px dotted #4b5563;
  font-family: inherit;
  font-size: inherit;
  color: #000000;
  padding: 1px 4px;
  outline: none;
  transition: background-color 0.15s, border-color 0.15s;
}
.moeys-book-scope .doc-input:hover,
.moeys-book-scope .doc-input:focus {
  background-color: #fef9c3;
  border-bottom-color: #2563eb;
}
.moeys-book-scope .cell-input {
  width: 100%;
  background: transparent;
  border: none;
  font-family: inherit;
  font-size: inherit;
  color: #000000;
  padding: 2px;
  outline: none;
  resize: none;
}
.moeys-book-scope .cell-input:hover,
.moeys-book-scope .cell-input:focus {
  background-color: #fef9c3;
}
.moeys-book-scope .doc-checkbox-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  user-select: none;
  color: #000000;
}
.moeys-book-scope .doc-checkbox {
  appearance: none;
  -webkit-appearance: none;
  width: 15px;
  height: 15px;
  border: 1.5px solid #000000;
  background: #ffffff;
  display: inline-grid;
  place-content: center;
  cursor: pointer;
  flex-shrink: 0;
}
.moeys-book-scope .doc-checkbox::before {
  content: "✓";
  font-size: 12px;
  font-weight: bold;
  color: #000000;
  transform: scale(0);
  transition: 0.1s transform ease-in-out;
  line-height: 1;
}
.moeys-book-scope .doc-checkbox:checked::before {
  transform: scale(1);
}
.moeys-book-scope .cover-outer-border {
  border: 4px double #000000;
  padding: 6px;
  height: 100%;
  min-height: 186mm;
  display: flex;
  flex-direction: column;
}
.moeys-book-scope .cover-inner-border {
  border: 1px solid #000000;
  padding: 20px 26px;
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.moeys-book-scope .motto {
  text-align: center;
  font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif;
  font-size: 13px;
  line-height: 1.55;
  color: #000000;
}
.moeys-book-scope .ornament {
  font-size: 11px;
  letter-spacing: 3px;
  color: #334155;
  margin-top: 2px;
}
.moeys-book-scope .meta-grid {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 8px;
}
.moeys-book-scope .meta-table {
  border-collapse: collapse;
  font-size: 11.5px;
  line-height: 1.5;
}
.moeys-book-scope .meta-table td {
  padding: 1.5px 2px;
  vertical-align: baseline;
  border: none !important;
}
.moeys-book-scope .meta-table .meta-label {
  font-weight: 700;
  white-space: nowrap;
}
.moeys-book-scope .cover-title-red {
  font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif;
  color: #b91c1c;
  font-size: 40px;
  line-height: 1.25;
  margin-bottom: 6px;
}
.moeys-book-scope .cover-subtitle {
  font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif;
  font-size: 20px;
  line-height: 1.5;
  color: #000000;
}
.moeys-book-scope .cover-school {
  font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif;
  font-size: 16px;
  color: #1e3a8a;
}
.moeys-book-scope .sig-footer {
  display: flex;
  justify-content: flex-end;
  margin-top: 14px;
  page-break-inside: avoid;
  break-inside: avoid;
}
.moeys-book-scope .sig-box {
  width: 320px;
  text-align: center;
  font-size: 11.5px;
  line-height: 1.55;
}
.moeys-book-scope .footnote {
  margin-top: 8px;
  font-size: 10.5px;
  line-height: 1.5;
  color: #1e293b;
}
.moeys-book-scope .page-code {
  text-align: right;
  font-size: 10px;
  font-weight: 700;
  color: #475569;
  margin-top: 10px;
}
.moeys-book-scope .dotted-line {
  border-bottom: 1px dotted #4b5563;
  display: inline-block;
  min-width: 80px;
}
.moeys-book-scope .tabs-scroll::-webkit-scrollbar { height: 6px; }
.moeys-book-scope .tabs-scroll::-webkit-scrollbar-thumb { background: #9ca3af; border-radius: 3px; }
.moeys-book-scope .row-del-btn { opacity: 0.45; transition: opacity 0.15s; }
.moeys-book-scope tr:hover .row-del-btn { opacity: 1; }
.moeys-book-scope .section-bar {
  background: #e2e8f0;
  border: 1.5px solid #000000;
  padding: 4px 8px;
  font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif;
  font-size: 12px;
  margin-top: 10px;
  margin-bottom: 4px;
}
.moeys-book-scope .v-head {
  height: 78px;
  vertical-align: middle;
  text-align: center;
  padding: 2px 1px !important;
}
.moeys-book-scope .v-text {
  writing-mode: vertical-rl;
  transform: rotate(180deg);
  display: inline-block;
  white-space: normal;
  line-height: 1.15;
  font-size: 10px;
  max-height: 72px;
}
.moeys-book-scope .annex-sub-hidden {
  display: none;
}
`;

interface Props {
  user: UserSession;
  orgInfo: OrgInfo;
  canEdit: boolean;
  qrItems: StatePropertyItem[];
  staffList?: Employee[];
  stampUrl?: string;
  initialSheetId?: number;
  bookVersion?: number;
  onPushSheet8ToQr: (rows: Array<Record<string, string>>) => Promise<void>;
  onPrintSingleRowQr: (row: Record<string, string>, rowIndex: number) => Promise<void>;
  onPreviewQrForm?: (formId: PropQrFormId, token: string) => void;
  onOpenFinanceImport?: () => void;
}

export function StatePropertyOfficialBook({
  user,
  orgInfo,
  canEdit,
  qrItems,
  staffList = [],
  stampUrl,
  initialSheetId,
  bookVersion = 0,
  onPushSheet8ToQr,
  onPrintSingleRowQr,
  onPreviewQrForm,
  onOpenFinanceImport,
}: Props) {
  const { notify, confirmAction } = useUi();
  const [currentSheetId, setCurrentSheetId] = useState<number>(initialSheetId || 1);
  const [activeBuildingIdx, setActiveBuildingIdx] = useState<number>(0);
  const [incTab, setIncTab] = useState<AnnexSubKey>('land');
  const [decTab, setDecTab] = useState<AnnexSubKey>('land');
  const [book, setBook] = useState<StatePropertyBookData>(() => buildDefaultBook(orgInfo));
  const [saveStatus, setSaveStatus] = useState<string>('• រួចរាល់');
  const [resetModalOpen, setResetModalOpen] = useState<boolean>(false);
  const [syncingQr, setSyncingQr] = useState<boolean>(false);
  const [refreshingBook, setRefreshingBook] = useState<boolean>(false);

  // QR Code Forms 5–9 Modal state
  const [qrFormsModalOpen, setQrFormsModalOpen] = useState<boolean>(false);
  const [qrImages, setQrImages] = useState<Record<string, string>>({});
  const [rotatingToken, setRotatingToken] = useState<boolean>(false);
  const [exportingBook, setExportingBook] = useState<'pdf' | 'jpg' | null>(null);

  const bookRef = useRef<StatePropertyBookData>(book);
  bookRef.current = book;
  const saveTimerRef = useRef<number | null>(null);
  const sheetsContainerRef = useRef<HTMLDivElement | null>(null);

  const orgInfoRef = useRef(orgInfo);
  orgInfoRef.current = orgInfo;
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  const mergeWithDefaults = useCallback(
    (raw: Partial<StatePropertyBookData> | null): StatePropertyBookData => {
      const curOrg = orgInfoRef.current;
      const defaults = buildDefaultBook(curOrg);
      if (!raw) return defaults;
      const mergedFields: Record<string, string | boolean> = { ...defaults.fields };
      if (raw.fields && typeof raw.fields === 'object') {
        Object.entries(raw.fields).forEach(([k, v]) => {
          if (v !== '' && v !== undefined && v !== null) mergedFields[k] = v;
        });
      }

      // Migrate buildingSheets or legacy s5_* fields into buildingSheets[]
      let buildingSheets: Array<Record<string, string | boolean>> = [];
      if (Array.isArray(raw.buildingSheets) && raw.buildingSheets.length > 0) {
        buildingSheets = raw.buildingSheets.map((b, i) => ({
          ...buildDefaultBuildingSheet(curOrg, i + 1, raw.buildingSheets!.length),
          ...b,
        }));
      } else {
        const legacySheet = buildDefaultBuildingSheet(curOrg, 1, 1);
        Object.entries(mergedFields).forEach(([k, v]) => {
          if (k.startsWith('s5_')) legacySheet[k] = v;
        });
        buildingSheets = [legacySheet];
      }

      const t = raw.tables || ({} as StatePropertyBookData['tables']);
      const pickRows = (key: BookTableKey) => {
        const arr = t[key];
        return Array.isArray(arr) && arr.length > 0 ? arr : defaults.tables[key] || makeDefaultRows(key);
      };
      return {
        fields: mergedFields,
        buildingSheets,
        tables: {
          s2: pickRows('s2'),
          s3: pickRows('s3'),
          s6: pickRows('s6'),
          s7: pickRows('s7'),
          s8: pickRows('s8'),
          s_inc_land: pickRows('s_inc_land'),
          s_inc_bldg: pickRows('s_inc_bldg'),
          s_inc_tech: pickRows('s_inc_tech'),
          s_inc_veh: pickRows('s_inc_veh'),
          s_inc_furn: pickRows('s_inc_furn'),
          s_short: pickRows('s_short'),
          s_val_summary: pickRows('s_val_summary'),
          s_dec_land: pickRows('s_dec_land'),
          s_dec_bldg: pickRows('s_dec_bldg'),
          s_dec_tech: pickRows('s_dec_tech'),
          s_dec_veh: pickRows('s_dec_veh'),
          s_dec_furn: pickRows('s_dec_furn'),
          dmsp_land: pickRows('dmsp_land'),
          dmsp_bldg: pickRows('dmsp_bldg'),
          dmsp_tech: pickRows('dmsp_tech'),
          dmsp_veh: pickRows('dmsp_veh'),
          dmsp_furn: pickRows('dmsp_furn'),
        },
        formQrToken: raw.formQrToken,
        updatedAt: raw.updatedAt,
        updatedBy: raw.updatedBy,
      };
    },
    []
  );

  const loadFromServer = useCallback(
    async (showNotice = false) => {
      if (showNotice) setRefreshingBook(true);
      let localParsed: Partial<StatePropertyBookData> | null = null;
      try {
        const rawLocal = localStorage.getItem(STORAGE_KEY);
        if (rawLocal) localParsed = JSON.parse(rawLocal);
      } catch {
        // ignore bad local JSON
      }

      try {
        const res = await apiGet<{ success: boolean; book?: StatePropertyBookData | null }>(
          '/api/state-properties/book'
        );
        if (res.success && res.book) {
          const merged = mergeWithDefaults(res.book);
          setBook(merged);
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
          } catch {
            // ignore storage quota error
          }
          setActiveBuildingIdx((prev) =>
            Math.min(prev, Math.max(0, (merged.buildingSheets?.length || 1) - 1))
          );
          setSaveStatus('• បានផ្ទុកពីប្រព័ន្ធ');
          if (showNotice) notifyRef.current('បានទាញទិន្នន័យសៀវភៅទ្រព្យសម្បត្តិរដ្ឋថ្មីបំផុតពីម៉ាស៊ីនមេ!', 'success');
          return;
        }
      } catch {
        // fallback to localStorage
      } finally {
        if (showNotice) setRefreshingBook(false);
      }

      if (localParsed) {
        setBook(mergeWithDefaults(localParsed));
      } else {
        setBook(buildDefaultBook(orgInfoRef.current));
      }
    },
    [mergeWithDefaults]
  );

  useEffect(() => {
    void loadFromServer(false);
  }, [loadFromServer, bookVersion]);

  useEffect(() => {
    if (initialSheetId && initialSheetId >= 1 && initialSheetId <= 15) {
      setCurrentSheetId(initialSheetId);
    }
  }, [initialSheetId, bookVersion]);

  const persistBook = useCallback(
    async (dataToSave: StatePropertyBookData, showToastMsg = false) => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(dataToSave));
      } catch {
        // ignore storage quota error
      }
      if (canEdit) {
        try {
          const res = await apiPost<{ success: boolean; message?: string }>('/api/state-properties/book/save', {
            isAdmin: user.isAdmin,
            isLeader: canEdit,
            updatedBy: user.nameKh,
            book: dataToSave,
          });
          if (res.success) {
            setSaveStatus('• បានរក្សាទុក');
            if (showToastMsg) notify('បានរក្សាទុកសៀវភៅទ្រព្យសម្បត្តិរដ្ឋដោយជោគជ័យ!', 'success');
          } else {
            setSaveStatus('• រក្សាទុកក្នុងឧបករណ៍');
            if (showToastMsg) notify(res.message || 'បានរក្សាទុកក្នុងឧបករណ៍!', 'warning');
          }
        } catch {
          setSaveStatus('• រក្សាទុកក្នុងឧបករណ៍');
          if (showToastMsg) notify('បានរក្សាទុកក្នុងឧបករណ៍ (មិនអាចភ្ជាប់ម៉ាស៊ីនមេ)!', 'warning');
        }
      } else {
        setSaveStatus('• រក្សាទុកក្នុងឧបករណ៍');
        if (showToastMsg) notify('បានរក្សាទុកទិន្នន័យដោយជោគជ័យ!', 'success');
      }
    },
    [canEdit, notify, user.isAdmin, user.nameKh]
  );

  const scheduleAutoSave = useCallback(
    (nextBook: StatePropertyBookData) => {
      setSaveStatus('• កំពុងរក្សាទុក...');
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        void persistBook(nextBook, false);
      }, 550);
    },
    [persistBook]
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const getField = (key: string): string => {
    const v = book.fields[key];
    return typeof v === 'string' ? v : '';
  };

  const getBool = (key: string): boolean => Boolean(book.fields[key]);

  const setField = (key: string, value: string | boolean) => {
    setBook((prev) => {
      const nextFields: Record<string, string | boolean> = { ...prev.fields, [key]: value };
      const next: StatePropertyBookData = { ...prev, fields: nextFields };
      scheduleAutoSave(next);
      return next;
    });
  };

  // Multi-Building Sheet helpers (Sheet 5: 6-សលាកប័ត្រលម្អិតអំពីអគារ -> 1 sheet = 1 building)
  const buildingSheets = useMemo(() => {
    if (Array.isArray(book.buildingSheets) && book.buildingSheets.length > 0) {
      return book.buildingSheets;
    }
    return [buildDefaultBuildingSheet(orgInfo, 1, 1)];
  }, [book.buildingSheets, orgInfo]);

  const setBuildingField = (bIdx: number, key: string, value: string | boolean) => {
    setBook((prev) => {
      const currentList =
        Array.isArray(prev.buildingSheets) && prev.buildingSheets.length > 0
          ? [...prev.buildingSheets]
          : [buildDefaultBuildingSheet(orgInfo, 1, 1)];
      const cur = { ...(currentList[bIdx] || buildDefaultBuildingSheet(orgInfo, bIdx + 1, currentList.length)) };
      cur[key] = value;
      if (key === 's5_width' || key === 's5_length') {
        const w = parseFlexibleNumber(key === 's5_width' ? value : cur.s5_width);
        const l = parseFlexibleNumber(key === 's5_length' ? value : cur.s5_length);
        if (w > 0 && l > 0) {
          const area = w * l;
          cur.s5_area = Number.isInteger(area) ? String(area) : area.toFixed(2);
        }
      }
      currentList[bIdx] = cur;
      const next: StatePropertyBookData = { ...prev, buildingSheets: currentList };
      scheduleAutoSave(next);
      return next;
    });
  };

  const addBuildingSheet = (duplicateFromIdx?: number) => {
    setBook((prev) => {
      const currentList =
        Array.isArray(prev.buildingSheets) && prev.buildingSheets.length > 0
          ? [...prev.buildingSheets]
          : [buildDefaultBuildingSheet(orgInfo, 1, 1)];
      const nextTotal = currentList.length + 1;
      const totalKh = toKhmerNum(nextTotal);
      const baseSheet: Record<string, string | boolean> =
        typeof duplicateFromIdx === 'number' && currentList[duplicateFromIdx]
          ? { ...currentList[duplicateFromIdx] }
          : {
              ...buildDefaultBuildingSheet(orgInfo, nextTotal, nextTotal),
              s5_province: String(currentList[0]?.s5_province || ''),
              s5_type: String(currentList[0]?.s5_type || 'រប'),
              s5_district: String(currentList[0]?.s5_district || ''),
              s5_school: String(currentList[0]?.s5_school || ''),
              s5_land_no: String(currentList[0]?.s5_land_no || ''),
              s5_loc_prov: String(currentList[0]?.s5_loc_prov || ''),
              s5_loc_dist: String(currentList[0]?.s5_loc_dist || ''),
            };
      baseSheet.s5_bldg_no1 = toKhmerNum(nextTotal);
      baseSheet.s5_bldg_no2 = totalKh;

      const updatedList = [...currentList, baseSheet].map((b) => ({
        ...b,
        s5_bldg_no2: totalKh,
      }));
      const next: StatePropertyBookData = { ...prev, buildingSheets: updatedList };
      scheduleAutoSave(next);
      setActiveBuildingIdx(updatedList.length - 1);
      return next;
    });
    notify('បានបន្ថែមសន្លឹកសលាកប័ត្រអគារថ្មីជោគជ័យ!', 'success');
  };

  const removeBuildingSheet = (bIdx: number) => {
    if (buildingSheets.length <= 1) {
      notify('ត្រូវរក្សាទុកយ៉ាងហោចណាស់ ១ សន្លឹកអគារ!', 'warning');
      return;
    }
    setBook((prev) => {
      const currentList = [...(prev.buildingSheets || [])].filter((_, idx) => idx !== bIdx);
      const totalKh = toKhmerNum(currentList.length);
      const renumbered = currentList.map((b, i) => ({
        ...b,
        s5_bldg_no1: toKhmerNum(i + 1),
        s5_bldg_no2: totalKh,
      }));
      const next: StatePropertyBookData = { ...prev, buildingSheets: renumbered };
      scheduleAutoSave(next);
      return next;
    });
    setActiveBuildingIdx((prev) => Math.max(0, Math.min(prev, buildingSheets.length - 2)));
    notify('បានលុបសន្លឹកអគារនេះរួចរាល់!', 'info');
  };

  // Build QR Form URLs & generate QR data URLs when QR modal opens
  const buildFormQrUrl = useCallback(
    (formId: PropQrFormId | 'all') => {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const token = book.formQrToken || '';
      return `${origin}/?propform=${encodeURIComponent(formId)}&token=${encodeURIComponent(token)}`;
    },
    [book.formQrToken]
  );

  useEffect(() => {
    if (!qrFormsModalOpen) return;
    let alive = true;
    const gen = async () => {
      const nextImgs: Record<string, string> = {};
      for (const card of QR_FORM_CARDS) {
        try {
          nextImgs[card.id] = await QRCode.toDataURL(buildFormQrUrl(card.id), {
            width: 240,
            margin: 1,
            errorCorrectionLevel: 'M',
            color: { dark: '#0f172a', light: '#ffffff' },
          });
        } catch {
          nextImgs[card.id] = '';
        }
      }
      if (alive) setQrImages(nextImgs);
    };
    void gen();
    return () => {
      alive = false;
    };
  }, [qrFormsModalOpen, buildFormQrUrl]);

  const handleRotateQrToken = async () => {
    if (!canEdit) {
      notify('មានតែគណៈគ្រប់គ្រង ឬ Admin ប៉ុណ្ណោះដែលអាចប្តូរកូដ QR សុវត្ថិភាពបាន!', 'warning');
      return;
    }
    setRotatingToken(true);
    try {
      const res = await apiPost<{ success: boolean; formQrToken?: string; message?: string }>(
        '/api/state-properties/book/rotate-token',
        { isAdmin: user.isAdmin, isLeader: canEdit }
      );
      if (res.success && res.formQrToken) {
        setBook((prev) => ({ ...prev, formQrToken: res.formQrToken }));
        notify(res.message || 'បានប្តូរកូដ QR សុវត្ថិភាពថ្មីជោគជ័យ!', 'success');
      } else {
        notify(res.message || 'មិនអាចប្តូរកូដ QR បានទេ!', 'error');
      }
    } finally {
      setRotatingToken(false);
    }
  };

  const handlePrintQrFormsPosterA4 = async () => {
    const cardsHtml = QR_FORM_CARDS.map((c) => {
      const img = qrImages[c.id] || '';
      return `
        <div class="qr-box">
          <div class="qr-badge" style="background:${c.color};">${escapePrintHtml(c.badge)}</div>
          <div class="qr-title">${escapePrintHtml(c.title)}</div>
          ${img ? `<img src="${img}" alt="QR" class="qr-img" />` : ''}
          <div class="qr-desc">${escapePrintHtml(c.desc)}</div>
        </div>
      `;
    }).join('');

    const htmlDoc = `<!DOCTYPE html><html lang="km"><head><meta charset="utf-8" />
      <title>QR បំពេញទិន្នន័យទ្រព្យសម្បត្តិរដ្ឋ (តារាងទី ៥ – ៩)</title>
      <link href="https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap" rel="stylesheet" />
      <style>
        @page { size: A4 portrait; margin: 10mm; }
        * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        body { margin: 0; font-family: 'Khmer OS Siemreap', 'Siemreap', serif; color: #0f172a; }
        .hdr { text-align: center; margin-bottom: 10px; border-bottom: 2px solid #1e3a8a; padding-bottom: 8px; }
        .hdr-moul { font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif; font-weight: normal; font-size: 16px; color: #1e3a8a; }
        .hdr-sub { font-size: 12px; color: #334155; margin-top: 2px; }
        .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
        .qr-box { border: 1.5px solid #cbd5e1; border-radius: 10px; padding: 10px; text-align: center; page-break-inside: avoid; }
        .qr-badge { display: inline-block; color: #fff; font-size: 11px; font-weight: 700; padding: 2px 12px; border-radius: 999px; margin-bottom: 4px; }
        .qr-title { font-size: 12px; font-weight: 700; color: #0f172a; margin-bottom: 6px; min-height: 28px; display: flex; align-items: center; justify-content: center; }
        .qr-img { width: 42mm; height: 42mm; display: block; margin: 0 auto 6px; }
        .qr-desc { font-size: 10px; color: #475569; line-height: 1.4; }
      </style></head><body>
        <div class="hdr">
          <div class="hdr-moul">QR Code បំពេញទិន្នន័យបញ្ជីសារពើភណ្ឌទ្រព្យសម្បត្តិរដ្ឋ (តារាងទី ៥ – ៩)</div>
          <div class="hdr-sub">${escapePrintHtml(orgInfo.orgName || '')} — សូមស្កែន QR Code តាមតារាងនីមួយៗ ដើម្បីបំពេញទិន្នន័យចូលប្រព័ន្ធផ្ទាល់</div>
        </div>
        <div class="grid">${cardsHtml}</div>
      </body></html>`;

    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.left = '-9999px';
    iframe.style.width = '210mm';
    iframe.style.height = '297mm';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const win = iframe.contentWindow;
    const doc = iframe.contentDocument || win?.document;
    if (!doc || !win) {
      document.body.removeChild(iframe);
      return;
    }
    doc.open();
    doc.write(htmlDoc);
    doc.close();
    const qrImgs = Array.from(doc.images);
    await Promise.race([
      Promise.all(
        qrImgs.map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise<void>((resolve) => {
                img.onload = () => resolve();
                img.onerror = () => resolve();
              })
        )
      ),
      new Promise<void>((resolve) => setTimeout(resolve, 2500)),
    ]);
    await new Promise<void>((resolve) => setTimeout(resolve, 250));
    let qrCleaned = false;
    const cleanupQr = () => {
      if (qrCleaned) return;
      qrCleaned = true;
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    };
    win.addEventListener('afterprint', cleanupQr, { once: true });
    setTimeout(cleanupQr, 15000);
    win.focus();
    win.print();
  };

  const getTableRows = (tableKey: BookTableKey): Array<Record<string, string>> => {
    const arr = book.tables[tableKey];
    return Array.isArray(arr) && arr.length > 0 ? arr : makeDefaultRows(tableKey);
  };

  const updateTableCell = (
    tableKey: BookTableKey,
    rowIndex: number,
    colKey: string,
    value: string
  ) => {
    setBook((prev) => {
      const currentRows = Array.isArray(prev.tables[tableKey])
        ? prev.tables[tableKey]!
        : makeDefaultRows(tableKey);
      const nextRows = currentRows.map((r, idx) => (idx === rowIndex ? { ...r, [colKey]: value } : r));
      const next: StatePropertyBookData = {
        ...prev,
        tables: { ...prev.tables, [tableKey]: nextRows },
      };
      scheduleAutoSave(next);
      return next;
    });
  };

  const getActiveTableKey = (): BookTableKey | null => {
    if (currentSheetId === 2) return 's2';
    if (currentSheetId === 3) return 's3';
    if (currentSheetId === 6) return 's6';
    if (currentSheetId === 7) return 's7';
    if (currentSheetId === 8) return 's8';
    if (currentSheetId === 10) return `s_inc_${incTab}` as BookTableKey;
    if (currentSheetId === 11) return 's_short';
    if (currentSheetId === 13) return `s_dec_${decTab}` as BookTableKey;
    return null;
  };

  const addRowToTable = (tKey: BookTableKey) => {
    setBook((prev) => {
      const currentRows = Array.isArray(prev.tables[tKey])
        ? prev.tables[tKey]!
        : makeDefaultRows(tKey);
      const idx = currentRows.length + 1;
      const newRow = createEmptyTableRow(tKey, idx);
      const next: StatePropertyBookData = {
        ...prev,
        tables: { ...prev.tables, [tKey]: [...currentRows, newRow] },
      };
      scheduleAutoSave(next);
      return next;
    });
  };

  const addRowToCurrentSheet = () => {
    const tKey = getActiveTableKey();
    if (!tKey) return;
    addRowToTable(tKey);
  };

  const removeTableRow = (tableKey: BookTableKey, rowIndex: number) => {
    setBook((prev) => {
      const currentRows = Array.isArray(prev.tables[tableKey])
        ? prev.tables[tableKey]!
        : makeDefaultRows(tableKey);
      if (currentRows.length <= 1) {
        notify('ត្រូវរក្សាទុកយ៉ាងហោចណាស់ ១ ជួរក្នុងតារាង។', 'warning');
        return prev;
      }
      const nextRows = currentRows.filter((_, idx) => idx !== rowIndex);
      const next: StatePropertyBookData = {
        ...prev,
        tables: { ...prev.tables, [tableKey]: nextRows },
      };
      scheduleAutoSave(next);
      return next;
    });
  };

  const sheet8Totals = useMemo(() => {
    let totalQty = 0;
    let totalPrice = 0;
    book.tables.s8.forEach((r) => {
      totalQty += parseFlexibleNumber(r.c8);
      totalPrice += parseFlexibleNumber(r.c9);
    });
    return { totalQty, totalPrice };
  }, [book.tables.s8]);

  const sheet9QrItems = useMemo(
    () => qrItems.filter((it) => !it.sheetType || it.sheetType === '9'),
    [qrItems]
  );

  const handleAutoCalcSummaryValues = () => {
    const s3LandSum = book.tables.s3.reduce((sum, r) => sum + parseFlexibleNumber(r.c5), 0);
    const landVal = s3LandSum > 0 ? s3LandSum : parseFlexibleNumber(getField('s4_value'));
    const s3BldgSum = book.tables.s3.reduce((sum, r) => sum + parseFlexibleNumber(r.c12), 0);
    const bldgSheetSum = buildingSheets.reduce((sum, b) => sum + parseFlexibleNumber(b.s5_total_value), 0);
    const bldgVal = s3BldgSum > 0 ? s3BldgSum : bldgSheetSum;
    const immobileVal = landVal + bldgVal;
    const techVal = book.tables.s6.reduce((sum, r) => sum + parseFlexibleNumber(r.c5), 0);
    const vehVal = book.tables.s7.reduce((sum, r) => sum + parseFlexibleNumber(r.c7), 0);
    const furnVal = sheet8Totals.totalPrice;
    const grandTotal = immobileVal + techVal + vehVal + furnVal;
    const fmt = (n: number) => (n > 0 ? n.toLocaleString('en-US') : '0');

    setBook((prev) => {
      const existing = Array.isArray(prev.tables.s_val_summary) && prev.tables.s_val_summary.length >= 7
        ? prev.tables.s_val_summary
        : makeDefaultRows('s_val_summary');
      const vals = [immobileVal, landVal, bldgVal, techVal, vehVal, furnVal, grandTotal];
      const updated = existing.map((row, i) => ({
        ...row,
        val: fmt(vals[i] ?? 0),
      }));
      const next: StatePropertyBookData = {
        ...prev,
        tables: { ...prev.tables, s_val_summary: updated },
      };
      scheduleAutoSave(next);
      return next;
    });
    notify('បានគណនាតម្លៃសរុបស្វ័យប្រវត្តិពីតារាងទី ៤ – ៩ រួចរាល់!', 'success');
  };

  const handleConfirmResetAll = async () => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    const fresh = buildDefaultBook(orgInfo);
    setBook(fresh);
    setResetModalOpen(false);
    await persistBook(fresh, false);
    notify('បានលុបទិន្នន័យ និងត្រឡប់ទៅទម្រង់ដើមវិញរួចរាល់។', 'success');
  };

  // Pull QR Asset Registry items (Sheet 9 Furniture only) -> Sheet 8 (9-តារាងសម្ភារៈ និងសង្ហារឹម)
  const handlePullFromQrRegistry = () => {
    if (sheet9QrItems.length === 0) {
      notify('មិនទាន់មានទិន្នន័យសម្ភារៈ (តារាងទី ៩) ក្នុងបញ្ជី QR សម្ភារៈទេ!', 'warning');
      return;
    }
    const mappedRows: Array<Record<string, string>> = sheet9QrItems.map((it, idx) => {
      const qty = Math.max(1, Math.floor(Number(it.quantity) || 1));
      const cleanTag = stripTagRange(it.assetTag || '');
      const padLen = qty >= 100 ? 3 : 2;
      const tagDisplay = cleanTag
        ? qty > 1
          ? `${cleanTag}-01 ~ ${String(qty).padStart(padLen, '0')}`
          : cleanTag
        : '';
      return {
        _propId: it.id || '',
        c1: toKhmerNum(idx + 1),
        c2: it.category || '',
        c3: it.description || '',
        c4: it.useDate || '',
        c5: it.manufacturer || '',
        c6: it.modelName || '',
        c7: it.serialNumber || '',
        c8: String(qty),
        c9: String(it.valueRiels ?? 0),
        c10: it.condition || 'ល្អ',
        c11: it.source || '',
        c12: it.assignedUser || '',
        c13: tagDisplay,
      };
    });
    setBook((prev) => {
      const next: StatePropertyBookData = {
        ...prev,
        tables: { ...prev.tables, s8: mappedRows },
      };
      void persistBook(next, false);
      return next;
    });
    notify(`បានទាញសម្ភារៈតារាងទី ៩ ចំនួន ${toKhmerNum(mappedRows.length)} មុខចូលក្នុងសន្លឹកទី ៨ រួចរាល់!`, 'success');
  };

  // Push Sheet 8 rows -> QR Asset Registry
  const handlePushToQrRegistry = async () => {
    const filledRows = book.tables.s8.filter((r) => String(r.c3 || '').trim().length > 0);
    if (filledRows.length === 0) {
      notify('សូមបំពេញបរិយាយសម្ភារៈយ៉ាងតិច ១ ជួរក្នុងសន្លឹកទី ៨ ជាមុនសិន!', 'warning');
      return;
    }
    setSyncingQr(true);
    try {
      await onPushSheet8ToQr(filledRows);
    } finally {
      setSyncingQr(false);
    }
  };

  // Export Multi-Sheet Excel (.xlsx)
  const handleExportBookExcel = () => {
    const wb = XLSX.utils.book_new();
    const s2Rows = book.tables.s2.map((r) => ({
      'លេខ (៣)': r.c1 || '',
      'ឈ្មោះការិយាល័យប្រើប្រាស់ (៤)': r.c2 || '',
      'ប្រភេទ (៥)': r.c3 || '',
      'ល.រ (៦)': r.c4 || '',
      'ឈ្មោះ (៧)': r.c5 || '',
    }));
    const s3Rows = book.tables.s3.map((r) => ({
      'ល.រ (៣)': r.c1 || '',
      'ការប្រើប្រាស់ដី (៤)': r.c2 || '',
      'ផ្ទៃក្រឡា ម២ (៥)': r.c3 || '',
      'លេខសុរិយោដី (៦)': r.c4 || '',
      'តម្លៃសរុបដី (៧)': r.c5 || '',
      'ផ្សេងៗ (៨)': r.c6 || '',
      'ទំនេរ (៩)': r.c7 || '',
      'ទីតាំង (១០)': r.c8 || '',
      'ចំនួនអគារ (១១)': r.c9 || '',
      'លេខរៀងអគារ (១២)': r.c10 || '',
      'ការប្រើប្រាស់អគារ (១៣)': r.c11 || '',
      'តម្លៃសរុបអគារ (១៤)': r.c12 || '',
      'ទំនេរអគារ (១៥)': r.c13 || '',
    }));
    const s6Rows = book.tables.s6.map((r) => ({
      'ល.រ (៣)': r.c1 || '',
      'បរិយាយ (៤)': r.c2 || '',
      'ឈ្មោះអ្នកផលិត (៥)': r.c3 || '',
      'ថ្ងៃខែឆ្នាំប្រើប្រាស់ (៦)': r.c4 || '',
      'តម្លៃ (រៀល) (៧)': r.c5 || '',
      'ស្ថានភាព (៨)': r.c6 || '',
      'ទីតាំងស្ថិតនៅ (៩)': r.c7 || '',
      'លេខដី (១០)': r.c8 || '',
      'លេខអគារ (១១)': r.c9 || '',
    }));
    const s7Rows = book.tables.s7.map((r) => ({
      'ល.រ (៣)': r.c1 || '',
      'តាមប្រភេទ (៤)': r.c2 || '',
      'បរិយាយ (៥)': r.c3 || '',
      'ថ្ងៃខែឆ្នាំប្រើប្រាស់ (៦)': r.c4 || '',
      'ឈ្មោះអ្នកផលិត': r.id_maker || '',
      'ឈ្មោះសម្គាល់': r.id_model || '',
      'ថ្ងៃខែឆ្នាំធ្វើ': r.ch_year || '',
      'កម្លាំង(សេះ)': r.ch_hp || '',
      'លេខតួ': r.ch_chassis || '',
      'លេខម៉ាស៊ីន': r.ch_engine || '',
      'ផ្លាកលេខ': r.ch_plate || '',
      'ផ្សេងៗ': r.ch_other || '',
      'តំលៃ (រៀល) (៩)': r.c7 || '',
      'ស្ថានភាព (១០)': r.c8 || '',
      'ប្រភព': r.c9 || '',
      'អ្នកប្រើប្រាស់': r.c10 || '',
    }));
    const s8Rows = book.tables.s8.map((r) => ({
      'ល.រ (៣)': r.c1 || '',
      'តាមប្រភេទ (៤)(ក)': r.c2 || '',
      'បរិយាយ (៥)': r.c3 || '',
      'ថ្ងៃខែឆ្នាំប្រើប្រាស់ (៦)': r.c4 || '',
      'ឈ្មោះអ្នកផលិត': r.c5 || '',
      'ឈ្មោះសំគាល់': r.c6 || '',
      'លេខតាមធុន': r.c7 || '',
      'បរិមាណ (៨)': r.c8 || '',
      'តម្លៃ (រៀល) (៩)': r.c9 || '',
      'ស្ថានភាព (១០)(ខ)': r.c10 || '',
      'ប្រភព': r.c11 || '',
      'អ្នកប្រើប្រាស់': r.c12 || '',
      'ស្លាកសំគាល់លើសម្ភារៈ': r.c13 || '',
    }));
    const s5BuildingRows = buildingSheets.map((b, i) => ({
      'សន្លឹកអគារទី': toKhmerNum(i + 1),
      'លើដីលេខ(១)': String(b.s5_land_no || ''),
      'អគារលេខ(២)': String(b.s5_bldg_no1 || ''),
      'សរុប/(៣)': String(b.s5_bldg_no2 || ''),
      'អាសយដ្ឋាន(៥)': String(b.s5_loc_addr || ''),
      'ទទឹង ម៉ែត្រ(៦)': String(b.s5_width || ''),
      'បណ្តោយ ម៉ែត្រ': String(b.s5_length || ''),
      'ផ្ទៃក្រឡា ម២(៧)': String(b.s5_area || ''),
      'តម្លៃសរុប រៀល(៨)': String(b.s5_total_value || ''),
      'លេខសុរិយោដី(១០)': String(b.s5_cadastral || ''),
      'សាងសង់(១១)': String(b.s5_build_start || ''),
      'បញ្ចប់(១២)': String(b.s5_build_end || ''),
      'ប្រើប្រាស់(១៣)': String(b.s5_use_date || ''),
      'ចំនួនជាន់(១៤)': String(b.s5_floors || ''),
      'បរិយាយជាន់(១៥)': String(b.s5_floor_desc || ''),
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(s2Rows), '2-អង្គភាព');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(s3Rows), '4-ដីនិងអគារ');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(s5BuildingRows), '6-សលាកប័ត្រអគារ');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(s6Rows), '7-បច្ចេកទេស');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(s7Rows), '8-យានយន្ត');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(s8Rows), '9-សម្ភារៈនិងសង្ហារឹម');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(getTableRows('s_inc_land')), '10កើន-ដី');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(getTableRows('s_inc_bldg')), '10កើន-អគារ');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(getTableRows('s_inc_tech')), '10កើន-បច្ចេកទេស');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(getTableRows('s_inc_veh')), '10កើន-យានយន្ត');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(getTableRows('s_inc_furn')), '10កើន-សម្ភារៈ');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(getTableRows('s_short')), '11-រយៈពេលខ្លី');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(getTableRows('s_val_summary')), '12-សង្ខេបតម្លៃ');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(getTableRows('s_dec_land')), '13ថយ-ដី');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(getTableRows('s_dec_bldg')), '13ថយ-អគារ');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(getTableRows('s_dec_tech')), '13ថយ-បច្ចេកទេស');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(getTableRows('s_dec_veh')), '13ថយ-យានយន្ត');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(getTableRows('s_dec_furn')), '13ថយ-សម្ភារៈ');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(getTableRows('dmsp_land')), '14-DMSPដី');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(getTableRows('dmsp_bldg')), '14-DMSPអគារ');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(getTableRows('dmsp_furn')), '14-DMSPសម្ភារៈ');
    XLSX.writeFile(wb, `state_property_moeys_annex05_${getTodayYMDLocal()}.xlsx`);
    notify('បានទាញយកឯកសារ Excel បញ្ជីសារពើភណ្ឌ (ឧបសម្ព័ន្ធ ០៥) ទាំងអស់ជោគជ័យ!', 'success');
    if (canEdit) {
      void confirmClearModuleAfterExport({
        moduleKey: 'state_property',
        moduleLabel: 'សៀវភៅទ្រព្យសម្បត្តិរដ្ឋ (ឧបសម្ព័ន្ធ ០៥)',
        user,
        auth: { isAdmin: user.isAdmin, canManage: canEdit },
        confirmAction,
        notify,
        onCleared: () => {
          if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
          try {
            localStorage.removeItem(STORAGE_KEY);
          } catch {
            // ignore storage error
          }
          setBook(buildDefaultBook(orgInfoRef.current));
          setSaveStatus('• បានសម្អាត');
        },
      });
    }
  };

  // Clone live DOM values into HTML string for 100% faithful A4 iframe printing
  const printSheetsViaIframe = async (mode: 'current' | 'all-buildings' | 'all') => {
    const container = sheetsContainerRef.current;
    if (!container) return;

    let targetSections: HTMLElement[] = [];
    if (mode === 'all') {
      targetSections = Array.from(container.querySelectorAll<HTMLElement>('section[data-sheet-id]'));
    } else if (mode === 'all-buildings') {
      targetSections = Array.from(container.querySelectorAll<HTMLElement>('section[data-sheet-id="5"]'));
    } else if (currentSheetId === 5) {
      targetSections = Array.from(
        container.querySelectorAll<HTMLElement>(
          `section[data-sheet-id="5"][data-building-idx="${activeBuildingIdx}"]`
        )
      );
    } else {
      targetSections = Array.from(
        container.querySelectorAll<HTMLElement>(`section[data-sheet-id="${currentSheetId}"]`)
      );
    }

    if (targetSections.length === 0) return;

    // Serialize each section while freezing live input/textarea values & checkbox checked state
    const serializedHtml = targetSections
      .map((sec) => {
        const clone = sec.cloneNode(true) as HTMLElement;
        clone.classList.add('active');
        if (mode === 'all') {
          clone.querySelectorAll('.annex-sub-hidden').forEach((el) => el.classList.remove('annex-sub-hidden'));
        }
        const origInputs = sec.querySelectorAll('input, textarea, select');
        const cloneInputs = clone.querySelectorAll('input, textarea, select');
        origInputs.forEach((origEl, i) => {
          const cloneEl = cloneInputs[i];
          if (!cloneEl) return;
          if (origEl instanceof HTMLInputElement) {
            if (origEl.type === 'checkbox') {
              if (origEl.checked) cloneEl.setAttribute('checked', 'checked');
              else cloneEl.removeAttribute('checked');
            } else {
              cloneEl.setAttribute('value', origEl.value);
            }
          } else if (origEl instanceof HTMLTextAreaElement) {
            cloneEl.textContent = origEl.value;
          } else if (origEl instanceof HTMLSelectElement && cloneEl instanceof HTMLSelectElement) {
            cloneEl.value = origEl.value;
          }
        });
        return clone.outerHTML;
      })
      .join('\n');

    const activeDef = SHEETS.find((s) => s.id === currentSheetId);
    const pageRule =
      mode === 'all'
        ? `
        @page { size: A4; margin: 0; }
        @page moeys-portrait { size: A4 portrait; margin: 0; }
        @page moeys-landscape { size: A4 landscape; margin: 0; }
        .paper-portrait { page: moeys-portrait; }
        .paper-landscape { page: moeys-landscape; }
      `
        : mode === 'all-buildings'
        ? `@page { size: A4 landscape; margin: 0; }`
        : `@page { size: A4 ${activeDef?.orientation || 'landscape'}; margin: 0; }`;

    // Grab host stylesheets so Tailwind utility classes used in the 9 sheets work 100% identically inside the iframe
    const hostStyles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
      .map((el) => el.outerHTML)
      .join('\n');

    const htmlDoc = `<!DOCTYPE html>
<html lang="km">
<head>
  <meta charset="UTF-8" />
  <title>បញ្ជីសារពើភណ្ឌទ្រព្យសម្បត្តិរដ្ឋ - សាលារៀន</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap" rel="stylesheet" />
  ${hostStyles}
  <style>
    ${OFFICIAL_SCOPED_CSS}
    ${pageRule}
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: #000000 !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .moeys-book-scope { background: #ffffff !important; }
    .moeys-book-scope .sheet-wrapper {
      display: block !important;
      padding: 0 !important;
      margin: 0 !important;
      overflow: visible !important;
    }
    .moeys-book-scope .paper {
      box-shadow: none !important;
      margin: 0 !important;
      page-break-after: always;
      break-after: page;
    }
    .moeys-book-scope .sheet-wrapper:last-child .paper {
      page-break-after: auto;
      break-after: auto;
    }
    .no-print, .print-hide-col { display: none !important; }
    .doc-input, .cell-input { background: transparent !important; }
    .doc-input::placeholder, .cell-input::placeholder { color: transparent !important; }
  </style>
</head>
<body class="font-body moeys-book-scope">
  ${serializedHtml}
</body>
</html>`;

    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.left = '-9999px';
    iframe.style.top = '0';
    iframe.style.width = '297mm';
    iframe.style.height = '210mm';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    document.body.appendChild(iframe);
    const win = iframe.contentWindow;
    const doc = iframe.contentDocument || win?.document;
    if (!doc || !win) {
      document.body.removeChild(iframe);
      return;
    }
    doc.open();
    doc.write(htmlDoc);
    doc.close();
    try {
      const imgs = Array.from(doc.images);
      await Promise.race([
        Promise.all([
          (doc as any).fonts?.ready || Promise.resolve(),
          ...imgs.map((img) =>
            img.complete
              ? Promise.resolve()
              : new Promise<void>((resolve) => {
                  img.onload = () => resolve();
                  img.onerror = () => resolve();
                })
          ),
        ]),
        new Promise<void>((resolve) => setTimeout(resolve, 2600)),
      ]);
    } catch {
      // ignore font/image wait errors
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 250));
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    };
    win.addEventListener('afterprint', cleanup, { once: true });
    setTimeout(cleanup, 15000);
    win.focus();
    win.print();
  };

  const activeSheetDef = SHEETS.find((s) => s.id === currentSheetId);

  const getActiveExportElement = (): {
    el: HTMLElement | null;
    orientation: 'portrait' | 'landscape';
    fileBase: string;
  } => {
    const container = sheetsContainerRef.current;
    const orientation = activeSheetDef?.orientation || 'landscape';
    const fileBase = `state_property_sheet_${currentSheetId}_${getTodayYMDLocal()}`;
    if (!container) return { el: null, orientation, fileBase };

    let el: HTMLElement | null = null;
    if (currentSheetId === 5) {
      el = container.querySelector<HTMLElement>(
        `section[data-sheet-id="5"][data-building-idx="${activeBuildingIdx}"] .paper`
      );
    } else if (currentSheetId === 10 || currentSheetId === 13) {
      el = container.querySelector<HTMLElement>(
        `section[data-sheet-id="${currentSheetId}"] .paper:not(.annex-sub-hidden)`
      );
    } else if (currentSheetId === 14) {
      el = container.querySelector<HTMLElement>('section[data-sheet-id="14"] > div');
    } else {
      el = container.querySelector<HTMLElement>(`section[data-sheet-id="${currentSheetId}"] .paper`);
    }
    return { el, orientation, fileBase };
  };

  const handleExportCurrentPdf = async () => {
    const { el, orientation, fileBase } = getActiveExportElement();
    if (!el) {
      notify('រកមិនឃើញទំព័រសម្រាប់នាំចេញ PDF ទេ!', 'warning');
      return;
    }
    setExportingBook('pdf');
    try {
      await exportElementToPdf(el, `${fileBase}.pdf`, orientation);
      notify(`បានទាញយកឯកសារ PDF (${activeSheetDef?.name || ''}) រួចរាល់!`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'មិនអាចនាំចេញ PDF បានទេ!', 'error');
    } finally {
      setExportingBook(null);
    }
  };

  const handleExportCurrentJpg = async () => {
    const { el, fileBase } = getActiveExportElement();
    if (!el) {
      notify('រកមិនឃើញទំព័រសម្រាប់នាំចេញ JPG ទេ!', 'warning');
      return;
    }
    setExportingBook('jpg');
    try {
      await exportElementAsJpg(el, `${fileBase}.jpg`);
      notify(`បានទាញយករូបភាព JPG (${activeSheetDef?.name || ''}) រួចរាល់!`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'មិនអាចនាំចេញ JPG បានទេ!', 'error');
    } finally {
      setExportingBook(null);
    }
  };

  const renderAnnexSigFooter = (prefix: string) => (
    <div className="sig-footer">
      <div className="sig-box space-y-1">
        <div>
          <input
            type="text"
            value={getField(`${prefix}_sig_lunar`)}
            onChange={(e) => setField(`${prefix}_sig_lunar`, e.target.value)}
            className="doc-input w-full text-center text-[11px]"
            placeholder="ថ្ងៃ............ ខែ.......... ឆ្នាំ......... ស័ក ព.ស ........"
          />
        </div>
        <div>
          <input
            type="text"
            value={getField(`${prefix}_sig_solar`)}
            onChange={(e) => setField(`${prefix}_sig_solar`, e.target.value)}
            className="doc-input w-full text-center text-[11px]"
            placeholder={`${orgInfo.placeShort || '............'}, ថ្ងៃទី...... ខែ...... ឆ្នាំ ២០២....`}
          />
        </div>
        <div className="no-print bg-slate-50 border border-slate-200 rounded-lg p-1.5 my-1 text-left">
          <KhmerDateInput
            compact
            showLunarAndSolarInputs={false}
            dateValue={getField(`${prefix}_sig_date`)}
            lunarValue={getField(`${prefix}_sig_lunar`)}
            solarValue={getField(`${prefix}_sig_solar`)}
            placeShort={orgInfo.placeShort}
            dateLabel="រើសកាលបរិច្ឆេទ"
            onChange={({ date, lunarDate, solarDate }) => {
              setField(`${prefix}_sig_date`, date);
              if (lunarDate) setField(`${prefix}_sig_lunar`, lunarDate);
              if (solarDate) setField(`${prefix}_sig_solar`, solarDate);
            }}
          />
        </div>
        <div className="font-moul text-xs pt-0.5">នាយក/នាយិកា</div>
        <StaffSignatureBlock
          signerName={getField(`${prefix}_sig_director`) || getField('s9_director_name')}
          staffList={staffList}
          stampUrl={stampUrl}
          compact
        />
        <div>
          <input
            type="text"
            list="book-staff-datalist"
            value={getField(`${prefix}_sig_director`)}
            onChange={(e) => setField(`${prefix}_sig_director`, e.target.value)}
            className="doc-input w-56 text-center font-bold"
            placeholder={getField('s9_director_name') || 'ឈ្មោះនាយក/នាយិកា'}
          />
        </div>
      </div>
    </div>
  );

  return (
    <div className="moeys-book-scope rounded-2xl overflow-hidden border border-slate-300 shadow-sm">
      <style>{OFFICIAL_SCOPED_CSS}</style>
      <datalist id="book-staff-datalist">
        {staffList.map((s) => (
          <option key={s.id} value={s.nameKh} />
        ))}
      </datalist>

      {/* Top Sticky Toolbar (Exact Official Dark Header + Tabs) */}
      <header className="no-print sticky top-0 z-30 bg-slate-900 text-white shadow-lg border-b border-slate-700">
        <div className="max-w-full mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-blue-600 flex items-center justify-center font-moul text-sm shadow shrink-0">
              បស
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-bold leading-tight text-white">
                បញ្ជីសារពើភណ្ឌទ្រព្យសម្បត្តិរដ្ឋ (សាលារៀន)
              </h1>
              <p className="text-[11px] text-slate-300 flex items-center gap-2">
                <span>ក្រសួងអប់រំ យុវជន និងកីឡា</span>
                <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                  {saveStatus}
                </span>
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
            {activeSheetDef?.hasTable && (
              <button
                type="button"
                onClick={addRowToCurrentSheet}
                className="inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white px-3 py-1.5 rounded-lg font-medium transition shadow-sm"
              >
                <span>＋</span> បន្ថែមជួរ
              </button>
            )}
            {currentSheetId === 5 && (
              <button
                type="button"
                onClick={() => addBuildingSheet()}
                className="inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white px-3 py-1.5 rounded-lg font-medium transition shadow-sm"
              >
                <span>🏢＋</span> បន្ថែមសន្លឹកអគារ ({toKhmerNum(buildingSheets.length)})
              </button>
            )}
            <button
              type="button"
              onClick={() => setQrFormsModalOpen(true)}
              className="inline-flex items-center gap-1.5 bg-violet-600 hover:bg-violet-500 text-white px-3 py-1.5 rounded-lg font-medium transition shadow-sm"
              title="បង្កើត QR Code សម្រាប់បំពេញទិន្នន័យតារាងទី ៥, ៦, ៧, ៨ និង ៩"
            >
              <span>📱</span> QR បំពេញទិន្នន័យ (5–9)
            </button>
            <button
              type="button"
              disabled={refreshingBook}
              onClick={() => void loadFromServer(true)}
              className="inline-flex items-center gap-1.5 bg-slate-700 hover:bg-slate-600 text-white px-2.5 py-1.5 rounded-lg font-medium transition shadow-sm disabled:opacity-60"
              title="ទាញទិន្នន័យថ្មីបំផុតដែលបានបញ្ជូនតាម QR"
            >
              <span>🔄</span> {refreshingBook ? '...' : 'ទាញថ្មី'}
            </button>
            {currentSheetId === 8 && (
              <>
                <button
                  type="button"
                  onClick={handlePullFromQrRegistry}
                  className="inline-flex items-center gap-1.5 bg-cyan-600 hover:bg-cyan-500 text-white px-3 py-1.5 rounded-lg font-medium transition shadow-sm whitespace-nowrap shrink-0"
                  title="ទាញទិន្នន័យសម្ភារៈតារាងទី ៩ ពីផ្ទាំង QR Code មកបញ្ចូលក្នុងសន្លឹកទី ៨"
                >
                  <span>🔄</span> ទាញពីបញ្ជី QR ({toKhmerNum(sheet9QrItems.length)})
                </button>
                <button
                  type="button"
                  disabled={syncingQr}
                  onClick={handlePushToQrRegistry}
                  className="inline-flex items-center gap-1.5 bg-amber-600 hover:bg-amber-500 text-white px-3 py-1.5 rounded-lg font-medium transition shadow-sm disabled:opacity-60 whitespace-nowrap shrink-0"
                  title="បញ្ជូនសម្ភារៈពីសន្លឹកទី ៨ ទៅបង្កើតស្លាក QR Code"
                >
                  <span>🏷️</span> {syncingQr ? 'កំពុងផ្ទេរ...' : 'ផ្ទេរទៅបង្កើត QR'}
                </button>
              </>
            )}
            {onOpenFinanceImport && (
              <button
                type="button"
                onClick={onOpenFinanceImport}
                className="inline-flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 px-3 py-1.5 rounded-lg font-bold transition shadow-sm whitespace-nowrap shrink-0"
                title="ទាញសម្ភារៈទិញរួចពីគណនេយ្យ និងហិរញ្ញវត្ថុ"
              >
                <span>💰</span> ទាញពីហិរញ្ញវត្ថុ
              </button>
            )}
            <button
              type="button"
              onClick={() => void persistBook(bookRef.current, true)}
              className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 rounded-lg font-medium transition shadow-sm"
            >
              <span>💾</span> រក្សាទុកទិន្នន័យ
            </button>
            <button
              type="button"
              onClick={handleExportBookExcel}
              className="inline-flex items-center gap-1.5 bg-teal-600 hover:bg-teal-500 text-white px-3 py-1.5 rounded-lg font-medium transition shadow-sm"
            >
              <span>📊</span> Excel
            </button>
            <button
              type="button"
              disabled={exportingBook !== null}
              onClick={() => void handleExportCurrentPdf()}
              className="inline-flex items-center gap-1.5 bg-rose-700 hover:bg-rose-600 text-white px-3 py-1.5 rounded-lg font-medium transition shadow-sm disabled:opacity-60"
            >
              <span>📄</span> {exportingBook === 'pdf' ? '...' : 'PDF'}
            </button>
            <button
              type="button"
              disabled={exportingBook !== null}
              onClick={() => void handleExportCurrentJpg()}
              className="inline-flex items-center gap-1.5 bg-purple-600 hover:bg-purple-500 text-white px-3 py-1.5 rounded-lg font-medium transition shadow-sm disabled:opacity-60"
            >
              <span>🖼️</span> {exportingBook === 'jpg' ? '...' : 'JPG'}
            </button>
            <button
              type="button"
              onClick={() => setResetModalOpen(true)}
              className="inline-flex items-center gap-1.5 bg-rose-600 hover:bg-rose-500 text-white px-3 py-1.5 rounded-lg font-medium transition shadow-sm"
            >
              <span>🗑️</span> លុបទិន្នន័យ
            </button>
            <div className="h-5 w-px bg-slate-700 hidden sm:block" />
            <button
              type="button"
              onClick={() => void printSheetsViaIframe('current')}
              className="inline-flex items-center gap-1.5 bg-sky-600 hover:bg-sky-500 text-white px-3 py-1.5 rounded-lg font-medium transition shadow-sm"
            >
              <span>🖨️</span> បោះពុម្ពសន្លឹកនេះ
            </button>
            <button
              type="button"
              onClick={() => void printSheetsViaIframe('all')}
              className="inline-flex items-center gap-1.5 bg-slate-700 hover:bg-slate-600 text-white px-3 py-1.5 rounded-lg font-medium transition shadow-sm border border-slate-600"
            >
              <span>📚</span> បោះពុម្ពទាំងអស់
            </button>
          </div>
        </div>

        {/* Sheet Tabs Bar */}
        <nav className="bg-slate-800 border-t border-slate-700 px-3 pt-1.5 flex items-center gap-1 overflow-x-auto tabs-scroll">
          {SHEETS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setCurrentSheetId(s.id)}
              className={`px-3 py-2 text-xs whitespace-nowrap rounded-t-lg font-medium transition border-b-2 ${
                s.id === currentSheetId
                  ? 'bg-white text-slate-900 border-blue-500 font-bold'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700/70 border-transparent'
              }`}
            >
              {s.name}
              {s.id === 5 && buildingSheets.length > 1 ? ` (${toKhmerNum(buildingSheets.length)} អគារ)` : ''}
            </button>
          ))}
        </nav>

        {/* Sub-bar for Sheet 5: Multi-Building Selector (1 Sheet = 1 Building) */}
        {currentSheetId === 5 && (
          <div className="bg-indigo-950/90 border-t border-indigo-800 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-indigo-200 font-bold mr-1">🏢 សន្លឹកអគារ (១សន្លឹក = ១អគារ)៖</span>
              {buildingSheets.map((b, bIdx) => (
                <button
                  key={bIdx}
                  type="button"
                  onClick={() => setActiveBuildingIdx(bIdx)}
                  className={`px-2.5 py-1 rounded-lg font-bold transition ${
                    activeBuildingIdx === bIdx
                      ? 'bg-white text-indigo-950 shadow'
                      : 'bg-indigo-900/80 text-indigo-100 hover:bg-indigo-800'
                  }`}
                >
                  អគារទី {toKhmerNum(bIdx + 1)}
                  {b.s5_area ? ` · ${String(b.s5_area)}ម²` : ''}
                </button>
              ))}
              <button
                type="button"
                onClick={() => addBuildingSheet()}
                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
              >
                ＋ បន្ថែមសន្លឹកអគារ
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => addBuildingSheet(activeBuildingIdx)}
                className="px-2.5 py-1 rounded-lg bg-indigo-800 hover:bg-indigo-700 text-indigo-100 font-semibold"
                title="ចម្លងទិន្នន័យសន្លឹកអគារនេះបង្កើតជាសន្លឹកអគារថ្មី"
              >
                📋 ចម្លងសន្លឹកនេះ
              </button>
              <button
                type="button"
                onClick={() => void printSheetsViaIframe('all-buildings')}
                className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold"
              >
                🖨️ បោះពុម្ពអគារទាំងអស់ ({toKhmerNum(buildingSheets.length)})
              </button>
              {buildingSheets.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeBuildingSheet(activeBuildingIdx)}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold"
                >
                  ✕ លុបអគារទី {toKhmerNum(activeBuildingIdx + 1)}
                </button>
              )}
            </div>
          </div>
        )}
        {/* Sub-bar for Sheet 10 & 13: 5-table Annex Sub-tabs */}
        {(currentSheetId === 10 || currentSheetId === 13) && (
          <div className="bg-slate-950/90 border-t border-slate-700 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-slate-300 font-bold mr-1">
                {currentSheetId === 10 ? 'ឧបសម្ព័ន្ធកើនឡើង ៥ តារាង៖' : 'ឧបសម្ព័ន្ធថយចុះ/ជម្រះ ៥ តារាង៖'}
              </span>
              {ANNEX_SUB_TABS.map((tab) => {
                const isActive = currentSheetId === 10 ? incTab === tab.key : decTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => (currentSheetId === 10 ? setIncTab(tab.key) : setDecTab(tab.key))}
                    className={`px-3 py-1 rounded-lg font-bold transition whitespace-nowrap ${
                      isActive
                        ? 'bg-white text-slate-900 shadow'
                        : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <span className="text-[11px] text-slate-400">បំពេញទិន្នន័យតាមប្រភេទទ្រព្យនីមួយៗ</span>
          </div>
        )}
      </header>

      {/* All 15 Official MoEYS Annex 05 A4 Paper Sheets */}
      <div ref={sheetsContainerRef}>
        {/* ===================================================================== */}
        {/* SHEET 1: 1-គម្របមុខ (Cover Page - A4 Landscape Annex 05 Page 3)       */}
        {/* ===================================================================== */}
        <section
          data-sheet-id="1"
          data-orientation="landscape"
          className={`sheet-wrapper ${currentSheetId === 1 ? 'active' : ''}`}
        >
          <div className="paper paper-landscape flex flex-col justify-between">
            <div>
              <div className="flex justify-between items-start gap-4">
                <div className="w-[360px] pl-3">
                  <img
                    src="/assets/moeys-crest.png"
                    alt="ក្រសួងអប់រំ យុវជន និងកីឡា"
                    className="w-[100px] h-auto block mx-auto mb-1.5 object-contain"
                  />
                  <div className="font-moul text-sm text-left">ក្រសួងអប់រំ យុវជន និងកីឡា</div>
                  <div className="font-moul text-xs text-left mt-1 flex items-baseline gap-1">
                    <span className="whitespace-nowrap">មន្ទីរអប់រំ យុវជន និងកីឡា</span>
                    <input
                      type="text"
                      value={getField('s1_province')}
                      onChange={(e) => setField('s1_province', e.target.value)}
                      className="doc-input font-body flex-1"
                      placeholder="................................................"
                    />
                  </div>
                  <div className="text-xs text-left mt-1 flex items-baseline gap-1">
                    <span className="font-bold whitespace-nowrap">ការិយាល័យអប់រំ ៖</span>
                    <input
                      type="text"
                      value={getField('s1_district')}
                      onChange={(e) => setField('s1_district', e.target.value)}
                      className="doc-input flex-1"
                      placeholder="................................................"
                    />
                  </div>
                </div>

                <div className="motto w-[290px] pt-1">
                  <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
                  <div className="mt-1">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
                  <div className="ornament">— ◈ —</div>
                </div>
              </div>

              <div className="text-center mt-8">
                <div className="cover-title-red">សៀវភៅ</div>
                <div className="cover-subtitle">បញ្ជីសារពើភណ្ឌទ្រព្យសម្បត្តិរដ្ឋ</div>
                <div className="cover-school flex flex-wrap justify-center items-baseline gap-2">
                  <span>របស់</span>
                  <input
                    type="text"
                    value={getField('s1_school')}
                    onChange={(e) => setField('s1_school', e.target.value)}
                    className="doc-input font-moul text-center w-80"
                    placeholder="................................................................"
                  />
                  <span>សម្រាប់ ឆ្នាំ</span>
                  <input
                    type="text"
                    value={getField('s1_year')}
                    onChange={(e) => setField('s1_year', e.target.value)}
                    className="doc-input font-moul text-center w-28"
                  />
                </div>
                <div className="mt-5 text-[15pt] text-blue-800 tracking-[4px]">——— ❖ ———</div>
              </div>
            </div>

            <div className="text-center text-xs pb-1 flex flex-wrap justify-center items-baseline gap-4">
              <div className="flex items-baseline gap-1.5">
                <span className="font-bold">រៀបចំដោយ៖</span>
                <input
                  type="text"
                  value={getField('s1_footer_school')}
                  onChange={(e) => setField('s1_footer_school', e.target.value)}
                  className="doc-input w-72 text-center"
                  placeholder="ឈ្មោះសាលា / អង្គភាពប្រើប្រាស់"
                />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="font-bold">ឆ្នាំប្រតិទិន៖</span>
                <input
                  type="text"
                  value={getField('s1_footer_year')}
                  onChange={(e) => setField('s1_footer_year', e.target.value)}
                  className="doc-input w-24 text-center"
                />
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================== */}
        {/* SHEET 2: 2-បញ្ជីឈ្មោះអង្គភាព (A4 Landscape Annex 05 Page 4)          */}
        {/* ===================================================================== */}
        <section
          data-sheet-id="2"
          data-orientation="landscape"
          className={`sheet-wrapper ${currentSheetId === 2 ? 'active' : ''}`}
        >
          <div className="paper paper-landscape">
            <div className="motto mb-2">
              <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
              <div>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
              <div className="ornament">— ◈ —</div>
            </div>

            <div className="text-xs space-y-1.5 mb-3">
              <div className="font-bold">អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ ៖ ក្រសួងអប់រំ យុវជន និងកីឡា</div>
              <div className="flex flex-wrap items-baseline gap-x-8 gap-y-1 font-bold">
                <div className="flex items-baseline gap-1">
                  <span>តំណាងគណៈកម្មការបញ្ជីសារពើភណ្ឌទ្រព្យសម្បត្តិរដ្ឋ៖</span>
                  <input
                    type="text"
                    list="book-staff-datalist"
                    value={getField('s2_rep_name')}
                    onChange={(e) => setField('s2_rep_name', e.target.value)}
                    className="doc-input font-normal w-56"
                    placeholder="ឈ្មោះតំណាង"
                  />
                </div>
                <div className="flex items-baseline gap-1">
                  <span>លេខទូរស័ព្ទទំនាក់ទំនង៖</span>
                  <input
                    type="text"
                    value={getField('s2_rep_phone')}
                    onChange={(e) => setField('s2_rep_phone', e.target.value)}
                    className="doc-input font-normal w-44"
                    placeholder="...................................."
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
                <div className="flex items-baseline gap-1">
                  <span className="font-bold whitespace-nowrap">មន្ទីរអប់រំ យុវជន និងកីឡា</span>
                  <input
                    type="text"
                    value={getField('s2_province')}
                    onChange={(e) => setField('s2_province', e.target.value)}
                    className="doc-input w-48"
                  />
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="font-bold whitespace-nowrap">ការិយាល័យអប់រំ ៖</span>
                  <input
                    type="text"
                    value={getField('s2_district')}
                    onChange={(e) => setField('s2_district', e.target.value)}
                    className="doc-input w-48"
                  />
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="font-bold whitespace-nowrap">ឈ្មោះសាលា ៖</span>
                  <input
                    type="text"
                    value={getField('s2_school')}
                    onChange={(e) => setField('s2_school', e.target.value)}
                    className="doc-input w-64"
                  />
                </div>
              </div>
            </div>

            <h2 className="text-center font-moul text-sm mb-3 leading-relaxed">
              បញ្ជីឈ្មោះអង្គភាពប្រើប្រាស់ និងការិយាល័យ ឬផ្នែកចំណុះរបស់អង្គភាពប្រើប្រាស់
            </h2>

            <table className="official-table text-xs">
              <thead>
                <tr>
                  <th colSpan={3}>ឈ្មោះអង្គភាពប្រើប្រាស់</th>
                  <th colSpan={2}>ការិយាល័យ ឬផ្នែក</th>
                  <th rowSpan={2} className="w-8 print-hide-col no-print">លុប</th>
                </tr>
                <tr>
                  <th className="w-16">លេខ (៣)</th>
                  <th className="w-80">ឈ្មោះសាលា (៤)</th>
                  <th className="w-28">ប្រភេទអង្គភាព (៥)</th>
                  <th className="w-16">ល.រ (៦)</th>
                  <th>ឈ្មោះ (៧)</th>
                </tr>
              </thead>
              <tbody>
                {book.tables.s2.map((row, idx) => (
                  <tr key={idx}>
                    <td>
                      <input
                        type="text"
                        className="cell-input text-center"
                        value={row.c1 || ''}
                        onChange={(e) => updateTableCell('s2', idx, 'c1', e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        type="text"
                        className="cell-input"
                        value={row.c2 || ''}
                        onChange={(e) => updateTableCell('s2', idx, 'c2', e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        type="text"
                        className="cell-input text-center"
                        value={row.c3 || ''}
                        onChange={(e) => updateTableCell('s2', idx, 'c3', e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        type="text"
                        className="cell-input text-center"
                        value={row.c4 || ''}
                        onChange={(e) => updateTableCell('s2', idx, 'c4', e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        type="text"
                        className="cell-input"
                        value={row.c5 || ''}
                        onChange={(e) => updateTableCell('s2', idx, 'c5', e.target.value)}
                      />
                    </td>
                    <td className="text-center print-hide-col no-print">
                      <button
                        type="button"
                        onClick={() => removeTableRow('s2', idx)}
                        className="row-del-btn text-rose-600 hover:text-rose-800 font-bold px-1"
                        title="លុបជួរ"
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* ===================================================================== */}
        {/* SHEET 3: 4-តារាងដី និងអគារ (A4 Landscape Annex 05 Page 6)            */}
        {/* ===================================================================== */}
        <section
          data-sheet-id="3"
          data-orientation="landscape"
          className={`sheet-wrapper ${currentSheetId === 3 ? 'active' : ''}`}
        >
          <div className="paper paper-landscape">
            <h2 className="text-center font-moul text-base mb-3">តារាង ដីធ្លី និងអគារ</h2>

            <div className="meta-grid text-xs mb-2">
              <table className="meta-table">
                <tbody>
                  <tr>
                    <td className="meta-label">អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ</td>
                    <td className="px-2">៖</td>
                    <td>ក្រសួងអប់រំ យុវជន និងកីឡា</td>
                  </tr>
                  <tr>
                    <td className="meta-label">អង្គភាពប្រើប្រាស់</td>
                    <td className="px-2">៖</td>
                    <td>
                      មន្ទីរអប់រំ យុវជន និងកីឡា{' '}
                      <input
                        type="text"
                        value={getField('s3_province')}
                        onChange={(e) => setField('s3_province', e.target.value)}
                        className="doc-input w-48"
                      />
                      <span className="font-bold ml-4">ប្រភេទ (៤)៖</span>{' '}
                      <input
                        type="text"
                        value={getField('s3_type')}
                        onChange={(e) => setField('s3_type', e.target.value)}
                        className="doc-input w-14 text-center"
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="meta-label">ការិយាល័យប្រើប្រាស់</td>
                    <td className="px-2">៖</td>
                    <td>
                      ការិយាល័យអប់រំ យុវជន និងកីឡា{' '}
                      <input
                        type="text"
                        value={getField('s3_district')}
                        onChange={(e) => setField('s3_district', e.target.value)}
                        className="doc-input w-56"
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="meta-label">ឈ្មោះសាលា</td>
                    <td className="px-2">៖</td>
                    <td>
                      <input
                        type="text"
                        value={getField('s3_school')}
                        onChange={(e) => setField('s3_school', e.target.value)}
                        className="doc-input w-72"
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
              <div className="flex items-baseline gap-1 font-bold">
                <span>សន្លឹកលេខ(១)៖</span>
                <input
                  type="text"
                  value={getField('s3_page1')}
                  onChange={(e) => setField('s3_page1', e.target.value)}
                  className="doc-input w-12 text-center"
                />
                <span>/ (២)៖</span>
                <input
                  type="text"
                  value={getField('s3_page2')}
                  onChange={(e) => setField('s3_page2', e.target.value)}
                  className="doc-input w-12 text-center"
                />
              </div>
            </div>

            <table className="official-table text-[11px]">
              <thead>
                <tr>
                  <th colSpan={9}>ដី</th>
                  <th colSpan={4}>អគារ</th>
                  <th rowSpan={2} className="w-7 print-hide-col no-print">លុប</th>
                </tr>
                <tr>
                  <th className="w-9">ល.រ<br />(៣)</th>
                  <th className="w-20">ការប្រើប្រាស់<br />(៤)(ក)</th>
                  <th className="w-16">ផ្ទៃក្រឡា<br />(ម²)(៥)</th>
                  <th className="w-20">លេខសុរិយោដី<br />(៦)</th>
                  <th className="w-24">តម្លៃសរុបដី<br />(រៀល) (៧)</th>
                  <th className="w-16">ផ្សេងៗ<br />(៨)(ខ)</th>
                  <th className="w-14">ទំនេរ<br />(៩)(គ)</th>
                  <th className="w-44">ទីតាំង<br />(១០)</th>
                  <th className="w-14">ចំនួនអគារនៅលើដី<br />(១១)</th>
                  <th className="w-14">លេខរៀងអគារ<br />(១២)</th>
                  <th className="w-20">ការប្រើប្រាស់<br />(១៣)(ឃ)</th>
                  <th className="w-24">តម្លៃសរុបអគារ<br />រៀល(១៤)</th>
                  <th className="w-14">ទំនេរ<br />(១៥)(ង)</th>
                </tr>
              </thead>
              <tbody>
                {book.tables.s3.map((row, idx) => (
                  <tr key={idx}>
                    <td><input type="text" className="cell-input text-center" value={row.c1 || ''} onChange={(e) => updateTableCell('s3', idx, 'c1', e.target.value)} /></td>
                    <td><input type="text" className="cell-input" value={row.c2 || ''} onChange={(e) => updateTableCell('s3', idx, 'c2', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-right" value={row.c3 || ''} onChange={(e) => updateTableCell('s3', idx, 'c3', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-center" value={row.c4 || ''} onChange={(e) => updateTableCell('s3', idx, 'c4', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-right" value={row.c5 || ''} onChange={(e) => updateTableCell('s3', idx, 'c5', e.target.value)} /></td>
                    <td><input type="text" className="cell-input" value={row.c6 || ''} onChange={(e) => updateTableCell('s3', idx, 'c6', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-center" value={row.c7 || ''} onChange={(e) => updateTableCell('s3', idx, 'c7', e.target.value)} /></td>
                    <td>
                      <textarea
                        rows={4}
                        className="cell-input text-[11px] leading-tight"
                        placeholder={'ភូមិ/មណ្ឌល...\nឃុំ/សង្កាត់...\nស្រុក/ខណ្ឌ...\nខេត្ត/ក្រុង...'}
                        value={row.c8 || ''}
                        onChange={(e) => updateTableCell('s3', idx, 'c8', e.target.value)}
                      />
                    </td>
                    <td><input type="text" className="cell-input text-center" value={row.c9 || ''} onChange={(e) => updateTableCell('s3', idx, 'c9', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-center" value={row.c10 || ''} onChange={(e) => updateTableCell('s3', idx, 'c10', e.target.value)} /></td>
                    <td><input type="text" className="cell-input" value={row.c11 || ''} onChange={(e) => updateTableCell('s3', idx, 'c11', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-right" value={row.c12 || ''} onChange={(e) => updateTableCell('s3', idx, 'c12', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-center" value={row.c13 || ''} onChange={(e) => updateTableCell('s3', idx, 'c13', e.target.value)} /></td>
                    <td className="text-center print-hide-col no-print">
                      <button
                        type="button"
                        onClick={() => removeTableRow('s3', idx)}
                        className="row-del-btn text-rose-600 hover:text-rose-800 font-bold px-1"
                        title="លុបជួរ"
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="footnote text-[11px] leading-snug mt-2">
              <span className="font-bold">(ក)៖</span> ដកស / ដកមស / ដជលស / ដជកសិ / ដវល &nbsp;&nbsp;
              <span className="font-bold">(ខ)៖</span> ដអជត / ដអមច / ដអនជ / ដអអជ / កសជ &nbsp;&nbsp;
              <span className="font-bold">(គ)៖</span> យព / មព / ដអជជ / ដអគជ &nbsp;&nbsp;
              <span className="font-bold">(ឃ)៖</span> អការិ / អបទ / អលំនៅ / អច &nbsp;&nbsp;
              <span className="font-bold">(ង)៖</span> យព / មព
            </div>
            {renderAnnexSigFooter('s3')}
          </div>
        </section>

        {/* ===================================================================== */}
        {/* SHEET 4: 5-សលាកប័ត្រលម្អិតអំពីដី (A4 Landscape Annex 05 Page 7)      */}
        {/* ===================================================================== */}
        <section
          data-sheet-id="4"
          data-orientation="landscape"
          className={`sheet-wrapper ${currentSheetId === 4 ? 'active' : ''}`}
        >
          <div className="paper paper-landscape text-[12px] leading-relaxed">
            <div className="meta-grid text-xs mb-2">
              <table className="meta-table">
                <tbody>
                  <tr>
                    <td className="meta-label">អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ</td>
                    <td className="px-2">៖</td>
                    <td>ក្រសួងអប់រំ យុវជន និងកីឡា</td>
                  </tr>
                  <tr>
                    <td className="meta-label">អង្គភាពប្រើប្រាស់</td>
                    <td className="px-2">៖</td>
                    <td>
                      មន្ទីរអប់រំ យុវជន និងកីឡា{' '}
                      <input type="text" value={getField('s4_province')} onChange={(e) => setField('s4_province', e.target.value)} className="doc-input w-44" />
                      <span className="font-bold ml-4">ប្រភេទ ៖</span>{' '}
                      <input type="text" value={getField('s4_type')} onChange={(e) => setField('s4_type', e.target.value)} className="doc-input w-12 text-center" />
                    </td>
                  </tr>
                  <tr>
                    <td className="meta-label">ការិយាល័យប្រើប្រាស់</td>
                    <td className="px-2">៖</td>
                    <td>
                      ការិយាល័យអប់រំ យុវជន និងកីឡា{' '}
                      <input type="text" value={getField('s4_district')} onChange={(e) => setField('s4_district', e.target.value)} className="doc-input w-48" />
                    </td>
                  </tr>
                  <tr>
                    <td className="meta-label">ឈ្មោះសាលា</td>
                    <td className="px-2">៖</td>
                    <td>
                      <input type="text" value={getField('s4_school')} onChange={(e) => setField('s4_school', e.target.value)} className="doc-input w-72" />
                    </td>
                  </tr>
                </tbody>
              </table>
              <div className="font-bold flex items-baseline gap-1">
                <span>សន្លឹកលេខ(១)៖</span>
                <input type="text" value={getField('s4_page1')} onChange={(e) => setField('s4_page1', e.target.value)} className="doc-input w-12 text-center" />
                <span>/ (២)៖</span>
                <input type="text" value={getField('s4_page2')} onChange={(e) => setField('s4_page2', e.target.value)} className="doc-input w-12 text-center" />
              </div>
            </div>

            <h2 className="text-center font-moul text-base mb-3">សលាកបត្រលម្អិតអំពីដី</h2>

            <div className="space-y-2">
              {/* (3) Usage */}
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                <span className="font-bold">ការប្រើប្រាស់ ( ☑ ) (៣) ៖</span>
                <label className="doc-checkbox-label">
                  <input type="checkbox" checked={getBool('s4_use_urban_built')} onChange={(e) => setField('s4_use_urban_built', e.target.checked)} className="doc-checkbox" /> ដីក្រុងសង់រួច
                </label>
                <label className="doc-checkbox-label">
                  <input type="checkbox" checked={getBool('s4_use_urban_unbuilt')} onChange={(e) => setField('s4_use_urban_unbuilt', e.target.checked)} className="doc-checkbox" /> ដីក្រុងមិនទាន់សង់
                </label>
                <label className="doc-checkbox-label">
                  <input type="checkbox" checked={getBool('s4_use_rural_agri')} onChange={(e) => setField('s4_use_rural_agri', e.target.checked)} className="doc-checkbox" /> ដីជនបទសម្រាប់ប្រើប្រាស់ផ្នែកកសិកម្ម
                </label>
                <span className="font-bold ml-4">ចំនួនអគារនៅលើដី(៤) ៖</span>
                <input type="text" value={getField('s4_bldg_count')} onChange={(e) => setField('s4_bldg_count', e.target.value)} className="doc-input w-24 text-center" />
              </div>

              {/* 2-Col Location + Dimensions/Value */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 border border-black p-2.5">
                <div className="sm:col-span-7 space-y-1.5 sm:border-r sm:border-black sm:pr-3">
                  <div className="flex items-baseline gap-1">
                    <span className="font-bold whitespace-nowrap">ទីតាំង -ខេត្តឬក្រុង(៥) ៖</span>
                    <input type="text" value={getField('s4_loc_prov')} onChange={(e) => setField('s4_loc_prov', e.target.value)} className="doc-input flex-1" />
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className="font-bold whitespace-nowrap pl-8">-ស្រុកឬខណ្ឌ ៖</span>
                    <input type="text" value={getField('s4_loc_dist')} onChange={(e) => setField('s4_loc_dist', e.target.value)} className="doc-input flex-1" />
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className="font-bold whitespace-nowrap">-អាសយដ្ឋានពិតប្រាកដ ៖</span>
                    <input type="text" value={getField('s4_loc_addr')} onChange={(e) => setField('s4_loc_addr', e.target.value)} className="doc-input flex-1" />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    <div className="flex items-baseline gap-1">
                      <span className="font-bold whitespace-nowrap">ប្រើប្រាស់ចាប់ពីថ្ងៃ(៨) ៖</span>
                      <input type="text" value={getField('s4_start_date')} onChange={(e) => setField('s4_start_date', e.target.value)} className="doc-input flex-1" placeholder="ថ្ងៃ/ខែ/ឆ្នាំ" />
                    </div>
                    <div className="flex items-baseline gap-1">
                      <span className="font-bold whitespace-nowrap">លេខសុរិយោដី(៩) ៖</span>
                      <input type="text" value={getField('s4_cadastral_no')} onChange={(e) => setField('s4_cadastral_no', e.target.value)} className="doc-input flex-1" />
                    </div>
                  </div>
                </div>

                <div className="sm:col-span-5 space-y-1.5">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex items-baseline gap-1">
                      <span className="whitespace-nowrap">ទំហំ -ទទឹង(ម៉ែត្រ)៖</span>
                      <input type="text" value={getField('s4_width')} onChange={(e) => setField('s4_width', e.target.value)} className="doc-input flex-1 text-right" />
                    </div>
                    <div className="flex items-baseline gap-1">
                      <span className="whitespace-nowrap">-បណ្តោយ(ម៉ែត្រ)៖</span>
                      <input type="text" value={getField('s4_length')} onChange={(e) => setField('s4_length', e.target.value)} className="doc-input flex-1 text-right" />
                    </div>
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className="font-bold whitespace-nowrap">ផ្ទៃក្រឡា(ម៉ែត្រការ៉េ) ៖</span>
                    <input type="text" value={getField('s4_area')} onChange={(e) => setField('s4_area', e.target.value)} className="doc-input flex-1 text-right font-bold" />
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className="whitespace-nowrap">តម្លៃដីក្នុងមួយម៉ែត្រការ៉េ(ជារៀល) ៖</span>
                    <input type="text" value={getField('s4_sqm_price')} onChange={(e) => setField('s4_sqm_price', e.target.value)} className="doc-input flex-1 text-right" />
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className="font-bold whitespace-nowrap">តម្លៃដីសរុប(ជារៀល) ៖</span>
                    <input type="text" value={getField('s4_value')} onChange={(e) => setField('s4_value', e.target.value)} className="doc-input flex-1 text-right font-bold" />
                  </div>
                </div>
              </div>

              {/* Utilities 3x2 Yes/No Grid + Vacant */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border border-black p-2 bg-slate-50/40 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">ទីតាំងព័ទ្ធរបង(១២) ៖</span>
                    <div className="flex items-center gap-2">
                      <label className="doc-checkbox-label"><input type="checkbox" checked={getBool('s4_fence_yes')} onChange={(e) => setField('s4_fence_yes', e.target.checked)} className="doc-checkbox" /> មាន</label>
                      <label className="doc-checkbox-label"><input type="checkbox" checked={getBool('s4_fence_no')} onChange={(e) => setField('s4_fence_no', e.target.checked)} className="doc-checkbox" /> គ្មាន</label>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">លិចទឹក ៖</span>
                    <div className="flex items-center gap-2">
                      <label className="doc-checkbox-label"><input type="checkbox" checked={getBool('s4_flood_yes')} onChange={(e) => setField('s4_flood_yes', e.target.checked)} className="doc-checkbox" /> មាន</label>
                      <label className="doc-checkbox-label"><input type="checkbox" checked={getBool('s4_flood_no')} onChange={(e) => setField('s4_flood_no', e.target.checked)} className="doc-checkbox" /> គ្មាន</label>
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">មានទឹកគ្រប់គ្រាន់ ៖</span>
                    <div className="flex items-center gap-2">
                      <label className="doc-checkbox-label"><input type="checkbox" checked={getBool('s4_water_yes')} onChange={(e) => setField('s4_water_yes', e.target.checked)} className="doc-checkbox" /> មាន</label>
                      <label className="doc-checkbox-label"><input type="checkbox" checked={getBool('s4_water_no')} onChange={(e) => setField('s4_water_no', e.target.checked)} className="doc-checkbox" /> គ្មាន</label>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">មានអគ្គិសនីគ្រប់គ្រាន់ ៖</span>
                    <div className="flex items-center gap-2">
                      <label className="doc-checkbox-label"><input type="checkbox" checked={getBool('s4_elec_yes')} onChange={(e) => setField('s4_elec_yes', e.target.checked)} className="doc-checkbox" /> មាន</label>
                      <label className="doc-checkbox-label"><input type="checkbox" checked={getBool('s4_elec_no')} onChange={(e) => setField('s4_elec_no', e.target.checked)} className="doc-checkbox" /> គ្មាន</label>
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">ផ្លូវថ្នល់ចូលដល់ទីតាំង ៖</span>
                    <div className="flex items-center gap-2">
                      <label className="doc-checkbox-label"><input type="checkbox" checked={getBool('s4_road_yes')} onChange={(e) => setField('s4_road_yes', e.target.checked)} className="doc-checkbox" /> មាន</label>
                      <label className="doc-checkbox-label"><input type="checkbox" checked={getBool('s4_road_no')} onChange={(e) => setField('s4_road_no', e.target.checked)} className="doc-checkbox" /> គ្មាន</label>
                    </div>
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className="font-bold whitespace-nowrap">ទំនេរ(១៣) ៖</span>
                    <input type="text" value={getField('s4_vacant')} onChange={(e) => setField('s4_vacant', e.target.value)} className="doc-input flex-1" />
                  </div>
                </div>
              </div>

              {/* Borders & Lease */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs">
                <div className="sm:col-span-5 space-y-1 border border-black p-2">
                  <div className="font-bold">(១៤) ព្រំប្រទល់</div>
                  <div className="flex items-baseline gap-1">
                    <span className="whitespace-nowrap">-ខាងកើត ៖</span>
                    <input type="text" value={getField('s4_border_east')} onChange={(e) => setField('s4_border_east', e.target.value)} className="doc-input flex-1" />
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className="whitespace-nowrap">-ខាងលិច ៖</span>
                    <input type="text" value={getField('s4_border_west')} onChange={(e) => setField('s4_border_west', e.target.value)} className="doc-input flex-1" />
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className="whitespace-nowrap">-ខាងជើង ៖</span>
                    <input type="text" value={getField('s4_border_north')} onChange={(e) => setField('s4_border_north', e.target.value)} className="doc-input flex-1" />
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className="whitespace-nowrap">-ខាងត្បូង ៖</span>
                    <input type="text" value={getField('s4_border_south')} onChange={(e) => setField('s4_border_south', e.target.value)} className="doc-input flex-1" />
                  </div>
                </div>

                <div className="sm:col-span-7 space-y-1 border border-black p-2">
                  <div className="font-bold">ប្រសិនបើមានកិច្ចសន្យាជួលដីឬអគារសង់នៅលើដី(១៥) ៖</div>
                  <div className="flex items-baseline gap-1">
                    <span className="whitespace-nowrap">-កម្មវត្ថុចុះកិច្ចសន្យារបស់អ្នកជួល ៖</span>
                    <input type="text" value={getField('s4_lease_purpose')} onChange={(e) => setField('s4_lease_purpose', e.target.value)} className="doc-input flex-1" />
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className="whitespace-nowrap">-ឈ្មោះអ្នកជួល ៖</span>
                    <input type="text" value={getField('s4_lease_name')} onChange={(e) => setField('s4_lease_name', e.target.value)} className="doc-input flex-1" />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="flex items-baseline gap-1">
                      <span className="whitespace-nowrap">-រយៈពេល ៖</span>
                      <input type="text" value={getField('s4_lease_duration')} onChange={(e) => setField('s4_lease_duration', e.target.value)} className="doc-input flex-1" />
                    </div>
                    <div className="flex items-baseline gap-1">
                      <span className="whitespace-nowrap">-ថ្ងៃចុះហត្ថលេខា ៖</span>
                      <input type="text" value={getField('s4_lease_date')} onChange={(e) => setField('s4_lease_date', e.target.value)} className="doc-input flex-1" />
                    </div>
                    <div className="flex items-baseline gap-1">
                      <span className="whitespace-nowrap">-ឈ្នួលប្រចាំឆ្នាំ ៖</span>
                      <input type="text" value={getField('s4_lease_price')} onChange={(e) => setField('s4_lease_price', e.target.value)} className="doc-input flex-1" />
                    </div>
                  </div>
                </div>
              </div>

              {/* (16) Other Information */}
              <div className="text-xs">
                <div className="font-bold mb-1">
                  ព័ត៌មានផ្សេងៗទៀត (វិវាទកម្មសិទ្ធិ ការកាន់កាប់ខុសច្បាប់ ឬសេចក្តីផ្សេងៗ)(១៦) ៖
                </div>
                <textarea
                  rows={2}
                  value={getField('s4_other_info')}
                  onChange={(e) => setField('s4_other_info', e.target.value)}
                  className="w-full border border-black p-1.5 text-xs focus:bg-yellow-50 outline-none resize-y text-black bg-white"
                  placeholder="សរសេរព័ត៌មានបន្ថែមនៅទីនេះ..."
                />
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================== */}
        {/* SHEET 5: 6-សលាកប័ត្រលម្អិតអំពីអគារ (A4 Landscape — Annex 05 Page 8)  */}
        {/* ===================================================================== */}
        {buildingSheets.map((bSheet, bIdx) => {
          const bf = (k: string): string => (typeof bSheet[k] === 'string' ? (bSheet[k] as string) : '');
          const bb = (k: string): boolean => Boolean(bSheet[k]);
          return (
            <section
              key={`bldg-${bIdx}`}
              data-sheet-id="5"
              data-building-idx={bIdx}
              data-orientation="landscape"
              className={`sheet-wrapper ${currentSheetId === 5 && activeBuildingIdx === bIdx ? 'active' : ''}`}
            >
              <div className="paper paper-landscape text-[12px] leading-relaxed">
                <div className="meta-grid text-xs mb-2">
                  <table className="meta-table">
                    <tbody>
                      <tr>
                        <td className="meta-label">អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ</td>
                        <td className="px-2">៖</td>
                        <td>ក្រសួងអប់រំ យុវជន និងកីឡា</td>
                      </tr>
                      <tr>
                        <td className="meta-label">អង្គភាពប្រើប្រាស់</td>
                        <td className="px-2">៖</td>
                        <td>
                          មន្ទីរអប់រំ យុវជន និងកីឡា{' '}
                          <input type="text" value={bf('s5_province')} onChange={(e) => setBuildingField(bIdx, 's5_province', e.target.value)} className="doc-input w-44" />
                          <span className="font-bold ml-4">ប្រភេទ ៖</span>{' '}
                          <input type="text" value={bf('s5_type')} onChange={(e) => setBuildingField(bIdx, 's5_type', e.target.value)} className="doc-input w-12 text-center" />
                        </td>
                      </tr>
                      <tr>
                        <td className="meta-label">ការិយាល័យប្រើប្រាស់</td>
                        <td className="px-2">៖</td>
                        <td>
                          ការិយាល័យអប់រំ យុវជន និងកីឡា{' '}
                          <input type="text" value={bf('s5_district')} onChange={(e) => setBuildingField(bIdx, 's5_district', e.target.value)} className="doc-input w-48" />
                        </td>
                      </tr>
                      <tr>
                        <td className="meta-label">ឈ្មោះសាលា</td>
                        <td className="px-2">៖</td>
                        <td>
                          <input type="text" value={bf('s5_school')} onChange={(e) => setBuildingField(bIdx, 's5_school', e.target.value)} className="doc-input w-72" />
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="text-center font-moul text-sm mb-3">
                  សលាកបត្រលម្អិតនៃអគារសង់លើដីលេខ(១)៖
                  <input type="text" value={bf('s5_land_no')} onChange={(e) => setBuildingField(bIdx, 's5_land_no', e.target.value)} className="doc-input font-body font-bold text-center w-16" />
                  &nbsp; អគារលេខ(២)៖
                  <input type="text" value={bf('s5_bldg_no1')} onChange={(e) => setBuildingField(bIdx, 's5_bldg_no1', e.target.value)} className="doc-input font-body font-bold text-center w-14" />
                  / (៣)៖
                  <input type="text" value={bf('s5_bldg_no2')} onChange={(e) => setBuildingField(bIdx, 's5_bldg_no2', e.target.value)} className="doc-input font-body font-bold text-center w-14" />
                </div>

                <div className="space-y-2.5">
                  {/* (4) Usage */}
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-xs">
                    <span className="font-bold">ការប្រើប្រាស់ (គូស √ )(៤) ៖</span>
                    <label className="doc-checkbox-label"><input type="checkbox" checked={bb('s5_use_office')} onChange={(e) => setBuildingField(bIdx, 's5_use_office', e.target.checked)} className="doc-checkbox" /> ការិយាល័យ</label>
                    <label className="doc-checkbox-label"><input type="checkbox" checked={bb('s5_use_tech')} onChange={(e) => setBuildingField(bIdx, 's5_use_tech', e.target.checked)} className="doc-checkbox" /> អគារបច្ចេកទេស</label>
                    <label className="doc-checkbox-label"><input type="checkbox" checked={bb('s5_use_res')} onChange={(e) => setBuildingField(bIdx, 's5_use_res', e.target.checked)} className="doc-checkbox" /> លំនៅឋាន</label>
                    <label className="doc-checkbox-label"><input type="checkbox" checked={bb('s5_use_mixed')} onChange={(e) => setBuildingField(bIdx, 's5_use_mixed', e.target.checked)} className="doc-checkbox" /> ចម្រុះ</label>
                  </div>

                  {/* Two-Column Details Layout */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 border border-black p-2.5 text-xs">
                    <div className="sm:col-span-7 space-y-1.5 sm:border-r sm:border-black sm:pr-3">
                      <div className="flex items-baseline gap-1">
                        <span className="font-bold whitespace-nowrap">ទីតាំង -ខេត្តឬក្រុង(៥) ៖</span>
                        <input type="text" value={bf('s5_loc_prov')} onChange={(e) => setBuildingField(bIdx, 's5_loc_prov', e.target.value)} className="doc-input flex-1" />
                      </div>
                      <div className="flex items-baseline gap-1">
                        <span className="font-bold whitespace-nowrap pl-8">-ក្រុង-ស្រុក-ខ័ណ្ឌ ៖</span>
                        <input type="text" value={bf('s5_loc_dist')} onChange={(e) => setBuildingField(bIdx, 's5_loc_dist', e.target.value)} className="doc-input flex-1" />
                      </div>
                      <div className="flex items-baseline gap-1">
                        <span className="font-bold whitespace-nowrap">អាសយដ្ឋានពិតប្រាកដ ៖</span>
                        <input type="text" value={bf('s5_loc_addr')} onChange={(e) => setBuildingField(bIdx, 's5_loc_addr', e.target.value)} className="doc-input flex-1" />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1">
                        <span className="font-bold">ប្រភេទសំណង់ (គូស √ )(៩) ៖</span>
                        <label className="doc-checkbox-label"><input type="checkbox" checked={bb('s5_mat_stone')} onChange={(e) => setBuildingField(bIdx, 's5_mat_stone', e.target.checked)} className="doc-checkbox" /> ធ្វើអំពីថ្ម</label>
                        <label className="doc-checkbox-label"><input type="checkbox" checked={bb('s5_mat_wood')} onChange={(e) => setBuildingField(bIdx, 's5_mat_wood', e.target.checked)} className="doc-checkbox" /> ធ្វើអំពីឈើ</label>
                        <label className="doc-checkbox-label"><input type="checkbox" checked={bb('s5_mat_mix')} onChange={(e) => setBuildingField(bIdx, 's5_mat_mix', e.target.checked)} className="doc-checkbox" /> ធ្វើអំពីចម្រុះ</label>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                        <div className="flex items-baseline gap-1">
                          <span className="font-bold whitespace-nowrap">កាលបរិច្ឆេទសាងសង់(១១) ៖</span>
                          <input type="text" value={bf('s5_build_start')} onChange={(e) => setBuildingField(bIdx, 's5_build_start', e.target.value)} className="doc-input flex-1" />
                        </div>
                        <div className="flex items-baseline gap-1">
                          <span className="font-bold whitespace-nowrap">បញ្ចប់សាងសង់(១២) ៖</span>
                          <input type="text" value={bf('s5_build_end')} onChange={(e) => setBuildingField(bIdx, 's5_build_end', e.target.value)} className="doc-input flex-1" />
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div className="flex items-baseline gap-1">
                          <span className="font-bold whitespace-nowrap">ប្រើប្រាស់(១៣) ៖</span>
                          <input type="text" value={bf('s5_use_date')} onChange={(e) => setBuildingField(bIdx, 's5_use_date', e.target.value)} className="doc-input flex-1" />
                        </div>
                        <div className="flex items-baseline gap-1">
                          <span className="font-bold whitespace-nowrap">ចំនួនជាន់(១៤) ៖</span>
                          <input type="text" value={bf('s5_floors')} onChange={(e) => setBuildingField(bIdx, 's5_floors', e.target.value)} className="doc-input flex-1" />
                        </div>
                        <div className="flex items-baseline gap-1">
                          <span className="font-bold whitespace-nowrap">បរិយាយជាន់(១៥) ៖</span>
                          <input type="text" value={bf('s5_floor_desc')} onChange={(e) => setBuildingField(bIdx, 's5_floor_desc', e.target.value)} className="doc-input flex-1" />
                        </div>
                      </div>
                    </div>

                    <div className="sm:col-span-5 space-y-1.5">
                      <div className="flex items-baseline gap-1">
                        <span className="whitespace-nowrap">ទំហំ -ទទឹង(ម៉ែត្រ)(៦) ៖</span>
                        <input type="text" value={bf('s5_width')} onChange={(e) => setBuildingField(bIdx, 's5_width', e.target.value)} className="doc-input flex-1 text-right" placeholder="0" />
                      </div>
                      <div className="flex items-baseline gap-1">
                        <span className="whitespace-nowrap pl-8">-បណ្តោយ(ម៉ែត្រ) ៖</span>
                        <input type="text" value={bf('s5_length')} onChange={(e) => setBuildingField(bIdx, 's5_length', e.target.value)} className="doc-input flex-1 text-right" placeholder="0" />
                      </div>
                      <div className="flex items-baseline gap-1">
                        <span className="font-bold whitespace-nowrap">ផ្ទៃក្រឡា(ម៉ែត្រការ៉េ)(៧) ៖</span>
                        <input type="text" value={bf('s5_area')} onChange={(e) => setBuildingField(bIdx, 's5_area', e.target.value)} className="doc-input flex-1 text-right font-bold" placeholder="0" />
                      </div>
                      <div className="flex items-baseline gap-1">
                        <span className="font-bold whitespace-nowrap">តម្លៃអគារសរុប (រៀល)(៨) ៖</span>
                        <input type="text" value={bf('s5_total_value')} onChange={(e) => setBuildingField(bIdx, 's5_total_value', e.target.value)} className="doc-input flex-1 text-right" />
                      </div>
                      <div className="flex items-baseline gap-1">
                        <span className="font-bold whitespace-nowrap">លេខចុះបញ្ជីសុរិយោដី(១០) ៖</span>
                        <input type="text" value={bf('s5_cadastral')} onChange={(e) => setBuildingField(bIdx, 's5_cadastral', e.target.value)} className="doc-input flex-1" />
                      </div>
                    </div>
                  </div>

                  {/* (16) Utilities + Vacant */}
                  <div className="border border-black p-2.5 flex flex-wrap items-center justify-between gap-4 bg-slate-50/40 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-bold">មានទឹក (១៦)៖</span>
                      <label className="doc-checkbox-label"><input type="checkbox" checked={bb('s5_water_yes')} onChange={(e) => setBuildingField(bIdx, 's5_water_yes', e.target.checked)} className="doc-checkbox" /> មាន</label>
                      <label className="doc-checkbox-label"><input type="checkbox" checked={bb('s5_water_no')} onChange={(e) => setBuildingField(bIdx, 's5_water_no', e.target.checked)} className="doc-checkbox" /> គ្មាន</label>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold">ទូរស័ព្ទ ៖</span>
                      <label className="doc-checkbox-label"><input type="checkbox" checked={bb('s5_phone_yes')} onChange={(e) => setBuildingField(bIdx, 's5_phone_yes', e.target.checked)} className="doc-checkbox" /> មាន</label>
                      <label className="doc-checkbox-label"><input type="checkbox" checked={bb('s5_phone_no')} onChange={(e) => setBuildingField(bIdx, 's5_phone_no', e.target.checked)} className="doc-checkbox" /> គ្មាន</label>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold">អគ្គិសនី ៖</span>
                      <label className="doc-checkbox-label"><input type="checkbox" checked={bb('s5_elec_yes')} onChange={(e) => setBuildingField(bIdx, 's5_elec_yes', e.target.checked)} className="doc-checkbox" /> មាន</label>
                      <label className="doc-checkbox-label"><input type="checkbox" checked={bb('s5_elec_no')} onChange={(e) => setBuildingField(bIdx, 's5_elec_no', e.target.checked)} className="doc-checkbox" /> គ្មាន</label>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold">ទំនេរ ៖</span>
                      <label className="doc-checkbox-label"><input type="checkbox" checked={bb('s5_vacant_yes')} onChange={(e) => setBuildingField(bIdx, 's5_vacant_yes', e.target.checked)} className="doc-checkbox" /> មាន</label>
                      <label className="doc-checkbox-label"><input type="checkbox" checked={bb('s5_vacant_no')} onChange={(e) => setBuildingField(bIdx, 's5_vacant_no', e.target.checked)} className="doc-checkbox" /> គ្មាន</label>
                    </div>
                  </div>

                  {/* (18) General Condition Matrix */}
                  <div className="pt-1 text-xs">
                    <div className="font-bold mb-1.5">ស្ថានភាពទូទៅ (១៨)៖</div>
                    <table className="official-table max-w-xl">
                      <thead>
                        <tr>
                          <th className="w-52">(គំនូស √)</th>
                          <th className="w-28">ល្អ</th>
                          <th className="w-28">មធ្យម</th>
                          <th className="w-28">អន់</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td className="font-bold px-3 py-1.5">មានតែជញ្ជាំង</td>
                          <td className="text-center"><input type="checkbox" checked={bb('s5_cond_wall_good')} onChange={(e) => setBuildingField(bIdx, 's5_cond_wall_good', e.target.checked)} className="doc-checkbox" /></td>
                          <td className="text-center"><input type="checkbox" checked={bb('s5_cond_wall_med')} onChange={(e) => setBuildingField(bIdx, 's5_cond_wall_med', e.target.checked)} className="doc-checkbox" /></td>
                          <td className="text-center"><input type="checkbox" checked={bb('s5_cond_wall_poor')} onChange={(e) => setBuildingField(bIdx, 's5_cond_wall_poor', e.target.checked)} className="doc-checkbox" /></td>
                        </tr>
                        <tr>
                          <td className="font-bold px-3 py-1.5">ដំបូល</td>
                          <td className="text-center"><input type="checkbox" checked={bb('s5_cond_roof_good')} onChange={(e) => setBuildingField(bIdx, 's5_cond_roof_good', e.target.checked)} className="doc-checkbox" /></td>
                          <td className="text-center"><input type="checkbox" checked={bb('s5_cond_roof_med')} onChange={(e) => setBuildingField(bIdx, 's5_cond_roof_med', e.target.checked)} className="doc-checkbox" /></td>
                          <td className="text-center"><input type="checkbox" checked={bb('s5_cond_roof_poor')} onChange={(e) => setBuildingField(bIdx, 's5_cond_roof_poor', e.target.checked)} className="doc-checkbox" /></td>
                        </tr>
                        <tr>
                          <td className="font-bold px-3 py-1.5">រៀបចំខាងក្នុង</td>
                          <td className="text-center"><input type="checkbox" checked={bb('s5_cond_int_good')} onChange={(e) => setBuildingField(bIdx, 's5_cond_int_good', e.target.checked)} className="doc-checkbox" /></td>
                          <td className="text-center"><input type="checkbox" checked={bb('s5_cond_int_med')} onChange={(e) => setBuildingField(bIdx, 's5_cond_int_med', e.target.checked)} className="doc-checkbox" /></td>
                          <td className="text-center"><input type="checkbox" checked={bb('s5_cond_int_poor')} onChange={(e) => setBuildingField(bIdx, 's5_cond_int_poor', e.target.checked)} className="doc-checkbox" /></td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </section>
          );
        })}

        {/* ===================================================================== */}
        {/* SHEET 6: 7-តារាងបច្ចេកទេសនិងឧស្សាហកម្ម (A4 Landscape)                 */}
        {/* ===================================================================== */}
        <section
          data-sheet-id="6"
          data-orientation="landscape"
          className={`sheet-wrapper ${currentSheetId === 6 ? 'active' : ''}`}
        >
          <div className="paper paper-landscape">
            <h2 className="text-center font-moul text-base mb-3">តារាងបរិក្ខារបច្ចេកទេស និងឧស្សាហកម្ម</h2>

            <div className="meta-grid text-xs mb-2">
              <table className="meta-table">
                <tbody>
                  <tr>
                    <td className="meta-label">អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ</td>
                    <td className="px-2">៖</td>
                    <td>ក្រសួងអប់រំ យុវជន និងកីឡា</td>
                  </tr>
                  <tr>
                    <td className="meta-label">អង្គភាពប្រើប្រាស់</td>
                    <td className="px-2">៖</td>
                    <td>
                      មន្ទីរអប់រំ យុវជន និងកីឡា <input type="text" value={getField('s6_province')} onChange={(e) => setField('s6_province', e.target.value)} className="doc-input w-48" />
                      <span className="font-bold ml-4">ប្រភេទ ៖</span>{' '}
                      <input type="text" value={getField('s6_type')} onChange={(e) => setField('s6_type', e.target.value)} className="doc-input w-12 text-center" />
                    </td>
                  </tr>
                  <tr>
                    <td className="meta-label">ការិយាល័យប្រើប្រាស់</td>
                    <td className="px-2">៖</td>
                    <td>ការិយាល័យអប់រំ យុវជន និងកីឡា <input type="text" value={getField('s6_district')} onChange={(e) => setField('s6_district', e.target.value)} className="doc-input w-56" /></td>
                  </tr>
                  <tr>
                    <td className="meta-label">ឈ្មោះសាលា</td>
                    <td className="px-2">៖</td>
                    <td><input type="text" value={getField('s6_school')} onChange={(e) => setField('s6_school', e.target.value)} className="doc-input w-72" /></td>
                  </tr>
                </tbody>
              </table>
              <div className="flex items-baseline gap-1 font-bold">
                <span>សន្លឹកលេខ(១)៖</span>
                <input type="text" value={getField('s6_page1')} onChange={(e) => setField('s6_page1', e.target.value)} className="doc-input w-12 text-center" />
                <span>/ (២)៖</span>
                <input type="text" value={getField('s6_page2')} onChange={(e) => setField('s6_page2', e.target.value)} className="doc-input w-12 text-center" />
              </div>
            </div>

            <table className="official-table">
              <thead>
                <tr>
                  <th rowSpan={2} className="w-10">ល.រ<br />(៣)</th>
                  <th rowSpan={2}>បរិយាយ<br />(៤)</th>
                  <th rowSpan={2} className="w-36">ឈ្មោះអ្នកផលិត<br />(៥)</th>
                  <th rowSpan={2} className="w-28">ថ្ងៃខែឆ្នាំប្រើប្រាស់<br />(៦)</th>
                  <th rowSpan={2} className="w-28">តម្លៃ (រៀល)<br />(៧)</th>
                  <th rowSpan={2} className="w-24">ស្ថានភាព<br />(៨)(ក)</th>
                  <th colSpan={3}>អាសយដ្ឋានប្រើប្រាស់</th>
                  <th rowSpan={2} className="w-8 print-hide-col no-print">លុប</th>
                </tr>
                <tr>
                  <th className="w-40">ទីតាំងស្ថិតនៅ (៩)</th>
                  <th className="w-20">លេខដី (១០)</th>
                  <th className="w-20">លេខអគារ (១១)</th>
                </tr>
              </thead>
              <tbody>
                {book.tables.s6.map((row, idx) => (
                  <tr key={idx}>
                    <td><input type="text" className="cell-input text-center" value={row.c1 || ''} onChange={(e) => updateTableCell('s6', idx, 'c1', e.target.value)} /></td>
                    <td><input type="text" className="cell-input" value={row.c2 || ''} onChange={(e) => updateTableCell('s6', idx, 'c2', e.target.value)} /></td>
                    <td><input type="text" className="cell-input" value={row.c3 || ''} onChange={(e) => updateTableCell('s6', idx, 'c3', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-center" value={row.c4 || ''} onChange={(e) => updateTableCell('s6', idx, 'c4', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-right" value={row.c5 || ''} onChange={(e) => updateTableCell('s6', idx, 'c5', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-center" value={row.c6 || ''} onChange={(e) => updateTableCell('s6', idx, 'c6', e.target.value)} /></td>
                    <td><input type="text" className="cell-input" value={row.c7 || ''} onChange={(e) => updateTableCell('s6', idx, 'c7', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-center" value={row.c8 || ''} onChange={(e) => updateTableCell('s6', idx, 'c8', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-center" value={row.c9 || ''} onChange={(e) => updateTableCell('s6', idx, 'c9', e.target.value)} /></td>
                    <td className="text-center print-hide-col no-print">
                      <button
                        type="button"
                        onClick={() => removeTableRow('s6', idx)}
                        className="row-del-btn text-rose-600 hover:text-rose-800 font-bold px-1"
                        title="លុបជួរ"
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="footnote italic">
              <span className="font-bold not-italic">(ក):</span> ល្អ / មធ្យម / អន់ / ខូច
            </div>
            {renderAnnexSigFooter('s6')}
          </div>
        </section>

        {/* ===================================================================== */}
        {/* SHEET 7: 8-តារាងយានយន្តនិងគ្រឿងចក្រ (A4 Landscape)                    */}
        {/* ===================================================================== */}
        <section
          data-sheet-id="7"
          data-orientation="landscape"
          className={`sheet-wrapper ${currentSheetId === 7 ? 'active' : ''}`}
        >
          <div className="paper paper-landscape">
            <h2 className="text-center font-moul text-base mb-3">តារាងយានយន្ត និងគ្រឿងចក្រ</h2>

            <div className="meta-grid text-xs mb-2">
              <table className="meta-table">
                <tbody>
                  <tr>
                    <td className="meta-label">អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ</td>
                    <td className="px-2">៖</td>
                    <td>ក្រសួងអប់រំ យុវជន និងកីឡា</td>
                  </tr>
                  <tr>
                    <td className="meta-label">អង្គភាពប្រើប្រាស់</td>
                    <td className="px-2">៖</td>
                    <td>
                      មន្ទីរអប់រំ យុវជន និងកីឡា <input type="text" value={getField('s7_province')} onChange={(e) => setField('s7_province', e.target.value)} className="doc-input w-48" />
                      <span className="font-bold ml-4">ប្រភេទ ៖</span>{' '}
                      <input type="text" value={getField('s7_type')} onChange={(e) => setField('s7_type', e.target.value)} className="doc-input w-12 text-center" />
                    </td>
                  </tr>
                  <tr>
                    <td className="meta-label">ការិយាល័យប្រើប្រាស់</td>
                    <td className="px-2">៖</td>
                    <td>ការិយាល័យអប់រំ យុវជន និងកីឡា <input type="text" value={getField('s7_district')} onChange={(e) => setField('s7_district', e.target.value)} className="doc-input w-56" /></td>
                  </tr>
                  <tr>
                    <td className="meta-label">ឈ្មោះសាលា</td>
                    <td className="px-2">៖</td>
                    <td><input type="text" value={getField('s7_school')} onChange={(e) => setField('s7_school', e.target.value)} className="doc-input w-72" /></td>
                  </tr>
                </tbody>
              </table>
              <div className="flex items-baseline gap-1 font-bold">
                <span>សន្លឹកលេខ(១)៖</span>
                <input type="text" value={getField('s7_page1')} onChange={(e) => setField('s7_page1', e.target.value)} className="doc-input w-12 text-center" />
                <span>/ (២)៖</span>
                <input type="text" value={getField('s7_page2')} onChange={(e) => setField('s7_page2', e.target.value)} className="doc-input w-12 text-center" />
              </div>
            </div>

            <table className="official-table text-[11px]">
              <thead>
                <tr>
                  <th className="w-9">ល.រ<br />(៣)</th>
                  <th className="w-16">តាមប្រភេទ<br />(៤)(ក)</th>
                  <th className="w-28">បរិយាយ<br />(៥)</th>
                  <th className="w-24">ថ្ងៃខែឆ្នាំប្រើប្រាស់<br />(៦)</th>
                  <th className="w-44">អត្តសញ្ញាណកម្ម<br />(៧)</th>
                  <th className="w-52">សញ្ញាជាចរិកលក្ខណៈ<br />(៨)</th>
                  <th className="w-24">តំលៃ (រៀល)<br />(៩)</th>
                  <th className="w-16">ស្ថានភាព<br />(១០)</th>
                  <th className="w-20">ប្រភព</th>
                  <th className="w-24">អ្នកប្រើប្រាស់</th>
                  <th className="w-8 print-hide-col no-print">លុប</th>
                </tr>
              </thead>
              <tbody>
                {book.tables.s7.map((row, idx) => (
                  <tr key={idx} className="align-top">
                    <td className="align-middle"><input type="text" className="cell-input text-center" value={row.c1 || ''} onChange={(e) => updateTableCell('s7', idx, 'c1', e.target.value)} /></td>
                    <td className="align-middle"><input type="text" className="cell-input text-center" value={row.c2 || ''} onChange={(e) => updateTableCell('s7', idx, 'c2', e.target.value)} /></td>
                    <td className="align-middle"><textarea rows={3} className="cell-input" value={row.c3 || ''} onChange={(e) => updateTableCell('s7', idx, 'c3', e.target.value)} /></td>
                    <td className="align-middle"><input type="text" className="cell-input text-center" value={row.c4 || ''} onChange={(e) => updateTableCell('s7', idx, 'c4', e.target.value)} /></td>
                    <td className="p-0" style={{ padding: 0 }}>
                      <div className="divide-y divide-black">
                        <div className="px-1.5 py-1 flex items-center gap-1">
                          <span className="whitespace-nowrap">.ឈ្មោះអ្នកផលិត៖</span>
                          <input type="text" className="cell-input" value={row.id_maker || ''} onChange={(e) => updateTableCell('s7', idx, 'id_maker', e.target.value)} />
                        </div>
                        <div className="px-1.5 py-1 flex items-center gap-1">
                          <span className="whitespace-nowrap">.ឈ្មោះសម្គាល់៖</span>
                          <input type="text" className="cell-input" value={row.id_model || ''} onChange={(e) => updateTableCell('s7', idx, 'id_model', e.target.value)} />
                        </div>
                      </div>
                    </td>
                    <td className="p-0" style={{ padding: 0 }}>
                      <div className="divide-y divide-black">
                        <div className="px-1.5 py-0.5 flex items-center gap-1">
                          <span className="whitespace-nowrap">.ថ្ងៃខែឆ្នាំធ្វើ៖</span>
                          <input type="text" className="cell-input" value={row.ch_year || ''} onChange={(e) => updateTableCell('s7', idx, 'ch_year', e.target.value)} />
                        </div>
                        <div className="px-1.5 py-0.5 flex items-center gap-1">
                          <span className="whitespace-nowrap">.កម្លាំង(សេះ)៖</span>
                          <input type="text" className="cell-input" value={row.ch_hp || ''} onChange={(e) => updateTableCell('s7', idx, 'ch_hp', e.target.value)} />
                        </div>
                        <div className="px-1.5 py-0.5 flex items-center gap-1">
                          <span className="whitespace-nowrap">.លេខតួ៖</span>
                          <input type="text" className="cell-input" value={row.ch_chassis || ''} onChange={(e) => updateTableCell('s7', idx, 'ch_chassis', e.target.value)} />
                        </div>
                        <div className="px-1.5 py-0.5 flex items-center gap-1">
                          <span className="whitespace-nowrap">.លេខម៉ាស៊ីន៖</span>
                          <input type="text" className="cell-input" value={row.ch_engine || ''} onChange={(e) => updateTableCell('s7', idx, 'ch_engine', e.target.value)} />
                        </div>
                        <div className="px-1.5 py-0.5 flex items-center gap-1">
                          <span className="whitespace-nowrap">.ផ្លាកលេខ៖</span>
                          <input type="text" className="cell-input" value={row.ch_plate || ''} onChange={(e) => updateTableCell('s7', idx, 'ch_plate', e.target.value)} />
                        </div>
                        <div className="px-1.5 py-0.5 flex items-center gap-1">
                          <span className="whitespace-nowrap">.ផ្សេងៗ៖</span>
                          <input type="text" className="cell-input" value={row.ch_other || ''} onChange={(e) => updateTableCell('s7', idx, 'ch_other', e.target.value)} />
                        </div>
                      </div>
                    </td>
                    <td className="align-middle"><input type="text" className="cell-input text-right" value={row.c7 || ''} onChange={(e) => updateTableCell('s7', idx, 'c7', e.target.value)} /></td>
                    <td className="align-middle"><input type="text" className="cell-input text-center" value={row.c8 || ''} onChange={(e) => updateTableCell('s7', idx, 'c8', e.target.value)} /></td>
                    <td className="align-middle"><input type="text" className="cell-input text-center" value={row.c9 || ''} onChange={(e) => updateTableCell('s7', idx, 'c9', e.target.value)} /></td>
                    <td className="align-middle"><input type="text" className="cell-input" value={row.c10 || ''} onChange={(e) => updateTableCell('s7', idx, 'c10', e.target.value)} /></td>
                    <td className="text-center align-middle print-hide-col no-print">
                      <button
                        type="button"
                        onClick={() => removeTableRow('s7', idx)}
                        className="row-del-btn text-rose-600 hover:text-rose-800 font-bold px-1"
                        title="លុបជួរ"
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="footnote italic">
              <span className="font-bold not-italic">(ក):</span> រដជ / រជជ / គច
            </div>
            {renderAnnexSigFooter('s7')}
          </div>
        </section>

        {/* ===================================================================== */}
        {/* SHEET 8: 9-តារាងសម្ភារៈ និងសង្ហារឹម (A4 Landscape)                    */}
        {/* ===================================================================== */}
        <section
          data-sheet-id="8"
          data-orientation="landscape"
          className={`sheet-wrapper ${currentSheetId === 8 ? 'active' : ''}`}
        >
          <div className="paper paper-landscape">
            <h2 className="text-center font-moul text-base mb-3">តារាងសម្ភារៈ និងសង្ហារិម</h2>

            <div className="meta-grid text-xs mb-2">
              <table className="meta-table">
                <tbody>
                  <tr>
                    <td className="meta-label">អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ</td>
                    <td className="px-2">៖</td>
                    <td>ក្រសួងអប់រំ យុវជន និងកីឡា</td>
                  </tr>
                  <tr>
                    <td className="meta-label">អង្គភាពប្រើប្រាស់</td>
                    <td className="px-2">៖</td>
                    <td>
                      មន្ទីរអប់រំ យុវជន និងកីឡា <input type="text" value={getField('s8_province')} onChange={(e) => setField('s8_province', e.target.value)} className="doc-input w-48" />
                      <span className="font-bold ml-4">ប្រភេទ ៖</span>{' '}
                      <input type="text" value={getField('s8_type')} onChange={(e) => setField('s8_type', e.target.value)} className="doc-input w-12 text-center" />
                    </td>
                  </tr>
                  <tr>
                    <td className="meta-label">ការិយាល័យប្រើប្រាស់</td>
                    <td className="px-2">៖</td>
                    <td>ការិយាល័យអប់រំ យុវជន និងកីឡា <input type="text" value={getField('s8_district')} onChange={(e) => setField('s8_district', e.target.value)} className="doc-input w-56" /></td>
                  </tr>
                  <tr>
                    <td className="meta-label">ឈ្មោះសាលា</td>
                    <td className="px-2">៖</td>
                    <td><input type="text" value={getField('s8_school')} onChange={(e) => setField('s8_school', e.target.value)} className="doc-input w-72" /></td>
                  </tr>
                </tbody>
              </table>
              <div className="flex items-baseline gap-1 font-bold">
                <span>សន្លឹកលេខ(១)៖</span>
                <input type="text" value={getField('s8_page1')} onChange={(e) => setField('s8_page1', e.target.value)} className="doc-input w-12 text-center" />
                <span>/ (២)៖</span>
                <input type="text" value={getField('s8_page2')} onChange={(e) => setField('s8_page2', e.target.value)} className="doc-input w-12 text-center" />
              </div>
            </div>

            <table className="official-table text-[11px]">
              <thead>
                <tr>
                  <th rowSpan={2} className="w-9">ល.រ<br />(៣)</th>
                  <th rowSpan={2} className="w-16">តាមប្រភេទ<br />(៤)(ក)</th>
                  <th rowSpan={2}>បរិយាយ<br />(៥)</th>
                  <th rowSpan={2} className="w-24">ថ្ងៃខែឆ្នាំប្រើប្រាស់<br />(៦)</th>
                  <th colSpan={3}>អត្តសញ្ញាណកម្ម(៧)</th>
                  <th rowSpan={2} className="w-16">បរិមាណ<br />(៨)</th>
                  <th rowSpan={2} className="w-24">តម្លៃ (រៀល)<br />(៩)</th>
                  <th rowSpan={2} className="w-16">ស្ថានភាព<br />(១០)(ខ)</th>
                  <th rowSpan={2} className="w-16">ប្រភព</th>
                  <th rowSpan={2} className="w-20">អ្នកប្រើប្រាស់</th>
                  <th rowSpan={2} className="w-24">ស្លាកសំគាល់លើសម្ភារៈ</th>
                  <th rowSpan={2} className="w-12 print-hide-col no-print">QR/លុប</th>
                </tr>
                <tr>
                  <th className="w-24">ឈ្មោះអ្នកផលិត</th>
                  <th className="w-24">ឈ្មោះសំគាល់</th>
                  <th className="w-20">លេខតាមធុន</th>
                </tr>
              </thead>
              <tbody>
                {book.tables.s8.map((row, idx) => (
                  <tr key={idx}>
                    <td><input type="text" className="cell-input text-center" value={row.c1 || ''} onChange={(e) => updateTableCell('s8', idx, 'c1', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-center" value={row.c2 || ''} onChange={(e) => updateTableCell('s8', idx, 'c2', e.target.value)} /></td>
                    <td><input type="text" className="cell-input" value={row.c3 || ''} onChange={(e) => updateTableCell('s8', idx, 'c3', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-center" value={row.c4 || ''} onChange={(e) => updateTableCell('s8', idx, 'c4', e.target.value)} /></td>
                    <td><input type="text" className="cell-input" value={row.c5 || ''} onChange={(e) => updateTableCell('s8', idx, 'c5', e.target.value)} /></td>
                    <td><input type="text" className="cell-input" value={row.c6 || ''} onChange={(e) => updateTableCell('s8', idx, 'c6', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-center" value={row.c7 || ''} onChange={(e) => updateTableCell('s8', idx, 'c7', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-right" value={row.c8 || ''} onChange={(e) => updateTableCell('s8', idx, 'c8', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-right" value={row.c9 || ''} onChange={(e) => updateTableCell('s8', idx, 'c9', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-center" value={row.c10 || ''} onChange={(e) => updateTableCell('s8', idx, 'c10', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-center" value={row.c11 || ''} onChange={(e) => updateTableCell('s8', idx, 'c11', e.target.value)} /></td>
                    <td><input type="text" className="cell-input" value={row.c12 || ''} onChange={(e) => updateTableCell('s8', idx, 'c12', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-center" value={row.c13 || ''} onChange={(e) => updateTableCell('s8', idx, 'c13', e.target.value)} /></td>
                    <td className="text-center print-hide-col no-print">
                      <div className="inline-flex items-center gap-1">
                        {String(row.c3 || '').trim() && (
                          <button
                            type="button"
                            onClick={() => void onPrintSingleRowQr(row, idx)}
                            className="text-blue-700 hover:text-blue-900 font-bold text-[10px] px-1 border border-blue-300 rounded bg-blue-50"
                            title="បោះពុម្ពស្លាក QR សម្រាប់ជួរនេះ"
                          >
                            QR
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removeTableRow('s8', idx)}
                          className="row-del-btn text-rose-600 hover:text-rose-800 font-bold px-1"
                          title="លុបជួរ"
                        >
                          ✕
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-bold">
                  <td colSpan={7} className="text-right pr-3 py-1.5">សរុប</td>
                  <td className="text-right pr-1.5">{sheet8Totals.totalQty.toLocaleString('en-US')}</td>
                  <td className="text-right pr-1.5">{sheet8Totals.totalPrice.toLocaleString('en-US')}</td>
                  <td colSpan={4} />
                  <td className="print-hide-col no-print" />
                </tr>
              </tfoot>
            </table>

            <div className="footnote flex flex-wrap gap-x-8 gap-y-1 italic">
              <div><span className="font-bold not-italic">(ក):</span> សការិ/ សភការិ/ សភពវ/ សភបទ</div>
              <div><span className="font-bold not-italic">(ខ):</span> ល្អ / មធ្យម / អន់ / ខូច</div>
            </div>
            {renderAnnexSigFooter('s8')}
          </div>
        </section>

        {/* ===================================================================== */}
        {/* SHEET 9: ហត្ថលេខាផ្ទៃក្នុង (A4 Landscape — Annex 05 Page 5)           */}
        {/* ===================================================================== */}
        <section
          data-sheet-id="9"
          data-orientation="landscape"
          className={`sheet-wrapper ${currentSheetId === 9 ? 'active' : ''}`}
        >
          <div className="paper paper-landscape text-[13px] leading-relaxed">
            <div className="motto mb-3">
              <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
              <div>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
              <div className="ornament">— ◈ —</div>
            </div>

            <div className="text-center font-moul text-base mb-5">
              តារាងបញ្ជីសារពើភណ្ឌទ្រព្យសម្បត្តិរដ្ឋឆ្នាំ{' '}
              <input type="text" value={getField('s9_year')} onChange={(e) => setField('s9_year', e.target.value)} className="doc-input font-moul text-base text-center w-24" />
            </div>

            <div className="space-y-2 mb-8">
              <div>
                <span className="font-bold">អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ ៖</span> ក្រសួងអប់រំ យុវជន និងកីឡា
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-4">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="font-bold">អង្គភាពប្រើប្រាស់ ៖</span>
                  <span>មន្ទីរអប់រំ យុវជន និងកីឡារាជធានី/ខេត្ត</span>
                  <input type="text" value={getField('s9_province')} onChange={(e) => setField('s9_province', e.target.value)} className="doc-input w-40" />
                  <span className="font-bold ml-3">ប្រភេទ ៖</span>
                  <input type="text" value={getField('s9_type')} onChange={(e) => setField('s9_type', e.target.value)} className="doc-input w-14 text-center" />
                </div>
                <div className="flex items-baseline gap-1 font-bold">
                  <span>លេខ</span>
                  <input type="text" value={getField('s9_no1')} onChange={(e) => setField('s9_no1', e.target.value)} className="doc-input w-12 text-center" />
                  <span>/</span>
                  <input type="text" value={getField('s9_no2')} onChange={(e) => setField('s9_no2', e.target.value)} className="doc-input w-12 text-center" />
                </div>
              </div>
              <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
                <div className="flex items-baseline gap-1">
                  <span className="font-bold whitespace-nowrap">ការិយាល័យប្រើប្រាស់ ៖</span>
                  <span>ការិយាល័យអប់រំ យុវជន និងកីឡា</span>
                  <input type="text" value={getField('s9_district')} onChange={(e) => setField('s9_district', e.target.value)} className="doc-input w-48" />
                </div>
                <div className="flex items-baseline gap-1 flex-1 min-w-[240px]">
                  <span className="font-bold whitespace-nowrap">ឈ្មោះសាលា ៖</span>
                  <input type="text" value={getField('s9_school')} onChange={(e) => setField('s9_school', e.target.value)} className="doc-input flex-1" />
                </div>
              </div>
            </div>

            {/* 2-Column Signature Section */}
            <div className="grid grid-cols-2 gap-10 mt-8 pt-2">
              <div className="text-center flex flex-col items-center justify-between min-h-[210px]">
                <div>
                  <div className="font-bold">បានពិនិត្យត្រឹមត្រូវ និងឯកភាព</div>
                  <div className="font-moul text-sm mt-1">នាយក/នាយិកា និងជា</div>
                  <div className="font-moul text-sm mt-0.5">ប្រធានក្រុមការងារបញ្ជីសារពើភណ្ឌទ្រព្យសម្បត្តិរដ្ឋ</div>
                </div>
                <StaffSignatureBlock
                  signerName={getField('s9_director_name')}
                  staffList={staffList}
                  stampUrl={stampUrl}
                />
                <div>
                  <input
                    type="text"
                    list="book-staff-datalist"
                    value={getField('s9_director_name')}
                    onChange={(e) => setField('s9_director_name', e.target.value)}
                    className="doc-input w-64 text-center font-bold"
                    placeholder="ឈ្មោះនាយក/នាយិកា"
                  />
                </div>
              </div>

              <div className="text-center">
                <div className="text-xs mb-1 flex justify-center items-baseline flex-wrap gap-1">
                  <span>ថ្ងៃ</span>
                  <input type="text" value={getField('s9_day')} onChange={(e) => setField('s9_day', e.target.value)} className="doc-input w-14 text-center" />
                  <span>ខែ</span>
                  <input type="text" value={getField('s9_month')} onChange={(e) => setField('s9_month', e.target.value)} className="doc-input w-16 text-center" />
                  <span>ឆ្នាំ</span>
                  <input type="text" value={getField('s9_kh_year')} onChange={(e) => setField('s9_kh_year', e.target.value)} className="doc-input w-20 text-center" />
                  <span>/</span>
                  <input type="text" value={getField('s9_date_slash')} onChange={(e) => setField('s9_date_slash', e.target.value)} className="doc-input w-28 text-center" placeholder="....../....../......" />
                </div>
                <div className="no-print max-w-sm mx-auto bg-slate-50 border border-slate-200 rounded-lg p-1.5 mb-2 text-left">
                  <KhmerDateInput
                    compact
                    showLunarAndSolarInputs={false}
                    dateValue={getField('s9_date_picker')}
                    lunarValue={getField('s9_lunar_full')}
                    solarValue={getField('s9_date_slash')}
                    placeShort={orgInfo.placeShort}
                    dateLabel="រើសថ្ងៃសូរិយគតិ"
                    onChange={({ date, solarDate }) => {
                      setField('s9_date_picker', date);
                      if (solarDate) setField('s9_date_slash', solarDate);
                    }}
                  />
                </div>
                <div className="font-moul text-sm mb-4">សមាជិកក្រុមការងារបញ្ជីសារពើភណ្ឌទ្រព្យសម្បត្តិរដ្ឋ</div>

                <div className="text-left space-y-3 pl-4 mt-4">
                  {(['s9_member1', 's9_member2', 's9_member3'] as const).map((mk, mIdx) => (
                    <div key={mk} className="space-y-0.5">
                      <div className="flex items-baseline gap-2">
                        <span className="font-bold">{toKhmerNum(mIdx + 1)}.</span>
                        <input
                          type="text"
                          list="book-staff-datalist"
                          value={getField(mk)}
                          onChange={(e) => setField(mk, e.target.value)}
                          className="doc-input flex-1"
                          placeholder="ឈ្មោះ និងហត្ថលេខា"
                        />
                      </div>
                      <StaffSignatureBlock
                        signerName={getField(mk)}
                        staffList={staffList}
                        compact
                        align="right"
                        hideFallbackSpace
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================== */}
        {/* SHEET 10: 10-ឧបសម្ព័ន្ធកើនឡើង ៥តារាង (A4 Landscape)                  */}
        {/* ===================================================================== */}
        <section
          data-sheet-id="10"
          data-orientation="landscape"
          className={`sheet-wrapper ${currentSheetId === 10 ? 'active' : ''}`}
        >
          <div className="space-y-6">
            {/* 10A: ដីកើនឡើង */}
            <div className={`paper paper-landscape ${incTab !== 'land' ? 'annex-sub-hidden' : ''}`}>
              <div className="text-center font-moul text-base mb-3 flex items-baseline justify-center gap-2">
                <span>តារាងឧបសម្ព័ន្ធដីកើនឡើង ក្នុងឆ្នាំ</span>
                <input type="text" value={getField('s10_year')} onChange={(e) => setField('s10_year', e.target.value)} className="doc-input font-moul text-center w-24" />
              </div>
              <div className="meta-grid text-xs mb-2">
                <table className="meta-table">
                  <tbody>
                    <tr><td className="meta-label">អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ</td><td className="px-2">៖</td><td>ក្រសួងអប់រំ យុវជន និងកីឡា</td></tr>
                    <tr><td className="meta-label">អង្គភាពប្រើប្រាស់</td><td className="px-2">៖</td><td>មន្ទីរអប់រំ យុវជន និងកីឡា <input type="text" value={getField('s10_province')} onChange={(e) => setField('s10_province', e.target.value)} className="doc-input w-48" /></td></tr>
                    <tr><td className="meta-label">ឈ្មោះសាលា</td><td className="px-2">៖</td><td><input type="text" value={getField('s10_school')} onChange={(e) => setField('s10_school', e.target.value)} className="doc-input w-72" /></td></tr>
                  </tbody>
                </table>
                <div className="font-bold flex items-baseline gap-1">
                  <span>សន្លឹកលេខ</span>
                  <input type="text" value={getField('s10_land_p1')} onChange={(e) => setField('s10_land_p1', e.target.value)} className="doc-input w-10 text-center" />
                  <span>/</span>
                  <input type="text" value={getField('s10_land_p2')} onChange={(e) => setField('s10_land_p2', e.target.value)} className="doc-input w-10 text-center" />
                </div>
              </div>
              <table className="official-table text-[11px]">
                <thead>
                  <tr><th colSpan={10}>ដី</th><th rowSpan={2} className="w-8 print-hide-col no-print">លុប</th></tr>
                  <tr>
                    <th className="w-9">ល.រ</th>
                    <th className="w-24">ការប្រើប្រាស់</th>
                    <th className="w-24">ថ្ងៃខែឆ្នាំប្រើប្រាស់</th>
                    <th className="w-20">ផ្ទៃក្រឡា (ម²)</th>
                    <th className="w-24">លេខសុរិយោដី</th>
                    <th className="w-28">តម្លៃសរុប (រៀល)</th>
                    <th className="w-16">ទំនេរ</th>
                    <th>ទីតាំង</th>
                    <th className="w-20">ចំនួនអគារ</th>
                    <th className="w-24">ផ្សេងៗ</th>
                  </tr>
                </thead>
                <tbody>
                  {getTableRows('s_inc_land').map((row, idx) => (
                    <tr key={idx}>
                      {(['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10'] as const).map((ck) => (
                        <td key={ck}><input type="text" className={`cell-input ${ck === 'c1' || ck === 'c3' || ck === 'c5' || ck === 'c7' ? 'text-center' : ck === 'c4' || ck === 'c6' || ck === 'c9' ? 'text-right' : ''}`} value={row[ck] || ''} onChange={(e) => updateTableCell('s_inc_land', idx, ck, e.target.value)} /></td>
                      ))}
                      <td className="text-center print-hide-col no-print"><button type="button" onClick={() => removeTableRow('s_inc_land', idx)} className="row-del-btn text-rose-600 font-bold px-1">✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {renderAnnexSigFooter('s10_land')}
            </div>

            {/* 10B: អគារកើនឡើង */}
            <div className={`paper paper-landscape ${incTab !== 'bldg' ? 'annex-sub-hidden' : ''}`}>
              <div className="text-center font-moul text-base mb-3 flex items-baseline justify-center gap-2">
                <span>តារាងឧបសម្ព័ន្ធអគារកើនឡើង ក្នុងឆ្នាំ</span>
                <input type="text" value={getField('s10_year')} onChange={(e) => setField('s10_year', e.target.value)} className="doc-input font-moul text-center w-24" />
              </div>
              <div className="meta-grid text-xs mb-2">
                <table className="meta-table">
                  <tbody>
                    <tr><td className="meta-label">អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ</td><td className="px-2">៖</td><td>ក្រសួងអប់រំ យុវជន និងកីឡា</td></tr>
                    <tr><td className="meta-label">អង្គភាពប្រើប្រាស់</td><td className="px-2">៖</td><td>មន្ទីរអប់រំ យុវជន និងកីឡា <input type="text" value={getField('s10_province')} onChange={(e) => setField('s10_province', e.target.value)} className="doc-input w-48" /></td></tr>
                    <tr><td className="meta-label">ឈ្មោះសាលា</td><td className="px-2">៖</td><td><input type="text" value={getField('s10_school')} onChange={(e) => setField('s10_school', e.target.value)} className="doc-input w-72" /></td></tr>
                  </tbody>
                </table>
                <div className="font-bold flex items-baseline gap-1">
                  <span>សន្លឹកលេខ</span>
                  <input type="text" value={getField('s10_bldg_p1')} onChange={(e) => setField('s10_bldg_p1', e.target.value)} className="doc-input w-10 text-center" />
                  <span>/</span>
                  <input type="text" value={getField('s10_bldg_p2')} onChange={(e) => setField('s10_bldg_p2', e.target.value)} className="doc-input w-10 text-center" />
                </div>
              </div>
              <table className="official-table text-[11px]">
                <thead>
                  <tr><th colSpan={10}>អគារ</th><th rowSpan={2} className="w-8 print-hide-col no-print">លុប</th></tr>
                  <tr>
                    <th className="w-9">ល.រ</th>
                    <th className="w-24">ការប្រើប្រាស់</th>
                    <th className="w-20">ប្រភេទសំណង់</th>
                    <th className="w-24">ថ្ងៃខែឆ្នាំប្រើប្រាស់</th>
                    <th className="w-20">ផ្ទៃក្រឡា (ម²)</th>
                    <th className="w-24">លេខសុរិយោដី</th>
                    <th className="w-28">តម្លៃសរុប (រៀល)</th>
                    <th className="w-16">ចំនួនជាន់</th>
                    <th>ទីតាំង</th>
                    <th className="w-24">ផ្សេងៗ</th>
                  </tr>
                </thead>
                <tbody>
                  {getTableRows('s_inc_bldg').map((row, idx) => (
                    <tr key={idx}>
                      {(['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10'] as const).map((ck) => (
                        <td key={ck}><input type="text" className={`cell-input ${ck === 'c1' || ck === 'c4' || ck === 'c6' ? 'text-center' : ck === 'c5' || ck === 'c7' || ck === 'c8' ? 'text-right' : ''}`} value={row[ck] || ''} onChange={(e) => updateTableCell('s_inc_bldg', idx, ck, e.target.value)} /></td>
                      ))}
                      <td className="text-center print-hide-col no-print"><button type="button" onClick={() => removeTableRow('s_inc_bldg', idx)} className="row-del-btn text-rose-600 font-bold px-1">✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {renderAnnexSigFooter('s10_bldg')}
            </div>

            {/* 10C: បរិក្ខារបច្ចេកទេសកើនឡើង */}
            <div className={`paper paper-landscape ${incTab !== 'tech' ? 'annex-sub-hidden' : ''}`}>
              <div className="text-center font-moul text-base mb-3 flex items-baseline justify-center gap-2">
                <span>តារាងឧបសម្ព័ន្ធកើនឡើង បរិក្ខារបច្ចេកទេស និងឧស្សាហកម្ម ក្នុងឆ្នាំ</span>
                <input type="text" value={getField('s10_year')} onChange={(e) => setField('s10_year', e.target.value)} className="doc-input font-moul text-center w-24" />
              </div>
              <div className="meta-grid text-xs mb-2">
                <table className="meta-table">
                  <tbody>
                    <tr><td className="meta-label">អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ</td><td className="px-2">៖</td><td>ក្រសួងអប់រំ យុវជន និងកីឡា</td></tr>
                    <tr><td className="meta-label">អង្គភាពប្រើប្រាស់</td><td className="px-2">៖</td><td>មន្ទីរអប់រំ យុវជន និងកីឡា <input type="text" value={getField('s10_province')} onChange={(e) => setField('s10_province', e.target.value)} className="doc-input w-48" /></td></tr>
                    <tr><td className="meta-label">ឈ្មោះសាលា</td><td className="px-2">៖</td><td><input type="text" value={getField('s10_school')} onChange={(e) => setField('s10_school', e.target.value)} className="doc-input w-72" /></td></tr>
                  </tbody>
                </table>
                <div className="font-bold flex items-baseline gap-1">
                  <span>សន្លឹកលេខ</span>
                  <input type="text" value={getField('s10_tech_p1')} onChange={(e) => setField('s10_tech_p1', e.target.value)} className="doc-input w-10 text-center" />
                  <span>/</span>
                  <input type="text" value={getField('s10_tech_p2')} onChange={(e) => setField('s10_tech_p2', e.target.value)} className="doc-input w-10 text-center" />
                </div>
              </div>
              <table className="official-table text-[11px]">
                <thead>
                  <tr>
                    <th rowSpan={2} className="w-9">ល.រ</th>
                    <th rowSpan={2}>បរិយាយ</th>
                    <th rowSpan={2} className="w-32">ឈ្មោះអ្នកផលិត</th>
                    <th rowSpan={2} className="w-24">ថ្ងៃខែឆ្នាំប្រើប្រាស់</th>
                    <th rowSpan={2} className="w-28">តម្លៃ (រៀល)</th>
                    <th rowSpan={2} className="w-20">ស្ថានភាព</th>
                    <th colSpan={3}>អាសយដ្ឋានប្រើប្រាស់</th>
                    <th rowSpan={2} className="w-8 print-hide-col no-print">លុប</th>
                  </tr>
                  <tr>
                    <th className="w-36">ទីតាំងស្ថិតនៅ</th>
                    <th className="w-20">លេខដី</th>
                    <th className="w-20">លេខអគារ</th>
                  </tr>
                </thead>
                <tbody>
                  {getTableRows('s_inc_tech').map((row, idx) => (
                    <tr key={idx}>
                      {(['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9'] as const).map((ck) => (
                        <td key={ck}><input type="text" className={`cell-input ${ck === 'c1' || ck === 'c4' || ck === 'c6' || ck === 'c8' || ck === 'c9' ? 'text-center' : ck === 'c5' ? 'text-right' : ''}`} value={row[ck] || ''} onChange={(e) => updateTableCell('s_inc_tech', idx, ck, e.target.value)} /></td>
                      ))}
                      <td className="text-center print-hide-col no-print"><button type="button" onClick={() => removeTableRow('s_inc_tech', idx)} className="row-del-btn text-rose-600 font-bold px-1">✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {renderAnnexSigFooter('s10_tech')}
            </div>

            {/* 10D: យានយន្តកើនឡើង */}
            <div className={`paper paper-landscape ${incTab !== 'veh' ? 'annex-sub-hidden' : ''}`}>
              <div className="text-center font-moul text-base mb-3 flex items-baseline justify-center gap-2">
                <span>តារាងឧបសម្ព័ន្ធកើនឡើង យានយន្ត និងគ្រឿងចក្រ ក្នុងឆ្នាំ</span>
                <input type="text" value={getField('s10_year')} onChange={(e) => setField('s10_year', e.target.value)} className="doc-input font-moul text-center w-24" />
              </div>
              <div className="meta-grid text-xs mb-2">
                <table className="meta-table">
                  <tbody>
                    <tr><td className="meta-label">អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ</td><td className="px-2">៖</td><td>ក្រសួងអប់រំ យុវជន និងកីឡា</td></tr>
                    <tr><td className="meta-label">អង្គភាពប្រើប្រាស់</td><td className="px-2">៖</td><td>មន្ទីរអប់រំ យុវជន និងកីឡា <input type="text" value={getField('s10_province')} onChange={(e) => setField('s10_province', e.target.value)} className="doc-input w-48" /></td></tr>
                    <tr><td className="meta-label">ឈ្មោះសាលា</td><td className="px-2">៖</td><td><input type="text" value={getField('s10_school')} onChange={(e) => setField('s10_school', e.target.value)} className="doc-input w-72" /></td></tr>
                  </tbody>
                </table>
                <div className="font-bold flex items-baseline gap-1">
                  <span>សន្លឹកលេខ</span>
                  <input type="text" value={getField('s10_veh_p1')} onChange={(e) => setField('s10_veh_p1', e.target.value)} className="doc-input w-10 text-center" />
                  <span>/</span>
                  <input type="text" value={getField('s10_veh_p2')} onChange={(e) => setField('s10_veh_p2', e.target.value)} className="doc-input w-10 text-center" />
                </div>
              </div>
              <table className="official-table text-[11px]">
                <thead>
                  <tr>
                    <th className="w-9">ល.រ</th>
                    <th className="w-20">តាមប្រភេទ</th>
                    <th className="w-28">បរិយាយ</th>
                    <th className="w-24">ថ្ងៃខែឆ្នាំប្រើប្រាស់</th>
                    <th className="w-44">អត្តសញ្ញាណកម្ម</th>
                    <th className="w-52">សញ្ញាជាចរិកលក្ខណៈ</th>
                    <th className="w-24">តម្លៃ (រៀល)</th>
                    <th className="w-20">ស្ថានភាព</th>
                    <th className="w-8 print-hide-col no-print">លុប</th>
                  </tr>
                </thead>
                <tbody>
                  {getTableRows('s_inc_veh').map((row, idx) => (
                    <tr key={idx} className="align-top">
                      <td className="align-middle"><input type="text" className="cell-input text-center" value={row.c1 || ''} onChange={(e) => updateTableCell('s_inc_veh', idx, 'c1', e.target.value)} /></td>
                      <td className="align-middle"><input type="text" className="cell-input text-center" value={row.c2 || ''} onChange={(e) => updateTableCell('s_inc_veh', idx, 'c2', e.target.value)} /></td>
                      <td className="align-middle"><textarea rows={3} className="cell-input" value={row.c3 || ''} onChange={(e) => updateTableCell('s_inc_veh', idx, 'c3', e.target.value)} /></td>
                      <td className="align-middle"><input type="text" className="cell-input text-center" value={row.c4 || ''} onChange={(e) => updateTableCell('s_inc_veh', idx, 'c4', e.target.value)} /></td>
                      <td style={{ padding: 0 }}>
                        <div className="divide-y divide-black">
                          <div className="px-1.5 py-1 flex items-center gap-1"><span className="whitespace-nowrap">.ឈ្មោះអ្នកផលិត៖</span><input type="text" className="cell-input" value={row.id_maker || ''} onChange={(e) => updateTableCell('s_inc_veh', idx, 'id_maker', e.target.value)} /></div>
                          <div className="px-1.5 py-1 flex items-center gap-1"><span className="whitespace-nowrap">.ឈ្មោះសម្គាល់៖</span><input type="text" className="cell-input" value={row.id_model || ''} onChange={(e) => updateTableCell('s_inc_veh', idx, 'id_model', e.target.value)} /></div>
                        </div>
                      </td>
                      <td style={{ padding: 0 }}>
                        <div className="divide-y divide-black">
                          <div className="px-1.5 py-0.5 flex items-center gap-1"><span className="whitespace-nowrap">.ថ្ងៃខែឆ្នាំធ្វើ៖</span><input type="text" className="cell-input" value={row.ch_year || ''} onChange={(e) => updateTableCell('s_inc_veh', idx, 'ch_year', e.target.value)} /></div>
                          <div className="px-1.5 py-0.5 flex items-center gap-1"><span className="whitespace-nowrap">.កម្លាំង(សេះ)៖</span><input type="text" className="cell-input" value={row.ch_hp || ''} onChange={(e) => updateTableCell('s_inc_veh', idx, 'ch_hp', e.target.value)} /></div>
                          <div className="px-1.5 py-0.5 flex items-center gap-1"><span className="whitespace-nowrap">.លេខតួ៖</span><input type="text" className="cell-input" value={row.ch_chassis || ''} onChange={(e) => updateTableCell('s_inc_veh', idx, 'ch_chassis', e.target.value)} /></div>
                          <div className="px-1.5 py-0.5 flex items-center gap-1"><span className="whitespace-nowrap">.លេខម៉ាស៊ីន៖</span><input type="text" className="cell-input" value={row.ch_engine || ''} onChange={(e) => updateTableCell('s_inc_veh', idx, 'ch_engine', e.target.value)} /></div>
                          <div className="px-1.5 py-0.5 flex items-center gap-1"><span className="whitespace-nowrap">.ផ្លាកលេខ៖</span><input type="text" className="cell-input" value={row.ch_plate || ''} onChange={(e) => updateTableCell('s_inc_veh', idx, 'ch_plate', e.target.value)} /></div>
                          <div className="px-1.5 py-0.5 flex items-center gap-1"><span className="whitespace-nowrap">.ផ្សេងៗ៖</span><input type="text" className="cell-input" value={row.ch_other || ''} onChange={(e) => updateTableCell('s_inc_veh', idx, 'ch_other', e.target.value)} /></div>
                        </div>
                      </td>
                      <td className="align-middle"><input type="text" className="cell-input text-right" value={row.c7 || ''} onChange={(e) => updateTableCell('s_inc_veh', idx, 'c7', e.target.value)} /></td>
                      <td className="align-middle"><input type="text" className="cell-input text-center" value={row.c8 || ''} onChange={(e) => updateTableCell('s_inc_veh', idx, 'c8', e.target.value)} /></td>
                      <td className="text-center align-middle print-hide-col no-print"><button type="button" onClick={() => removeTableRow('s_inc_veh', idx)} className="row-del-btn text-rose-600 font-bold px-1">✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {renderAnnexSigFooter('s10_veh')}
            </div>

            {/* 10E: សម្ភារៈនិងសង្ហារិមកើនឡើង */}
            <div className={`paper paper-landscape ${incTab !== 'furn' ? 'annex-sub-hidden' : ''}`}>
              <div className="text-center font-moul text-base mb-3 flex items-baseline justify-center gap-2">
                <span>តារាងឧបសម្ព័ន្ធកើនឡើង សម្ភារៈនិងសង្ហារិម ក្នុងឆ្នាំ</span>
                <input type="text" value={getField('s10_year')} onChange={(e) => setField('s10_year', e.target.value)} className="doc-input font-moul text-center w-24" />
              </div>
              <div className="meta-grid text-xs mb-2">
                <table className="meta-table">
                  <tbody>
                    <tr><td className="meta-label">អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ</td><td className="px-2">៖</td><td>ក្រសួងអប់រំ យុវជន និងកីឡា</td></tr>
                    <tr><td className="meta-label">អង្គភាពប្រើប្រាស់</td><td className="px-2">៖</td><td>មន្ទីរអប់រំ យុវជន និងកីឡា <input type="text" value={getField('s10_province')} onChange={(e) => setField('s10_province', e.target.value)} className="doc-input w-48" /></td></tr>
                    <tr><td className="meta-label">ឈ្មោះសាលា</td><td className="px-2">៖</td><td><input type="text" value={getField('s10_school')} onChange={(e) => setField('s10_school', e.target.value)} className="doc-input w-72" /></td></tr>
                  </tbody>
                </table>
                <div className="font-bold flex items-baseline gap-1">
                  <span>សន្លឹកលេខ</span>
                  <input type="text" value={getField('s10_furn_p1')} onChange={(e) => setField('s10_furn_p1', e.target.value)} className="doc-input w-10 text-center" />
                  <span>/</span>
                  <input type="text" value={getField('s10_furn_p2')} onChange={(e) => setField('s10_furn_p2', e.target.value)} className="doc-input w-10 text-center" />
                </div>
              </div>
              <table className="official-table text-[11px]">
                <thead>
                  <tr>
                    <th rowSpan={2} className="w-9">ល.រ</th>
                    <th rowSpan={2} className="w-20">តាមប្រភេទ</th>
                    <th rowSpan={2}>បរិយាយ</th>
                    <th rowSpan={2} className="w-24">ប្រើប្រាស់ពីថ្ងៃខែឆ្នាំ</th>
                    <th colSpan={3}>អត្តសញ្ញាណកម្ម</th>
                    <th rowSpan={2} className="w-16">បរិមាណ</th>
                    <th rowSpan={2} className="w-24">តម្លៃ (រៀល)</th>
                    <th rowSpan={2} className="w-20">ស្ថានភាព</th>
                    <th rowSpan={2} className="w-8 print-hide-col no-print">លុប</th>
                  </tr>
                  <tr>
                    <th className="w-24">ឈ្មោះអ្នកផលិត</th>
                    <th className="w-24">ឈ្មោះសំគាល់</th>
                    <th className="w-24">លេខតាមធុន</th>
                  </tr>
                </thead>
                <tbody>
                  {getTableRows('s_inc_furn').map((row, idx) => (
                    <tr key={idx}>
                      {(['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10'] as const).map((ck) => (
                        <td key={ck}><input type="text" className={`cell-input ${ck === 'c1' || ck === 'c2' || ck === 'c4' || ck === 'c7' || ck === 'c10' ? 'text-center' : ck === 'c8' || ck === 'c9' ? 'text-right' : ''}`} value={row[ck] || ''} onChange={(e) => updateTableCell('s_inc_furn', idx, ck, e.target.value)} /></td>
                      ))}
                      <td className="text-center print-hide-col no-print"><button type="button" onClick={() => removeTableRow('s_inc_furn', idx)} className="row-del-btn text-rose-600 font-bold px-1">✕</button></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 font-bold">
                    <td colSpan={7} className="text-right pr-3 py-1.5">សរុប</td>
                    <td className="text-right pr-1.5 tabular-nums">{getTableRows('s_inc_furn').reduce((s, r) => s + parseFlexibleNumber(r.c8), 0).toLocaleString('en-US')}</td>
                    <td className="text-right pr-1.5 tabular-nums">{getTableRows('s_inc_furn').reduce((s, r) => s + parseFlexibleNumber(r.c9), 0).toLocaleString('en-US')}</td>
                    <td />
                    <td className="print-hide-col no-print" />
                  </tr>
                </tfoot>
              </table>
              {renderAnnexSigFooter('s10_furn')}
            </div>
          </div>
        </section>

        {/* ===================================================================== */}
        {/* SHEET 11: 11-ប្រើប្រាស់រយៈពេលខ្លី <= ១ឆ្នាំ (A4 Portrait)               */}
        {/* ===================================================================== */}
        <section
          data-sheet-id="11"
          data-orientation="portrait"
          className={`sheet-wrapper ${currentSheetId === 11 ? 'active' : ''}`}
        >
          <div className="paper paper-portrait">
            <div className="motto mb-2">
              <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
              <div>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
              <div className="ornament">— ◈ —</div>
            </div>
            <div className="text-xs space-y-1 mb-3 font-bold">
              <div>គណៈកម្មការបញ្ជីសារពើភណ្ឌទ្រព្យសម្បត្តិរដ្ឋ</div>
              <div>អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ៖ ក្រសួងអប់រំ យុវជន និងកីឡា</div>
              <div>
                អង្គភាពប្រើប្រាស់ ៖ មន្ទីរអប់រំ យុវជន និងកីឡា{' '}
                <input type="text" value={getField('s11_province')} onChange={(e) => setField('s11_province', e.target.value)} className="doc-input font-normal w-48" />
              </div>
            </div>
            <div className="text-center font-moul text-xs leading-loose mb-4">
              <div>តារាងឧបសម្ព័ន្ធនៃទ្រព្យសម្បត្តិរដ្ឋផ្សេងៗ ប្រើប្រាស់រយៈពេលខ្លី (ស្មើមួយឆ្នាំឬតិចជាងមួយឆ្នាំ)</div>
              <div>
                របស់ <input type="text" value={getField('s11_school')} onChange={(e) => setField('s11_school', e.target.value)} className="doc-input font-body text-center w-64" /> សម្រាប់ឆ្នាំ{' '}
                <input type="text" value={getField('s11_year')} onChange={(e) => setField('s11_year', e.target.value)} className="doc-input font-body text-center w-20" />
              </div>
            </div>
            <table className="official-table text-[11px]">
              <thead>
                <tr>
                  <th className="w-9">ល.រ</th>
                  <th>បរិយាយ</th>
                  <th className="w-24">ថ្ងៃខែឆ្នាំប្រើប្រាស់</th>
                  <th className="w-40">អត្តសញ្ញាណកម្ម (ឈ្មោះអ្នកធ្វើ/លេខសម្គាល់)</th>
                  <th className="w-16">បរិមាណ</th>
                  <th className="w-24">តម្លៃ (ជាៈរៀល)</th>
                  <th className="w-20">ស្ថានភាព</th>
                  <th className="w-8 print-hide-col no-print">លុប</th>
                </tr>
              </thead>
              <tbody>
                {getTableRows('s_short').map((row, idx) => (
                  <tr key={idx}>
                    <td><input type="text" className="cell-input text-center" value={row.c1 || ''} onChange={(e) => updateTableCell('s_short', idx, 'c1', e.target.value)} /></td>
                    <td><input type="text" className="cell-input" value={row.c2 || ''} onChange={(e) => updateTableCell('s_short', idx, 'c2', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-center" value={row.c3 || ''} onChange={(e) => updateTableCell('s_short', idx, 'c3', e.target.value)} /></td>
                    <td><input type="text" className="cell-input" value={row.c4 || ''} onChange={(e) => updateTableCell('s_short', idx, 'c4', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-right" value={row.c5 || ''} onChange={(e) => updateTableCell('s_short', idx, 'c5', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-right" value={row.c6 || ''} onChange={(e) => updateTableCell('s_short', idx, 'c6', e.target.value)} /></td>
                    <td><input type="text" className="cell-input text-center" value={row.c7 || ''} onChange={(e) => updateTableCell('s_short', idx, 'c7', e.target.value)} /></td>
                    <td className="text-center print-hide-col no-print"><button type="button" onClick={() => removeTableRow('s_short', idx)} className="row-del-btn text-rose-600 font-bold px-1">✕</button></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-bold">
                  <td colSpan={4} className="text-center py-1.5">សរុប</td>
                  <td className="text-right pr-1.5 tabular-nums">{getTableRows('s_short').reduce((s, r) => s + parseFlexibleNumber(r.c5), 0).toLocaleString('en-US')}</td>
                  <td className="text-right pr-1.5 tabular-nums">{getTableRows('s_short').reduce((s, r) => s + parseFlexibleNumber(r.c6), 0).toLocaleString('en-US')}</td>
                  <td />
                  <td className="print-hide-col no-print" />
                </tr>
              </tfoot>
            </table>
            {renderAnnexSigFooter('s11')}
          </div>
        </section>

        {/* ===================================================================== */}
        {/* SHEET 12: 12-តារាងសង្ខេបតម្លៃ (I–IV) (A4 Landscape)                  */}
        {/* ===================================================================== */}
        <section
          data-sheet-id="12"
          data-orientation="landscape"
          className={`sheet-wrapper ${currentSheetId === 12 ? 'active' : ''}`}
        >
          <div className="paper paper-landscape">
            <div className="motto mb-2">
              <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
              <div>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
              <div className="ornament">— ◈ —</div>
            </div>
            <div className="flex items-end justify-between gap-4 mb-3">
              <div className="text-xs space-y-1 font-bold">
                <div>គណៈកម្មការបញ្ជីសារពើភណ្ឌទ្រព្យសម្បត្តិរដ្ឋ</div>
                <div>អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ៖ ក្រសួងអប់រំ យុវជន និងកីឡា</div>
                <div>
                  អង្គភាពប្រើប្រាស់ ៖ មន្ទីរអប់រំ យុវជន និងកីឡា{' '}
                  <input type="text" value={getField('s12_province')} onChange={(e) => setField('s12_province', e.target.value)} className="doc-input font-normal w-48" />
                </div>
              </div>
              <button
                type="button"
                onClick={handleAutoCalcSummaryValues}
                className="no-print px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold shadow-xs whitespace-nowrap"
              >
                គណនាតម្លៃស្វ័យប្រវត្តិពីតារាង ៤–៩
              </button>
            </div>
            <div className="text-center font-moul text-sm mb-4">
              តារាងសង្ខេបតម្លៃទ្រព្យសម្បត្តិរដ្ឋរបស់{' '}
              <input type="text" value={getField('s12_school')} onChange={(e) => setField('s12_school', e.target.value)} className="doc-input font-body text-center w-64" /> សម្រាប់ឆ្នាំ{' '}
              <input type="text" value={getField('s12_year')} onChange={(e) => setField('s12_year', e.target.value)} className="doc-input font-body text-center w-20" />
            </div>
            <table className="official-table text-xs">
              <thead>
                <tr>
                  <th className="w-16">ល.រ</th>
                  <th className="w-96">ប្រភេទទ្រព្យសម្បត្តិរដ្ឋ</th>
                  <th className="w-64">តម្លៃ (គិតជារៀល)</th>
                  <th>ផ្សេងៗ</th>
                </tr>
              </thead>
              <tbody>
                {getTableRows('s_val_summary').map((row, idx) => (
                  <tr key={idx} className={row.no === 'I' || row.no === 'II' || row.no === 'III' || row.no === 'IV' || row.no === 'សរុបរួម' ? 'font-bold bg-slate-50' : ''}>
                    <td className="text-center">{row.no}</td>
                    <td className="px-3">{row.label}</td>
                    <td><input type="text" className="cell-input text-right tabular-nums" value={row.val || ''} onChange={(e) => updateTableCell('s_val_summary', idx, 'val', e.target.value)} /></td>
                    <td><input type="text" className="cell-input" value={row.note || ''} onChange={(e) => updateTableCell('s_val_summary', idx, 'note', e.target.value)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {renderAnnexSigFooter('s12')}
          </div>
        </section>

        {/* ===================================================================== */}
        {/* SHEET 13: 13-ឧបសម្ព័ន្ធថយចុះ/ជម្រះ ៥តារាង (A4 Landscape)             */}
        {/* ===================================================================== */}
        <section
          data-sheet-id="13"
          data-orientation="landscape"
          className={`sheet-wrapper ${currentSheetId === 13 ? 'active' : ''}`}
        >
          <div className="space-y-6">
            {/* 13A: ដីថយចុះ */}
            <div className={`paper paper-landscape ${decTab !== 'land' ? 'annex-sub-hidden' : ''}`}>
              <div className="text-center font-moul text-base mb-3 flex items-baseline justify-center gap-2">
                <span>តារាងឧបសម្ព័ន្ធដីថយចុះ(ជម្រះ) ក្នុងឆ្នាំ</span>
                <input type="text" value={getField('s13_year')} onChange={(e) => setField('s13_year', e.target.value)} className="doc-input font-moul text-center w-24" />
              </div>
              <div className="meta-grid text-xs mb-2">
                <table className="meta-table">
                  <tbody>
                    <tr><td className="meta-label">អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ</td><td className="px-2">៖</td><td>ក្រសួងអប់រំ យុវជន និងកីឡា</td></tr>
                    <tr><td className="meta-label">អង្គភាពប្រើប្រាស់</td><td className="px-2">៖</td><td>មន្ទីរអប់រំ យុវជន និងកីឡា <input type="text" value={getField('s13_province')} onChange={(e) => setField('s13_province', e.target.value)} className="doc-input w-48" /></td></tr>
                    <tr><td className="meta-label">ឈ្មោះសាលា</td><td className="px-2">៖</td><td><input type="text" value={getField('s13_school')} onChange={(e) => setField('s13_school', e.target.value)} className="doc-input w-72" /></td></tr>
                  </tbody>
                </table>
                <div className="font-bold flex items-baseline gap-1">
                  <span>សន្លឹកលេខ</span>
                  <input type="text" value={getField('s13_land_p1')} onChange={(e) => setField('s13_land_p1', e.target.value)} className="doc-input w-10 text-center" />
                  <span>/</span>
                  <input type="text" value={getField('s13_land_p2')} onChange={(e) => setField('s13_land_p2', e.target.value)} className="doc-input w-10 text-center" />
                </div>
              </div>
              <table className="official-table text-[11px]">
                <thead>
                  <tr><th colSpan={10}>ដី</th><th rowSpan={2} className="w-8 print-hide-col no-print">លុប</th></tr>
                  <tr>
                    <th className="w-9">ល.រ</th>
                    <th className="w-24">ការប្រើប្រាស់</th>
                    <th className="w-24">ថ្ងៃខែឆ្នាំជម្រះ</th>
                    <th className="w-20">ផ្ទៃក្រឡា (ម²)</th>
                    <th className="w-20">លេខសុរិយោដី</th>
                    <th className="w-24">តម្លៃដើមសរុប (រៀល)</th>
                    <th className="w-24">តម្លៃទីផ្សារ (រៀល)</th>
                    <th className="w-24">ផ្ទៃក្រឡានៅសល់ (ម²)</th>
                    <th>ទីតាំង</th>
                    <th className="w-20">ផ្សេងៗ</th>
                  </tr>
                </thead>
                <tbody>
                  {getTableRows('s_dec_land').map((row, idx) => (
                    <tr key={idx}>
                      {(['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10'] as const).map((ck) => (
                        <td key={ck}><input type="text" className={`cell-input ${ck === 'c1' || ck === 'c3' || ck === 'c5' ? 'text-center' : ck === 'c4' || ck === 'c6' || ck === 'c7' || ck === 'c8' ? 'text-right' : ''}`} value={row[ck] || ''} onChange={(e) => updateTableCell('s_dec_land', idx, ck, e.target.value)} /></td>
                      ))}
                      <td className="text-center print-hide-col no-print"><button type="button" onClick={() => removeTableRow('s_dec_land', idx)} className="row-del-btn text-rose-600 font-bold px-1">✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {renderAnnexSigFooter('s13_land')}
            </div>

            {/* 13B: អគារថយចុះ */}
            <div className={`paper paper-landscape ${decTab !== 'bldg' ? 'annex-sub-hidden' : ''}`}>
              <div className="text-center font-moul text-base mb-3 flex items-baseline justify-center gap-2">
                <span>តារាងឧបសម្ព័ន្ធអគារថយចុះ(ជម្រះ) ក្នុងឆ្នាំ</span>
                <input type="text" value={getField('s13_year')} onChange={(e) => setField('s13_year', e.target.value)} className="doc-input font-moul text-center w-24" />
              </div>
              <div className="meta-grid text-xs mb-2">
                <table className="meta-table">
                  <tbody>
                    <tr><td className="meta-label">អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ</td><td className="px-2">៖</td><td>ក្រសួងអប់រំ យុវជន និងកីឡា</td></tr>
                    <tr><td className="meta-label">អង្គភាពប្រើប្រាស់</td><td className="px-2">៖</td><td>មន្ទីរអប់រំ យុវជន និងកីឡា <input type="text" value={getField('s13_province')} onChange={(e) => setField('s13_province', e.target.value)} className="doc-input w-48" /></td></tr>
                    <tr><td className="meta-label">ឈ្មោះសាលា</td><td className="px-2">៖</td><td><input type="text" value={getField('s13_school')} onChange={(e) => setField('s13_school', e.target.value)} className="doc-input w-72" /></td></tr>
                  </tbody>
                </table>
                <div className="font-bold flex items-baseline gap-1">
                  <span>សន្លឹកលេខ</span>
                  <input type="text" value={getField('s13_bldg_p1')} onChange={(e) => setField('s13_bldg_p1', e.target.value)} className="doc-input w-10 text-center" />
                  <span>/</span>
                  <input type="text" value={getField('s13_bldg_p2')} onChange={(e) => setField('s13_bldg_p2', e.target.value)} className="doc-input w-10 text-center" />
                </div>
              </div>
              <table className="official-table text-[11px]">
                <thead>
                  <tr><th colSpan={11}>អគារ</th><th rowSpan={2} className="w-8 print-hide-col no-print">លុប</th></tr>
                  <tr>
                    <th className="w-9">ល.រ</th>
                    <th className="w-20">ការប្រើប្រាស់</th>
                    <th className="w-20">ប្រភេទសំណង់</th>
                    <th className="w-20">ថ្ងៃខែឆ្នាំជម្រះ</th>
                    <th className="w-20">ផ្ទៃក្រឡាជម្រះ (ម²)</th>
                    <th className="w-20">លេខសុរិយោដី</th>
                    <th className="w-24">តម្លៃដើមសរុប (រៀល)</th>
                    <th className="w-24">តម្លៃទីផ្សារសរុប (រៀល)</th>
                    <th className="w-24">តម្លៃនៅសល់ (រៀល)</th>
                    <th className="w-20">ផ្សេងៗ</th>
                    <th>ទីតាំង</th>
                  </tr>
                </thead>
                <tbody>
                  {getTableRows('s_dec_bldg').map((row, idx) => (
                    <tr key={idx}>
                      {(['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10', 'c11'] as const).map((ck) => (
                        <td key={ck}><input type="text" className={`cell-input ${ck === 'c1' || ck === 'c4' || ck === 'c6' ? 'text-center' : ck === 'c5' || ck === 'c7' || ck === 'c8' || ck === 'c9' ? 'text-right' : ''}`} value={row[ck] || ''} onChange={(e) => updateTableCell('s_dec_bldg', idx, ck, e.target.value)} /></td>
                      ))}
                      <td className="text-center print-hide-col no-print"><button type="button" onClick={() => removeTableRow('s_dec_bldg', idx)} className="row-del-btn text-rose-600 font-bold px-1">✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {renderAnnexSigFooter('s13_bldg')}
            </div>

            {/* 13C: បរិក្ខារបច្ចេកទេសថយចុះ */}
            <div className={`paper paper-landscape ${decTab !== 'tech' ? 'annex-sub-hidden' : ''}`}>
              <div className="text-center font-moul text-base mb-3 flex items-baseline justify-center gap-2">
                <span>តារាងឧបសម្ព័ន្ធថយចុះបរិក្ខារបច្ចេកទេស និងឧស្សាហកម្ម(ជម្រះ) ក្នុងឆ្នាំ</span>
                <input type="text" value={getField('s13_year')} onChange={(e) => setField('s13_year', e.target.value)} className="doc-input font-moul text-center w-24" />
              </div>
              <div className="meta-grid text-xs mb-2">
                <table className="meta-table">
                  <tbody>
                    <tr><td className="meta-label">អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ</td><td className="px-2">៖</td><td>ក្រសួងអប់រំ យុវជន និងកីឡា</td></tr>
                    <tr><td className="meta-label">អង្គភាពប្រើប្រាស់</td><td className="px-2">៖</td><td>មន្ទីរអប់រំ យុវជន និងកីឡា <input type="text" value={getField('s13_province')} onChange={(e) => setField('s13_province', e.target.value)} className="doc-input w-48" /></td></tr>
                    <tr><td className="meta-label">ឈ្មោះសាលា</td><td className="px-2">៖</td><td><input type="text" value={getField('s13_school')} onChange={(e) => setField('s13_school', e.target.value)} className="doc-input w-72" /></td></tr>
                  </tbody>
                </table>
                <div className="font-bold flex items-baseline gap-1">
                  <span>សន្លឹកលេខ</span>
                  <input type="text" value={getField('s13_tech_p1')} onChange={(e) => setField('s13_tech_p1', e.target.value)} className="doc-input w-10 text-center" />
                  <span>/</span>
                  <input type="text" value={getField('s13_tech_p2')} onChange={(e) => setField('s13_tech_p2', e.target.value)} className="doc-input w-10 text-center" />
                </div>
              </div>
              <table className="official-table text-[11px]">
                <thead>
                  <tr>
                    <th rowSpan={2} className="w-9">ល.រ</th>
                    <th rowSpan={2}>បរិយាយ</th>
                    <th rowSpan={2} className="w-28">ឈ្មោះអ្នកផលិត</th>
                    <th rowSpan={2} className="w-24">ថ្ងៃខែឆ្នាំជម្រះ</th>
                    <th rowSpan={2} className="w-24">តម្លៃដើម (រៀល)</th>
                    <th rowSpan={2} className="w-24">តម្លៃទីផ្សារ (រៀល)</th>
                    <th colSpan={3}>អាសយដ្ឋានប្រើប្រាស់</th>
                    <th rowSpan={2} className="w-20">ផ្សេងៗ</th>
                    <th rowSpan={2} className="w-8 print-hide-col no-print">លុប</th>
                  </tr>
                  <tr>
                    <th className="w-32">ទីតាំងស្ថិតនៅ</th>
                    <th className="w-16">លេខដី</th>
                    <th className="w-16">លេខអគារ</th>
                  </tr>
                </thead>
                <tbody>
                  {getTableRows('s_dec_tech').map((row, idx) => (
                    <tr key={idx}>
                      {(['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10'] as const).map((ck) => (
                        <td key={ck}><input type="text" className={`cell-input ${ck === 'c1' || ck === 'c4' || ck === 'c8' || ck === 'c9' ? 'text-center' : ck === 'c5' || ck === 'c6' ? 'text-right' : ''}`} value={row[ck] || ''} onChange={(e) => updateTableCell('s_dec_tech', idx, ck, e.target.value)} /></td>
                      ))}
                      <td className="text-center print-hide-col no-print"><button type="button" onClick={() => removeTableRow('s_dec_tech', idx)} className="row-del-btn text-rose-600 font-bold px-1">✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {renderAnnexSigFooter('s13_tech')}
            </div>

            {/* 13D: យានយន្តថយចុះ */}
            <div className={`paper paper-landscape ${decTab !== 'veh' ? 'annex-sub-hidden' : ''}`}>
              <div className="text-center font-moul text-base mb-3 flex items-baseline justify-center gap-2">
                <span>តារាងឧបសម្ព័ន្ធថយចុះយានយន្ត និងគ្រឿងចក្រ (ជម្រះ) ក្នុងឆ្នាំ</span>
                <input type="text" value={getField('s13_year')} onChange={(e) => setField('s13_year', e.target.value)} className="doc-input font-moul text-center w-24" />
              </div>
              <div className="meta-grid text-xs mb-2">
                <table className="meta-table">
                  <tbody>
                    <tr><td className="meta-label">អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ</td><td className="px-2">៖</td><td>ក្រសួងអប់រំ យុវជន និងកីឡា</td></tr>
                    <tr><td className="meta-label">អង្គភាពប្រើប្រាស់</td><td className="px-2">៖</td><td>មន្ទីរអប់រំ យុវជន និងកីឡា <input type="text" value={getField('s13_province')} onChange={(e) => setField('s13_province', e.target.value)} className="doc-input w-48" /></td></tr>
                    <tr><td className="meta-label">ឈ្មោះសាលា</td><td className="px-2">៖</td><td><input type="text" value={getField('s13_school')} onChange={(e) => setField('s13_school', e.target.value)} className="doc-input w-72" /></td></tr>
                  </tbody>
                </table>
                <div className="font-bold flex items-baseline gap-1">
                  <span>សន្លឹកលេខ</span>
                  <input type="text" value={getField('s13_veh_p1')} onChange={(e) => setField('s13_veh_p1', e.target.value)} className="doc-input w-10 text-center" />
                  <span>/</span>
                  <input type="text" value={getField('s13_veh_p2')} onChange={(e) => setField('s13_veh_p2', e.target.value)} className="doc-input w-10 text-center" />
                </div>
              </div>
              <table className="official-table text-[11px]">
                <thead>
                  <tr>
                    <th className="w-9">ល.រ</th>
                    <th className="w-20">តាមប្រភេទ</th>
                    <th className="w-28">បរិយាយ</th>
                    <th className="w-24">ថ្ងៃខែឆ្នាំជម្រះ</th>
                    <th className="w-44">អត្តសញ្ញាណកម្ម</th>
                    <th className="w-52">សញ្ញាជាចរិកលក្ខណៈ</th>
                    <th className="w-24">តម្លៃទីផ្សារ (រៀល)</th>
                    <th className="w-24">តម្លៃដើម (រៀល)</th>
                    <th className="w-8 print-hide-col no-print">លុប</th>
                  </tr>
                </thead>
                <tbody>
                  {getTableRows('s_dec_veh').map((row, idx) => (
                    <tr key={idx} className="align-top">
                      <td className="align-middle"><input type="text" className="cell-input text-center" value={row.c1 || ''} onChange={(e) => updateTableCell('s_dec_veh', idx, 'c1', e.target.value)} /></td>
                      <td className="align-middle"><input type="text" className="cell-input text-center" value={row.c2 || ''} onChange={(e) => updateTableCell('s_dec_veh', idx, 'c2', e.target.value)} /></td>
                      <td className="align-middle"><textarea rows={3} className="cell-input" value={row.c3 || ''} onChange={(e) => updateTableCell('s_dec_veh', idx, 'c3', e.target.value)} /></td>
                      <td className="align-middle"><input type="text" className="cell-input text-center" value={row.c4 || ''} onChange={(e) => updateTableCell('s_dec_veh', idx, 'c4', e.target.value)} /></td>
                      <td style={{ padding: 0 }}>
                        <div className="divide-y divide-black">
                          <div className="px-1.5 py-1 flex items-center gap-1"><span className="whitespace-nowrap">.ឈ្មោះអ្នកផលិត៖</span><input type="text" className="cell-input" value={row.id_maker || ''} onChange={(e) => updateTableCell('s_dec_veh', idx, 'id_maker', e.target.value)} /></div>
                          <div className="px-1.5 py-1 flex items-center gap-1"><span className="whitespace-nowrap">.ឈ្មោះសម្គាល់៖</span><input type="text" className="cell-input" value={row.id_model || ''} onChange={(e) => updateTableCell('s_dec_veh', idx, 'id_model', e.target.value)} /></div>
                        </div>
                      </td>
                      <td style={{ padding: 0 }}>
                        <div className="divide-y divide-black">
                          <div className="px-1.5 py-0.5 flex items-center gap-1"><span className="whitespace-nowrap">.ថ្ងៃខែឆ្នាំធ្វើ៖</span><input type="text" className="cell-input" value={row.ch_year || ''} onChange={(e) => updateTableCell('s_dec_veh', idx, 'ch_year', e.target.value)} /></div>
                          <div className="px-1.5 py-0.5 flex items-center gap-1"><span className="whitespace-nowrap">.កម្លាំង(សេះ)៖</span><input type="text" className="cell-input" value={row.ch_hp || ''} onChange={(e) => updateTableCell('s_dec_veh', idx, 'ch_hp', e.target.value)} /></div>
                          <div className="px-1.5 py-0.5 flex items-center gap-1"><span className="whitespace-nowrap">.លេខតួ៖</span><input type="text" className="cell-input" value={row.ch_chassis || ''} onChange={(e) => updateTableCell('s_dec_veh', idx, 'ch_chassis', e.target.value)} /></div>
                          <div className="px-1.5 py-0.5 flex items-center gap-1"><span className="whitespace-nowrap">.លេខម៉ាស៊ីន៖</span><input type="text" className="cell-input" value={row.ch_engine || ''} onChange={(e) => updateTableCell('s_dec_veh', idx, 'ch_engine', e.target.value)} /></div>
                          <div className="px-1.5 py-0.5 flex items-center gap-1"><span className="whitespace-nowrap">.ផ្លាកលេខ៖</span><input type="text" className="cell-input" value={row.ch_plate || ''} onChange={(e) => updateTableCell('s_dec_veh', idx, 'ch_plate', e.target.value)} /></div>
                          <div className="px-1.5 py-0.5 flex items-center gap-1"><span className="whitespace-nowrap">.ផ្សេងៗ៖</span><input type="text" className="cell-input" value={row.ch_other || ''} onChange={(e) => updateTableCell('s_dec_veh', idx, 'ch_other', e.target.value)} /></div>
                        </div>
                      </td>
                      <td className="align-middle"><input type="text" className="cell-input text-right" value={row.c7 || ''} onChange={(e) => updateTableCell('s_dec_veh', idx, 'c7', e.target.value)} /></td>
                      <td className="align-middle"><input type="text" className="cell-input text-right" value={row.c8 || ''} onChange={(e) => updateTableCell('s_dec_veh', idx, 'c8', e.target.value)} /></td>
                      <td className="text-center align-middle print-hide-col no-print"><button type="button" onClick={() => removeTableRow('s_dec_veh', idx)} className="row-del-btn text-rose-600 font-bold px-1">✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {renderAnnexSigFooter('s13_veh')}
            </div>

            {/* 13E: សម្ភារៈ និងសង្ហារិមថយចុះ */}
            <div className={`paper paper-landscape ${decTab !== 'furn' ? 'annex-sub-hidden' : ''}`}>
              <div className="text-center font-moul text-base mb-3 flex items-baseline justify-center gap-2">
                <span>តារាងឧបសម្ព័ន្ធថយចុះសម្ភារៈ និងសង្ហារិម(ជម្រះ) ក្នុងឆ្នាំ</span>
                <input type="text" value={getField('s13_year')} onChange={(e) => setField('s13_year', e.target.value)} className="doc-input font-moul text-center w-24" />
              </div>
              <div className="meta-grid text-xs mb-2">
                <table className="meta-table">
                  <tbody>
                    <tr><td className="meta-label">អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ</td><td className="px-2">៖</td><td>ក្រសួងអប់រំ យុវជន និងកីឡា</td></tr>
                    <tr><td className="meta-label">អង្គភាពប្រើប្រាស់</td><td className="px-2">៖</td><td>មន្ទីរអប់រំ យុវជន និងកីឡា <input type="text" value={getField('s13_province')} onChange={(e) => setField('s13_province', e.target.value)} className="doc-input w-48" /></td></tr>
                    <tr><td className="meta-label">ឈ្មោះសាលា</td><td className="px-2">៖</td><td><input type="text" value={getField('s13_school')} onChange={(e) => setField('s13_school', e.target.value)} className="doc-input w-72" /></td></tr>
                  </tbody>
                </table>
                <div className="font-bold flex items-baseline gap-1">
                  <span>សន្លឹកលេខ</span>
                  <input type="text" value={getField('s13_furn_p1')} onChange={(e) => setField('s13_furn_p1', e.target.value)} className="doc-input w-10 text-center" />
                  <span>/</span>
                  <input type="text" value={getField('s13_furn_p2')} onChange={(e) => setField('s13_furn_p2', e.target.value)} className="doc-input w-10 text-center" />
                </div>
              </div>
              <table className="official-table text-[11px]">
                <thead>
                  <tr>
                    <th rowSpan={2} className="w-9">ល.រ</th>
                    <th rowSpan={2} className="w-20">តាមប្រភេទ</th>
                    <th rowSpan={2}>បរិយាយ</th>
                    <th rowSpan={2} className="w-20">ថ្ងៃខែឆ្នាំជម្រះ</th>
                    <th colSpan={3}>អត្តសញ្ញាណកម្ម</th>
                    <th rowSpan={2} className="w-16">បរិមាណជម្រះ</th>
                    <th rowSpan={2} className="w-16">បរិមាណនៅសល់</th>
                    <th rowSpan={2} className="w-20">តម្លៃដើមជម្រះ (រៀល)</th>
                    <th rowSpan={2} className="w-20">តម្លៃដើមសរុប (រៀល)</th>
                    <th rowSpan={2} className="w-20">តម្លៃទីផ្សារ (រៀល)</th>
                    <th rowSpan={2} className="w-20">តម្លៃដើមនៅសល់ (រៀល)</th>
                    <th rowSpan={2} className="w-8 print-hide-col no-print">លុប</th>
                  </tr>
                  <tr>
                    <th className="w-24">ឈ្មោះអ្នកផលិត</th>
                    <th className="w-20">ឈ្មោះសំគាល់</th>
                    <th className="w-20">លេខតាមធុន</th>
                  </tr>
                </thead>
                <tbody>
                  {getTableRows('s_dec_furn').map((row, idx) => (
                    <tr key={idx}>
                      {(['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10', 'c11', 'c12', 'c13'] as const).map((ck) => (
                        <td key={ck}><input type="text" className={`cell-input ${ck === 'c1' || ck === 'c2' || ck === 'c4' || ck === 'c7' ? 'text-center' : ck === 'c8' || ck === 'c9' || ck === 'c10' || ck === 'c11' || ck === 'c12' || ck === 'c13' ? 'text-right' : ''}`} value={row[ck] || ''} onChange={(e) => updateTableCell('s_dec_furn', idx, ck, e.target.value)} /></td>
                      ))}
                      <td className="text-center print-hide-col no-print"><button type="button" onClick={() => removeTableRow('s_dec_furn', idx)} className="row-del-btn text-rose-600 font-bold px-1">✕</button></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 font-bold">
                    <td colSpan={7} className="text-right pr-3 py-1.5">សរុប</td>
                    {(['c8', 'c9', 'c10', 'c11', 'c12', 'c13'] as const).map((ck) => (
                      <td key={ck} className="text-right pr-1 tabular-nums">{getTableRows('s_dec_furn').reduce((s, r) => s + parseFlexibleNumber(r[ck]), 0).toLocaleString('en-US')}</td>
                    ))}
                    <td className="print-hide-col no-print" />
                  </tr>
                </tfoot>
              </table>
              {renderAnnexSigFooter('s13_furn')}
            </div>
          </div>
        </section>

        {/* ===================================================================== */}
        {/* SHEET 14: 14-តារាងពិនិត្យតាមដាន DMSP1 & DMSP2 (A4 Portrait)          */}
        {/* ===================================================================== */}
        <section
          data-sheet-id="14"
          data-orientation="portrait"
          className={`sheet-wrapper ${currentSheetId === 14 ? 'active' : ''}`}
        >
          <div className="space-y-6">
            {/* DMSP1 */}
            <div className="paper paper-portrait text-[11px]">
              <div className="flex justify-between items-start mb-2">
                <div className="space-y-1 text-xs font-bold">
                  <div>មន្ទីរអប់រំ យុវជន និងកីឡា <input type="text" value={getField('dmsp_province')} onChange={(e) => setField('dmsp_province', e.target.value)} className="doc-input font-normal w-44" /></div>
                  <div>សាលា <input type="text" value={getField('dmsp_school')} onChange={(e) => setField('dmsp_school', e.target.value)} className="doc-input font-normal w-52" /></div>
                </div>
                <div className="motto text-xs">
                  <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
                  <div className="mt-0.5">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
                </div>
              </div>
              <div className="text-center my-2">
                <div className="font-moul text-sm">តារាងពិនិត្យតាមដានសម្ភារ និងទ្រព្យសម្បត្តិរដ្ឋ</div>
                <div className="text-xs font-bold mt-1 flex items-baseline justify-center gap-1">
                  <span>លើកទី</span><input type="text" value={getField('dmsp_round')} onChange={(e) => setField('dmsp_round', e.target.value)} className="doc-input w-12 text-center" />
                  <span>ខែ</span><input type="text" value={getField('dmsp_month')} onChange={(e) => setField('dmsp_month', e.target.value)} className="doc-input w-20 text-center" />
                  <span>ឆ្នាំ</span><input type="text" value={getField('dmsp_year')} onChange={(e) => setField('dmsp_year', e.target.value)} className="doc-input w-16 text-center" />
                </div>
              </div>

              <div className="section-bar">I- ដី និងអគារ</div>
              <table className="official-table text-[10px]">
                <thead>
                  <tr><th colSpan={13}>ព័ត៌មានអំពី « ដី »</th></tr>
                  <tr>
                    <th colSpan={4}>បរិយាយ</th>
                    <th colSpan={9}>ស្ថានភាព និងការគ្រប់គ្រង</th>
                  </tr>
                  <tr>
                    <th rowSpan={2} className="w-7">ល.រ</th>
                    <th rowSpan={2} className="w-32">ទីតាំង</th>
                    <th rowSpan={2} className="w-10">ចំនួន</th>
                    <th rowSpan={2} className="w-14">ទំហំ (ម²)</th>
                    <th colSpan={3}>ប័ណ្ណកម្មសិទ្ធិ</th>
                    <th colSpan={2}>អ្នកស្នាក់នៅ</th>
                    <th colSpan={2}>ករណីវិវាទ</th>
                    <th colSpan={2}>សម្បទានសេវាសាធារណៈ</th>
                  </tr>
                  <tr>
                    {['ធ្វើថ្មី', 'មិនទាន់ធ្វើ', 'ដាក់ពាក្យធ្វើ', 'មានកិច្ចសន្យា', 'មិនទាន់ធ្វើកិច្ចសន្យា', 'មិនទាន់ដោះស្រាយ', 'តុលាការ', 'មានកិច្ចសន្យា', 'គ្មានកិច្ចសន្យា'].map((lbl) => (
                      <th key={lbl} className="v-head"><span className="v-text">{lbl}</span></th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {getTableRows('dmsp_land').map((row, idx) => (
                    <tr key={idx}>
                      <td className="text-center font-bold">{row.c1}</td>
                      <td className="px-1">{row.c2}</td>
                      {(['c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10', 'c11', 'c12', 'c13'] as const).map((ck) => (
                        <td key={ck}><input type="text" className="cell-input text-center" value={row[ck] || ''} onChange={(e) => updateTableCell('dmsp_land', idx, ck, e.target.value)} /></td>
                      ))}
                    </tr>
                  ))}
                  <tr className="bg-slate-100 font-bold">
                    <td colSpan={2} className="text-center">សរុប</td>
                    {(['c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10', 'c11', 'c12', 'c13'] as const).map((ck) => (
                      <td key={ck} className="text-center tabular-nums">{getTableRows('dmsp_land').reduce((s, r) => s + parseFlexibleNumber(r[ck]), 0) || ''}</td>
                    ))}
                  </tr>
                </tbody>
              </table>

              <table className="official-table text-[10px] mt-1">
                <thead>
                  <tr><th colSpan={13}>ព័ត៌មានអំពី « អគារ »</th></tr>
                  <tr>
                    <th rowSpan={2} className="w-7">ល.រ</th>
                    <th rowSpan={2} className="w-32">ទីតាំង</th>
                    <th colSpan={4}>ប្រភេទអគារ</th>
                    <th colSpan={4}>ស្ថានភាព</th>
                    <th colSpan={2}>ការប្រើប្រាស់</th>
                    <th rowSpan={2} className="w-12">ផ្សេងៗ</th>
                  </tr>
                  <tr>
                    <th>ថ្ម</th><th>ឈើ</th><th>ចម្រុះ</th><th>សរុប</th>
                    <th>ល្អ</th><th>មធ្យម</th><th>អន់</th><th>ខូច</th>
                    <th>លើស</th><th>ខ្វះ</th>
                  </tr>
                </thead>
                <tbody>
                  {getTableRows('dmsp_bldg').map((row, idx) => (
                    <tr key={idx}>
                      <td className="text-center font-bold">{row.c1}</td>
                      <td className="px-1">{row.c2}</td>
                      {(['c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10', 'c11', 'c12', 'c13'] as const).map((ck) => (
                        <td key={ck}><input type="text" className="cell-input text-center" value={row[ck] || ''} onChange={(e) => updateTableCell('dmsp_bldg', idx, ck, e.target.value)} /></td>
                      ))}
                    </tr>
                  ))}
                  <tr className="bg-slate-100 font-bold">
                    <td colSpan={2} className="text-center">សរុប</td>
                    {(['c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10', 'c11', 'c12', 'c13'] as const).map((ck) => (
                      <td key={ck} className="text-center tabular-nums">{getTableRows('dmsp_bldg').reduce((s, r) => s + parseFlexibleNumber(r[ck]), 0) || ''}</td>
                    ))}
                  </tr>
                </tbody>
              </table>

              <div className="mt-2 space-y-1.5 text-[11px]">
                <div className="font-bold">* * បរិយាយករណីវិវាទ៖</div>
                <textarea rows={2} value={getField('dmsp_dispute_note')} onChange={(e) => setField('dmsp_dispute_note', e.target.value)} className="w-full border border-slate-400 p-1.5 text-xs outline-none bg-white" />
                <div className="font-bold">* * បរិយាយសម្បទានសេវាសាធារណៈ៖</div>
                <textarea rows={2} value={getField('dmsp_concession_note')} onChange={(e) => setField('dmsp_concession_note', e.target.value)} className="w-full border border-slate-400 p-1.5 text-xs outline-none bg-white" />
              </div>

              <div className="section-bar flex items-center justify-between">
                <span>II- បរិក្ខារបច្ចេកទេស និងឧស្សាហកម្ម</span>
                <button type="button" onClick={() => addRowToTable('dmsp_tech')} className="no-print text-[10px] font-body bg-slate-800 text-white px-2 py-0.5 rounded">+ ជួរ</button>
              </div>
              <table className="official-table text-[10px]">
                <thead>
                  <tr>
                    <th rowSpan={2} className="w-7">ល.រ</th>
                    <th rowSpan={2}>បរិយាយ</th>
                    <th colSpan={5}>ស្ថានភាព</th>
                    <th colSpan={2}>ការប្រើប្រាស់</th>
                    <th rowSpan={2} className="w-16">ផ្សេងៗ</th>
                  </tr>
                  <tr><th>សរុប</th><th>ល្អ</th><th>មធ្យម</th><th>អន់</th><th>ខូច</th><th>លើស</th><th>ខ្វះ</th></tr>
                </thead>
                <tbody>
                  {getTableRows('dmsp_tech').map((row, idx) => (
                    <tr key={idx}>
                      <td className="text-center">{row.c1}</td>
                      <td><input type="text" className="cell-input" value={row.c2 || ''} onChange={(e) => updateTableCell('dmsp_tech', idx, 'c2', e.target.value)} /></td>
                      {(['c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10'] as const).map((ck) => (
                        <td key={ck}><input type="text" className="cell-input text-center" value={row[ck] || ''} onChange={(e) => updateTableCell('dmsp_tech', idx, ck, e.target.value)} /></td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="section-bar">III- យានយន្ត និងគ្រឿងចក្រ</div>
              <table className="official-table text-[10px]">
                <thead>
                  <tr>
                    <th rowSpan={2} className="w-7">ល.រ</th>
                    <th rowSpan={2} className="w-40">បរិយាយ</th>
                    <th colSpan={5}>ស្ថានភាព</th>
                    <th colSpan={2}>ការប្រើប្រាស់</th>
                    <th rowSpan={2} className="w-16">ផ្សេងៗ</th>
                  </tr>
                  <tr><th>សរុប</th><th>ល្អ</th><th>មធ្យម</th><th>អន់</th><th>ខូច</th><th>លើស</th><th>ខ្វះ</th></tr>
                </thead>
                <tbody>
                  {getTableRows('dmsp_veh').map((row, idx) => (
                    <tr key={idx}>
                      <td className="text-center">{row.c1}</td>
                      <td className="px-1">{row.c2}</td>
                      {(['c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10'] as const).map((ck) => (
                        <td key={ck}><input type="text" className="cell-input text-center" value={row[ck] || ''} onChange={(e) => updateTableCell('dmsp_veh', idx, ck, e.target.value)} /></td>
                      ))}
                    </tr>
                  ))}
                  <tr className="bg-slate-100 font-bold">
                    <td colSpan={2} className="text-center">សរុប</td>
                    {(['c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10'] as const).map((ck) => (
                      <td key={ck} className="text-center tabular-nums">{getTableRows('dmsp_veh').reduce((s, r) => s + parseFlexibleNumber(r[ck]), 0) || ''}</td>
                    ))}
                  </tr>
                </tbody>
              </table>
              <div className="page-code">DMSP1</div>
            </div>

            {/* DMSP2 */}
            <div className="paper paper-portrait text-[11px]">
              <div className="section-bar flex items-center justify-between" style={{ marginTop: 0 }}>
                <span>IV- សម្ភារ និងសង្ហារិម</span>
                <button type="button" onClick={() => addRowToTable('dmsp_furn')} className="no-print text-[10px] font-body bg-slate-800 text-white px-2 py-0.5 rounded">+ ជួរ</button>
              </div>
              <table className="official-table text-[10px]">
                <thead>
                  <tr>
                    <th rowSpan={2} className="w-8">លរ</th>
                    <th rowSpan={2} className="w-40">ឈ្មោះសម្ភារបរិក្ខារ</th>
                    <th colSpan={5}>ស្ថានភាពសម្ភារៈ</th>
                    <th colSpan={2}>ការប្រើប្រាស់</th>
                    <th rowSpan={2} className="w-16">ចំនួនបុគ្គលិកសរុប</th>
                    <th rowSpan={2} className="w-16">ចំនួនសិស្សសរុប</th>
                  </tr>
                  <tr>
                    <th>ល្អ</th><th>មធ្យម</th><th>អន់</th><th>ខូច</th><th>សរុប</th><th>លើស</th><th>ខ្វះ</th>
                  </tr>
                </thead>
                <tbody>
                  {getTableRows('dmsp_furn').map((row, idx) => (
                    <tr key={idx}>
                      <td className="text-center">{row.c1}</td>
                      <td><input type="text" className="cell-input" value={row.c2 || ''} onChange={(e) => updateTableCell('dmsp_furn', idx, 'c2', e.target.value)} /></td>
                      {(['c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10', 'c11'] as const).map((ck) => (
                        <td key={ck}><input type="text" className="cell-input text-center" value={row[ck] || ''} onChange={(e) => updateTableCell('dmsp_furn', idx, ck, e.target.value)} /></td>
                      ))}
                    </tr>
                  ))}
                  <tr className="bg-slate-100 font-bold">
                    <td colSpan={2} className="text-center">សរុប</td>
                    {(['c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10', 'c11'] as const).map((ck) => (
                      <td key={ck} className="text-center tabular-nums">{getTableRows('dmsp_furn').reduce((s, r) => s + parseFlexibleNumber(r[ck]), 0) || ''}</td>
                    ))}
                  </tr>
                </tbody>
              </table>

              <div className="mt-3 text-xs">
                <div className="font-bold mb-1">* * យោបល់ក្រុមការងារបញ្ជីសារពើភណ្ឌ៖</div>
                <textarea rows={3} value={getField('dmsp_comment')} onChange={(e) => setField('dmsp_comment', e.target.value)} className="w-full border border-slate-400 p-2 text-xs outline-none bg-white" />
              </div>

              <div className="grid grid-cols-2 gap-6 mt-4 text-xs">
                <div className="text-center pt-6 font-bold flex flex-col items-center">
                  <div>បានឃើញ និងឯកភាព</div>
                  <div className="mt-1">នាយកសាលា</div>
                  <StaffSignatureBlock
                    signerName={getField('dmsp_director') || getField('s9_director_name')}
                    staffList={staffList}
                    stampUrl={stampUrl}
                    compact
                  />
                  <input
                    type="text"
                    list="book-staff-datalist"
                    value={getField('dmsp_director')}
                    onChange={(e) => setField('dmsp_director', e.target.value)}
                    className="doc-input w-48 text-center font-normal"
                    placeholder="ឈ្មោះនាយកសាលា"
                  />
                </div>
                <div className="space-y-1">
                  <div className="text-center">
                    <input
                      type="text"
                      value={getField('dmsp_lunar')}
                      onChange={(e) => setField('dmsp_lunar', e.target.value)}
                      className="doc-input w-full text-center text-[11px]"
                      placeholder="ថ្ងៃ............ ខែ.......... ឆ្នាំ......... ស័ក ព.ស ........"
                    />
                  </div>
                  <div className="text-center">
                    <input
                      type="text"
                      value={getField('dmsp_solar')}
                      onChange={(e) => setField('dmsp_solar', e.target.value)}
                      className="doc-input w-full text-center text-[11px]"
                      placeholder="............ថ្ងៃទី..........ខែ............ឆ្នាំ ២០២...."
                    />
                  </div>
                  <div className="no-print bg-slate-50 border border-slate-200 rounded-lg p-1.5 my-1">
                    <KhmerDateInput
                      compact
                      showLunarAndSolarInputs={false}
                      dateValue={getField('dmsp_date_picker')}
                      lunarValue={getField('dmsp_lunar')}
                      solarValue={getField('dmsp_solar')}
                      placeShort={orgInfo.placeShort}
                      dateLabel="រើសថ្ងៃសូរិយគតិ (DMSP)"
                      onChange={({ date, lunarDate, solarDate }) => {
                        setField('dmsp_date_picker', date);
                        if (lunarDate) setField('dmsp_lunar', lunarDate);
                        if (solarDate) setField('dmsp_solar', solarDate);
                      }}
                    />
                  </div>
                  <div className="text-center font-bold">បានពិនិត្យត្រឹមត្រូវក្រុមការងារបញ្ជីសារពើភណ្ឌ</div>
                  {(['dmsp_c1', 'dmsp_c2', 'dmsp_c3', 'dmsp_c4'] as const).map((k, i) => (
                    <div key={k} className="space-y-0.5">
                      <div className="flex items-baseline gap-2">
                        <span className="font-bold">{toKhmerNum(i + 1)}</span>
                        <input
                          type="text"
                          list="book-staff-datalist"
                          value={getField(k)}
                          onChange={(e) => setField(k, e.target.value)}
                          className="doc-input flex-1"
                          placeholder="ឈ្មោះ និងហត្ថលេខា"
                        />
                      </div>
                      <StaffSignatureBlock
                        signerName={getField(k)}
                        staffList={staffList}
                        compact
                        align="right"
                        hideFallbackSpace
                      />
                    </div>
                  ))}
                </div>
              </div>
              <div className="page-code">DMSP2</div>
            </div>
          </div>
        </section>

        {/* ===================================================================== */}
        {/* SHEET 15: 15-កិច្ចសន្យាស្នាក់នៅបណ្តោះអាសន្ន (A4 Portrait)             */}
        {/* ===================================================================== */}
        <section
          data-sheet-id="15"
          data-orientation="portrait"
          className={`sheet-wrapper ${currentSheetId === 15 ? 'active' : ''}`}
        >
          <div className="paper paper-portrait text-[13px] leading-loose" style={{ padding: '12mm 16mm' }}>
            <div className="motto mb-3">
              <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
              <div>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
              <div className="ornament">— ◈ —</div>
            </div>
            <h2 className="text-center font-moul text-base my-4">កិច្ចសន្យាសុំស្នាក់នៅបណ្តោះអាសន្ន</h2>

            <div className="space-y-3 text-justify">
              <div className="flex items-baseline gap-2 pl-8">
                <span className="font-bold whitespace-nowrap">លើដី</span>
                <input type="text" value={getField('contract_on_land')} onChange={(e) => setField('contract_on_land', e.target.value)} className="doc-input flex-1" />
              </div>

              <div className="leading-[2.1]">
                ខ្ញុំបាទ-នាងខ្ញុំឈ្មោះ{' '}
                <input type="text" list="book-staff-datalist" value={getField('contract_name')} onChange={(e) => setField('contract_name', e.target.value)} className="doc-input w-44" />{' '}
                សញ្ជាតិ <input type="text" value={getField('contract_nationality')} onChange={(e) => setField('contract_nationality', e.target.value)} className="doc-input w-24 text-center" />{' '}
                ថ្ងៃខែឆ្នាំកំណើត <input type="text" value={getField('contract_dob')} onChange={(e) => setField('contract_dob', e.target.value)} className="doc-input w-32 text-center" />{' '}
                មានមុខងារជា <input type="text" value={getField('contract_role')} onChange={(e) => setField('contract_role', e.target.value)} className="doc-input w-40" />{' '}
                បច្ចុប្បន្នកំពុងបម្រើការនៅ <input type="text" value={getField('contract_unit')} onChange={(e) => setField('contract_unit', e.target.value)} className="doc-input w-48" />{' '}
                និងសមាជិកគ្រួសារចំនួន <input type="text" value={getField('contract_family_count')} onChange={(e) => setField('contract_family_count', e.target.value)} className="doc-input w-14 text-center" /> នាក់{' '}
                សុំខ្ចីដី <input type="text" value={getField('contract_land_req')} onChange={(e) => setField('contract_land_req', e.target.value)} className="doc-input w-40" />{' '}
                ដែលមានទីតាំងស្ថិតនៅភូមិ <input type="text" value={getField('contract_village')} onChange={(e) => setField('contract_village', e.target.value)} className="doc-input w-28" />{' '}
                សង្កាត់/ឃុំ <input type="text" value={getField('contract_commune')} onChange={(e) => setField('contract_commune', e.target.value)} className="doc-input w-28" />{' '}
                ខណ្ឌ/ស្រុក <input type="text" value={getField('contract_district')} onChange={(e) => setField('contract_district', e.target.value)} className="doc-input w-28" />{' '}
                រាជធានី-ខេត្ត <input type="text" value={getField('contract_province')} onChange={(e) => setField('contract_province', e.target.value)} className="doc-input w-32" />{' '}
                ស្នាក់នៅបណ្តោះអាសន្ន ដោយសុខចិត្តធ្វើកិច្ចសន្យា គោរពនិងអនុវត្តតាមលក្ខខណ្ឌចំនួន ០៨ (ប្រាំបី) ចំណុច ជូនចំពោះថ្នាក់ដឹកនាំក្រសួងអប់រំ យុវជន និងកីឡា ដូចខាងក្រោមដោយគ្មានកែប្រែ ៖
              </div>

              <div className="pl-5 space-y-1 text-xs leading-relaxed">
                <div>១- គោរព និងអនុវត្តតាមបទបញ្ជាផ្ទៃក្នុងរបស់អង្គភាព ក្រសួង រាជរដ្ឋាភិបាល ។</div>
                <div>២- យល់ព្រមធ្វើកិច្ចសន្យាស្នាក់នៅមួយឆ្នាំម្តងៗជូនអង្គភាព ឬក្រសួង។</div>
                <div>៣- យល់ព្រមកែសម្រួលទំហំទីតាំងស្នាក់នៅរបស់ខ្លួន តាមការកំណត់របស់ប្រធានអង្គភាព។</div>
                <div>៤- មិនអនុញ្ញាតផ្ទេរ ឬជួលឱ្យសាច់ញាតិ និងអ្នកដទៃស្នាក់នៅឡើយ។</div>
                <div>៥- មិនបង្កបញ្ហាផ្សេងៗ មិននាំយកអាវុធជាតិផ្ទុះ គ្រឿងញៀន ឬសម្ភារៈដែលច្បាប់ និងអង្គភាពហាមឃាត់មករក្សាទុកក្នុង (បន្ទប់ ឬផ្ទះ) ស្នាក់នៅឡើយ។</div>
                <div>៦- មិនរំលោភបំពាន ឬពង្រីកទីតាំងឡើយ និងត្រូវស្នើសុំការអនុញ្ញាតពីក្រសួងអប់រំ យុវជន និងកីឡា តាមរយៈប្រធានអង្គភាព មុននឹងធ្វើការរុះរើ ជួសជុល ឬសាងសង់ផ្ទះបន្ថែម។</div>
                <div>៧- នៅពេលក្រសួង អង្គភាពតម្រូវឲ្យចាកចេញ ដើម្បីយកទីតាំងអភិវឌ្ឍ ខ្ញុំបាទ-នាងខ្ញុំស្ម័គ្រចិត្តរុះរើឥវ៉ាន់ ឬលំនៅដ្ឋានចាកចេញដោយគ្មានទាមទារសំណង ឬលក្ខខណ្ឌអ្វីទាំងអស់។</div>
                <div>៨- ធានាចេញថ្លៃទូទាត់ទឹក-អគ្គិសនីដោយខ្លួនឯង និងចូលរួមថែរក្សាបរិស្ថាន អនាម័យ សណ្តាប់ធ្នាប់បរិវេណកន្លែងស្នាក់នៅឱ្យបានល្អ។</div>
              </div>

              <p className="text-xs indent-8 pt-1">
                ខ្ញុំបាទ-នាងខ្ញុំ សូមសន្យាគោរពតាមលក្ខខណ្ឌទាំង ០៨ (ប្រាំបី) ចំណុចខាងលើឱ្យបានត្រឹមត្រូវ ក្រែងមិនប្រាកដ ខ្ញុំបាទ-នាងខ្ញុំសូមផ្តិតមេដៃស្តាំទុកជាភស្តុតាង។
              </p>

              <div className="grid grid-cols-2 gap-8 pt-6 text-center text-xs">
                <div className="space-y-1.5 flex flex-col items-center">
                  <div className="font-bold">បានឃើញ</div>
                  <div>
                    <input type="text" value={getField('contract_seen_date')} onChange={(e) => setField('contract_seen_date', e.target.value)} className="doc-input w-56 text-center" placeholder="..............ថ្ងៃទី...... ខែ...... ឆ្នាំ......" />
                  </div>
                  <div className="no-print w-56 text-left bg-slate-50 border border-slate-200 rounded-lg p-1.5">
                    <KhmerDateInput
                      compact
                      showLunarAndSolarInputs={false}
                      dateValue={getField('contract_seen_picker')}
                      solarValue={getField('contract_seen_date')}
                      placeShort={orgInfo.placeShort}
                      dateLabel="រើសកាលបរិច្ឆេទ"
                      onChange={({ date, solarDate }) => {
                        setField('contract_seen_picker', date);
                        if (solarDate) setField('contract_seen_date', solarDate);
                      }}
                    />
                  </div>
                  <div className="font-bold">ប្រធានអង្គភាព</div>
                  <StaffSignatureBlock
                    signerName={getField('contract_director_name') || getField('s9_director_name')}
                    staffList={staffList}
                    stampUrl={stampUrl}
                    compact
                  />
                  <input
                    type="text"
                    list="book-staff-datalist"
                    value={getField('contract_director_name')}
                    onChange={(e) => setField('contract_director_name', e.target.value)}
                    className="doc-input w-44 text-center font-bold"
                    placeholder="ឈ្មោះប្រធានអង្គភាព"
                  />
                </div>
                <div className="space-y-1.5 flex flex-col items-center">
                  <div>
                    <input type="text" value={getField('contract_sign_date')} onChange={(e) => setField('contract_sign_date', e.target.value)} className="doc-input w-56 text-center" placeholder="...............ថ្ងៃទី.... ខែ........ ឆ្នាំ......" />
                  </div>
                  <div className="no-print w-56 text-left bg-slate-50 border border-slate-200 rounded-lg p-1.5">
                    <KhmerDateInput
                      compact
                      showLunarAndSolarInputs={false}
                      dateValue={getField('contract_sign_picker')}
                      solarValue={getField('contract_sign_date')}
                      placeShort={orgInfo.placeShort}
                      dateLabel="រើសកាលបរិច្ឆេទ"
                      onChange={({ date, solarDate }) => {
                        setField('contract_sign_picker', date);
                        if (solarDate) setField('contract_sign_date', solarDate);
                      }}
                    />
                  </div>
                  <div className="font-bold">ស្នាមមេដៃស្តាំអ្នកស្នាក់នៅ</div>
                  <StaffSignatureBlock
                    signerName={getField('contract_name')}
                    staffList={staffList}
                    compact
                    hideFallbackSpace
                  />
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* QR Code Generator Modal for MoEYS Forms 5, 6, 7, 8, 9 */}
      {qrFormsModalOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-5">
          <div className="bg-white rounded-2xl shadow-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-slate-200 text-slate-900">
            <div className="bg-slate-900 text-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div>
                <h3 className="font-extrabold text-sm sm:text-base">
                  📱 QR Code សម្រាប់បំពេញទិន្នន័យទ្រព្យសម្បត្តិរដ្ឋ (តារាងទី ៥ – ៩)
                </h3>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  ក្រុមការងារសារពើភណ្ឌអាចស្កែន QR តាមទូរស័ព្ទដើម្បីបញ្ចូលទិន្នន័យចូលតារាងទី ៥, ៦ (បន្ថែមអគារ), ៧, ៨ និង ៩ ដោយផ្ទាល់!
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handlePrintQrFormsPosterA4()}
                  className="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold"
                >
                  🖨️ បោះពុម្ពផ្ទាំង QR ទាំង ៥ តារាង (A4)
                </button>
                {canEdit && (
                  <button
                    type="button"
                    disabled={rotatingToken}
                    onClick={() => void handleRotateQrToken()}
                    className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold disabled:opacity-60"
                  >
                    🔄 {rotatingToken ? 'កំពុងប្តូរ...' : 'ប្តូរកូដ QR ថ្មី'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setQrFormsModalOpen(false)}
                  className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold"
                >
                  ✕ បិទ
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 bg-slate-50">
              {QR_FORM_CARDS.map((card) => {
                const url = buildFormQrUrl(card.id);
                const imgSrc = qrImages[card.id] || '';
                const previewId: PropQrFormId = card.id === 'all' ? '5' : card.id;
                return (
                  <div
                    key={card.id}
                    className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col items-center text-center shadow-xs"
                  >
                    <span
                      className="inline-block text-white text-[11px] font-extrabold px-3 py-0.5 rounded-full mb-1.5"
                      style={{ backgroundColor: card.color }}
                    >
                      {card.badge}
                    </span>
                    <div className="font-extrabold text-xs text-slate-900 min-h-[32px] flex items-center">
                      {card.title}
                    </div>
                    <div className="my-2.5 p-2 rounded-xl border border-slate-200 bg-white">
                      {imgSrc ? (
                        <img src={imgSrc} alt={card.title} className="w-40 h-40 object-contain" />
                      ) : (
                        <div className="w-40 h-40 flex items-center justify-center text-xs text-slate-400">
                          កំពុងបង្កើត QR...
                        </div>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed mb-3 flex-1">{card.desc}</p>
                    <div className="w-full flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(url);
                            notify(`បានចម្លងតំណ ${card.badge} រួចរាល់!`, 'success');
                          } catch {
                            notify('មិនអាចចម្លងតំណបានទេ!', 'error');
                          }
                        }}
                        className="flex-1 px-2.5 py-1.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-[11px] font-bold"
                      >
                        📋 ចម្លងតំណ
                      </button>
                      {onPreviewQrForm && (
                        <button
                          type="button"
                          onClick={() => {
                            setQrFormsModalOpen(false);
                            onPreviewQrForm(previewId, book.formQrToken || '');
                          }}
                          className="flex-1 px-2.5 py-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-bold"
                        >
                          📱 បើកទម្រង់ផ្ទាល់
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Custom Reset Confirmation Modal */}
      {resetModalOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full p-6 border border-slate-200 text-slate-900">
            <h3 className="text-lg font-bold text-slate-900 mb-2">បញ្ជាក់ការលុបទិន្នន័យ</h3>
            <p className="text-sm text-slate-600 mb-6">
              តើអ្នកពិតជាចង់លុបទិន្នន័យទាំងអស់ដែលបានបំពេញ និងត្រឡប់ទៅទម្រង់ដើមវិញមែនទេ? សកម្មភាពនេះមិនអាចត្រឡប់ក្រោយបានទេ។
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetModalOpen(false)}
                className="px-4 py-2 rounded-lg text-sm font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 transition"
              >
                បោះបង់
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmResetAll()}
                className="px-4 py-2 rounded-lg text-sm font-medium bg-rose-600 hover:bg-rose-700 text-white transition"
              >
                លុបទិន្នន័យទាំងអស់
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
