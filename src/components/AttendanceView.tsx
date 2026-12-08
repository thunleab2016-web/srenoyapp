import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  LogIn,
  LogOut,
  MapPin,
  Calendar,
  Search,
  ChevronDown,
  ChevronUp,
  Map as MapIcon,
  Clock,
  AlertCircle,
  QrCode,
  ShieldCheck,
  XCircle,
  History,
} from 'lucide-react';
import type {
  AppSettings,
  AttendanceRecord,
  Employee,
  MasterImportRowInput,
  MeetingRecord,
  UserSession,
} from '../types';
import { apiPost } from '../utils/api';
import { confirmReplaceOnImport } from '../utils/exportClear';
import {
  exportElementAsJpg,
  exportElementToPdf,
  exportObjectsToExcel,
  readExcelFileToObjects,
} from '../utils/export';
import { getCambodiaNowParts, getKhmerFormattedDates, getTodayYMDLocal, haversineMeters, toKhmerNum } from '../utils/khmer';
import { useUi } from './UiFeedback';
import { SchoolLocationMap } from './SchoolLocationMap';
import { ExportActionBar } from './ExportActionBar';

interface AttendanceViewProps {
  user: UserSession;
  settings: AppSettings;
  staffList: Array<Employee & { onLeaveToday?: any; onMissionToday?: any }>;
  todayMeetings: MeetingRecord[];
  todayHoliday?: string;
  attendance: AttendanceRecord[];
  gps: { lat: number | null; lon: number | null; distIn: number | null };
  onRefreshGps: () => void;
  onOpenQrScan: (preset?: { session?: string; type?: 'ចូល' | 'ចេញ'; empName?: string }) => void;
  onDataChanged: () => void;
}

export function AttendanceView({
  user,
  settings,
  staffList,
  todayMeetings,
  todayHoliday = '',
  attendance,
  gps,
  onRefreshGps,
  onOpenQrScan,
  onDataChanged,
}: AttendanceViewProps) {
  const { notify, confirmAction } = useUi();
  const [selectedEmp, setSelectedEmp] = useState(
    user.nameKh === 'Admin' && staffList[0] ? staffList[0].nameKh : user.nameKh
  );
  const [mode, setMode] = useState<'normal' | 'event'>('normal');
  const [eventShift, setEventShift] = useState<'morning' | 'afternoon'>(() =>
    getCambodiaNowParts().hour < 12 ? 'morning' : 'afternoon'
  );
  const [eventAction, setEventAction] = useState<'ចូល' | 'ចេញ'>('ចូល');
  const [selectedMeetingId, setSelectedMeetingId] = useState<string>('__CUSTOM__');
  const [customActivity, setCustomActivity] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // History filters, Map, Recent History & Policy rules collapsed by default
  const [searchQ, setSearchQ] = useState('');
  const [filterDate, setFilterDate] = useState('');
  const [showMap, setShowMap] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showRecentHistory, setShowRecentHistory] = useState(false);
  const [mobileTableMode, setMobileTableMode] = useState(false);
  const [nowTick, setNowTick] = useState(0);
  const historyPrintRef = useRef<HTMLDivElement>(null);
  const historySectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const id = setInterval(() => setNowTick((n) => n + 1), 15000);
    return () => clearInterval(id);
  }, []);

  // Ensure Admin always selects a valid staff member once staffList finishes loading
  useEffect(() => {
    if (user.isAdmin && staffList.length > 0) {
      const exists = staffList.some((s) => s.nameKh === selectedEmp);
      if (!exists) {
        setSelectedEmp(staffList[0].nameKh);
      }
    }
  }, [user.isAdmin, staffList, selectedEmp]);

  const khNow = getCambodiaNowParts();
  const today = khNow.ymd;
  const activeEmpName = user.isAdmin ? selectedEmp : user.nameKh;
  const activeEmpObj = useMemo(
    () => staffList.find((e) => e.nameKh === activeEmpName) || null,
    [staffList, activeEmpName]
  );

  const distOut = useMemo(() => {
    if (gps.lat === null || gps.lon === null) return null;
    return Math.round(haversineMeters(gps.lat, gps.lon, settings.latOut, settings.lonOut));
  }, [gps.lat, gps.lon, settings.latOut, settings.lonOut]);

  const hasSeparateOutPoint =
    Math.abs(Number(settings.latOut) - Number(settings.latIn)) > 0.00001 ||
    Math.abs(Number(settings.lonOut) - Number(settings.lonIn)) > 0.00001 ||
    Number(settings.maxDistOut) !== Number(settings.maxDistIn);

  const toMins = (hhmm: string) => {
    const [h, m] = (hhmm || '').split(':').map((n) => parseInt(n, 10));
    if (Number.isNaN(h) || Number.isNaN(m)) return 0;
    return h * 60 + m;
  };

  const minsToHHMM = (mins: number) => {
    const m = Math.max(0, mins);
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  };

  const norm = (s: string) => s.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim();

  // Compute strict shift & policy state for today (aligned with Asia/Phnom_Penh server clock)
  const shiftPolicy = useMemo(() => {
    void nowTick;
    const nowParts = getCambodiaNowParts();
    const nowMins = nowParts.mins;
    const dowKey = String(nowParts.weekday);
    const globalDayRule = settings.globalDailySchedules?.[dowKey];
    const dayRule = activeEmpObj?.dailySchedules?.[dowKey] || globalDayRule;

    const ruleMIn = dayRule?.morningIn || activeEmpObj?.morningIn || '07:00';
    const ruleMOut = dayRule?.morningOut || activeEmpObj?.morningOut || '11:30';
    const ruleAIn = dayRule?.afternoonIn || activeEmpObj?.afternoonIn || '13:30';
    const ruleAOut = dayRule?.afternoonOut || activeEmpObj?.afternoonOut || '17:00';

    const target = norm(activeEmpName || '');
    const todayRecs = attendance.filter(
      (r) =>
        r.date === today &&
        norm(r.employee) === target &&
        r.status !== 'សុំច្បាប់' &&
        r.status !== 'បេសកកម្ម'
    );

    const isEventRec = (r: AttendanceRecord) =>
      r.session.includes('កម្មវិធី') || r.session.includes('ប្រជុំ');
    const isAfternoonRec = (r: AttendanceRecord) =>
      r.session.includes('រសៀល') || r.session.includes('ល្ងាច');

    const morningInRec =
      todayRecs.find((r) => !isEventRec(r) && !isAfternoonRec(r) && r.type === 'ចូល') || null;
    const morningOutRec =
      todayRecs.find((r) => !isEventRec(r) && !isAfternoonRec(r) && r.type === 'ចេញ') || null;
    const afternoonInRec =
      todayRecs.find((r) => !isEventRec(r) && isAfternoonRec(r) && r.type === 'ចូល') || null;
    const afternoonOutRec =
      todayRecs.find((r) => !isEventRec(r) && isAfternoonRec(r) && r.type === 'ចេញ') || null;

    const matchedMtg = todayMeetings.find((m) => m.meetingId === selectedMeetingId);
    const trimmedCustom = customActivity.trim();
    const matchesEvt = (r: AttendanceRecord) => {
      if (!isEventRec(r)) return false;
      if (matchedMtg?.title) {
        return r.session.includes(matchedMtg.title) || norm(r.reason || '') === norm(matchedMtg.title);
      }
      if (trimmedCustom) {
        return norm(r.reason || '') === norm(trimmedCustom);
      }
      return false;
    };
    const hasEventIn = todayRecs.some((r) => matchesEvt(r) && r.type === 'ចូល');
    const hasEventOut = todayRecs.some((r) => matchesEvt(r) && r.type === 'ចេញ');

    const meetingNotInvited = Boolean(
      matchedMtg &&
        matchedMtg.participantsMode === 'CUSTOM' &&
        Array.isArray(matchedMtg.participants) &&
        matchedMtg.participants.length > 0 &&
        !matchedMtg.participants.some((p) => norm(p) === target)
    );

    const isEmpOffToday = Boolean(
      dayRule?.isOff ||
        (activeEmpObj?.offDates || '')
          .split(',')
          .map((s) => s.trim())
          .includes(today)
    );
    const morningOff = Boolean(dayRule?.morningOff);
    const afternoonOff = Boolean(dayRule?.afternoonOff);

    const blockLeaveMission = settings.blockOnLeaveOrMission !== false;
    const getLeaveBlock = (isAfternoon: boolean): string => {
      if (!blockLeaveMission || !activeEmpObj?.onLeaveToday) return '';
      const lv = activeEmpObj.onLeaveToday;
      const p = lv.sessionPeriod || 'ពេញមួយថ្ងៃ';
      const multiDay = lv.returnDate && lv.returnDate > lv.startDate;
      if (multiDay || !p || p === 'ពេញមួយថ្ងៃ' || (!isAfternoon && p === 'ពេលព្រឹក') || (isAfternoon && p === 'ពេលរសៀល')) {
        return `ជាប់ច្បាប់ (${p})`;
      }
      return '';
    };

    const getMissionBlock = (isAfternoon: boolean): string => {
      if (!blockLeaveMission || !activeEmpObj?.onMissionToday) return '';
      const ms = activeEmpObj.onMissionToday;
      const p = ms.sessionPeriod || 'ពេញមួយថ្ងៃ';
      const multiDay = ms.fromDate !== ms.toDate;
      if (multiDay || !p || p === 'ពេញមួយថ្ងៃ' || (!isAfternoon && p === 'ពេលព្រឹក') || (isAfternoon && p === 'ពេលរសៀល')) {
        return `ជាប់បេសកកម្ម (${p})`;
      }
      return '';
    };

    const holidayBlock = todayHoliday ? `ថ្ងៃបុណ្យជាតិ` : '';
    const empDeniedBlock = activeEmpObj?.isDenied ? 'គណនីត្រូវបានបិទ' : '';
    const morningBlock =
      empDeniedBlock ||
      holidayBlock ||
      (isEmpOffToday ? 'ថ្ងៃឈប់សម្រាក' : '') ||
      (morningOff ? 'ឈប់វេនព្រឹក' : '') ||
      getLeaveBlock(false) ||
      getMissionBlock(false);
    const afternoonBlock =
      empDeniedBlock ||
      holidayBlock ||
      (isEmpOffToday ? 'ថ្ងៃឈប់សម្រាក' : '') ||
      (afternoonOff ? 'ឈប់វេនរសៀល' : '') ||
      getLeaveBlock(true) ||
      getMissionBlock(true);

    const enforceWin = settings.enforceTimeWindow !== false;
    const openStartMins = toMins(settings.allowedStart || '06:30');
    const morningInEndMins = toMins(settings.morningInEnd || '11:30');
    const aStartMins = toMins(settings.afternoonAllowedStart || '12:30');
    const afternoonInEndMins = toMins(settings.afternoonInEnd || '17:00');
    const openEndMins = toMins(settings.allowedEnd || '17:30');

    let morningInWindowNote = '';
    let afternoonInWindowNote = '';
    if (enforceWin) {
      if (nowMins < openStartMins) {
        morningInWindowNote = `បើកពី ${settings.allowedStart || '06:30'}`;
      } else if (nowMins > morningInEndMins) {
        morningInWindowNote = `បិទចូលព្រឹក (${settings.morningInEnd || '11:30'})`;
      }
      if (nowMins < aStartMins) {
        afternoonInWindowNote = `បើកពី ${settings.afternoonAllowedStart || '12:30'}`;
      } else if (nowMins > afternoonInEndMins || nowMins > openEndMins) {
        afternoonInWindowNote = `បិទចូលរសៀល (${settings.afternoonInEnd || '17:00'})`;
      }
    }

    const minDur = Number(settings.minShiftDurationMinutes ?? 30);
    const maxLate = Number(settings.maxLateCheckInMinutes ?? 120);
    const maxEarly = Number(settings.maxEarlyCheckOutMinutes ?? 15);

    const mWaitMins =
      morningInRec && minDur > 0 ? Math.max(0, minDur - (nowMins - toMins(morningInRec.time.slice(0, 5)))) : 0;
    const aWaitMins =
      afternoonInRec && minDur > 0 ? Math.max(0, minDur - (nowMins - toMins(afternoonInRec.time.slice(0, 5)))) : 0;

    const mOutOpenMins = Math.max(0, toMins(ruleMOut) - maxEarly);
    const aOutOpenMins = Math.max(0, toMins(ruleAOut) - maxEarly);

    // Only list events checked in today that have NOT yet been checked out
    const checkedOutEventKeys = new Set(
      todayRecs
        .filter((r) => isEventRec(r) && r.type === 'ចេញ')
        .map((r) => norm(r.reason || r.session))
    );
    const todayCheckedInEvents = todayRecs
      .filter((r) => isEventRec(r) && r.type === 'ចូល')
      .map((r) => ({
        title: (r.reason || r.session).trim(),
        time: r.time.slice(0, 5),
        session: r.session,
        checkedOut: checkedOutEventKeys.has(norm(r.reason || r.session)),
      }))
      .filter((ev) => !ev.checkedOut);

    return {
      nowMins,
      nowHHMM: nowParts.hhmm,
      ruleMIn,
      ruleMOut,
      ruleAIn,
      ruleAOut,
      morningOff,
      afternoonOff,
      morningInRec,
      morningOutRec,
      afternoonInRec,
      afternoonOutRec,
      hasMorningIn: Boolean(morningInRec),
      hasAfternoonIn: Boolean(afternoonInRec),
      hasEventIn,
      hasEventOut,
      meetingNotInvited,
      todayCheckedInEvents,
      morningBlock,
      afternoonBlock,
      morningInWindowNote,
      afternoonInWindowNote,
      minDur,
      maxLate,
      maxEarly,
      mWaitMins,
      aWaitMins,
      mOutEarlyWait: maxEarly >= 0 && nowMins < mOutOpenMins ? minsToHHMM(mOutOpenMins) : '',
      aOutEarlyWait: maxEarly >= 0 && nowMins < aOutOpenMins ? minsToHHMM(aOutOpenMins) : '',
      mTooLate: maxLate > 0 && nowMins - toMins(ruleMIn) > maxLate,
      aTooLate: maxLate > 0 && nowMins - toMins(ruleAIn) > maxLate,
      isEmpOffToday,
    };
  }, [
    attendance,
    activeEmpName,
    activeEmpObj,
    today,
    todayHoliday,
    todayMeetings,
    selectedMeetingId,
    customActivity,
    settings,
    nowTick,
  ]);

  useEffect(() => {
    if (!shiftPolicy.hasEventIn && eventAction === 'ចេញ') {
      setEventAction('ចូល');
    }
  }, [shiftPolicy.hasEventIn, eventAction]);

  const filteredHistory = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return attendance.filter((r) => {
      if (!user.isAdmin && r.employee !== user.nameKh) return false;
      if (filterDate && r.date !== filterDate) return false;
      if (q) {
        const hay = `${r.employee} ${r.session} ${r.type} ${r.status} ${r.distance} ${r.reason || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [attendance, user, filterDate, searchQ]);

  const handleNormalCheck = async (session: 'វេនព្រឹក' | 'វេនរសៀល', type: 'ចូល' | 'ចេញ') => {
    if (settings.isSystemDenied) {
      notify('⛔ ប្រព័ន្ធចុះវត្តមានត្រូវបានបិទការអនុញ្ញាតជាបណ្ដោះអាសន្ន!', 'error');
      return;
    }
    if (!activeEmpName) {
      notify('សូមជ្រើសរើសឈ្មោះបុគ្គលិក!', 'warning');
      return;
    }

    const isAfternoon = session === 'វេនរសៀល';
    const shiftBlock = isAfternoon ? shiftPolicy.afternoonBlock : shiftPolicy.morningBlock;
    if (shiftBlock) {
      notify(`⛔ មិនអាចចុះវត្តមានបានទេ! ${activeEmpName} កំពុង${shiftBlock}។`, 'error');
      return;
    }

    const inRec = isAfternoon ? shiftPolicy.afternoonInRec : shiftPolicy.morningInRec;
    const outRec = isAfternoon ? shiftPolicy.afternoonOutRec : shiftPolicy.morningOutRec;

    if (settings.preventDuplicateShift !== false) {
      if (type === 'ចូល' && inRec) {
        notify(`⛔ អ្នកបានចុះវត្តមាន «ចូល» (${session}) រួចហើយនៅម៉ោង ${inRec.time.slice(0, 5)}!`, 'warning');
        return;
      }
      if (type === 'ចេញ' && outRec) {
        notify(`⛔ អ្នកបានចុះវត្តមាន «ចេញ» (${session}) រួចហើយនៅម៉ោង ${outRec.time.slice(0, 5)}!`, 'warning');
        return;
      }
    }

    if (type === 'ចេញ') {
      if (!inRec) {
        notify(`⛔ សូមចុះវត្តមាន «ចូល» (${session}) ជាមុនសិន ទើបអាចចុច «ចេញ» បាន!`, 'warning');
        return;
      }
      const waitMins = isAfternoon ? shiftPolicy.aWaitMins : shiftPolicy.mWaitMins;
      if (waitMins > 0) {
        notify(
          `⛔ មិនអាចចុះវត្តមាន «ចេញ» ភ្លាមៗបានទេ! ត្រូវរង់ចាំ ${waitMins} នាទីទៀត (អប្បបរមា ${shiftPolicy.minDur} នាទីក្រោយចូលម៉ោង ${inRec.time.slice(0, 5)})។`,
          'warning'
        );
        return;
      }
      const earlyWait = isAfternoon ? shiftPolicy.aOutEarlyWait : shiftPolicy.mOutEarlyWait;
      if (earlyWait) {
        notify(
          `⛔ មិនទាន់ដល់ម៉ោងអនុញ្ញាតចេញទេ! អាចចុះ «ចេញ» បានចាប់ពីម៉ោង ${earlyWait} (មុនម៉ោងចេញមិនលើស ${shiftPolicy.maxEarly} នាទី)។`,
          'warning'
        );
        return;
      }
    } else {
      const tooLate = isAfternoon ? shiftPolicy.aTooLate : shiftPolicy.mTooLate;
      const ruleIn = isAfternoon ? shiftPolicy.ruleAIn : shiftPolicy.ruleMIn;
      if (tooLate) {
        notify(
          `⛔ បិទការចុះវត្តមាន «ចូល» (${session}) ព្រោះហួសម៉ោងយឺតអតិបរមា ${shiftPolicy.maxLate} នាទីក្រោយម៉ោង ${ruleIn}!`,
          'error'
        );
        return;
      }
    }

    // Strict live GPS check (no fallback coordinates)
    if (settings.requireLiveGps !== false && (gps.lat === null || gps.lon === null)) {
      notify('⛔ ត្រូវការទីតាំង GPS ពិតប្រាកដ! កំពុងស្វែងរកទីតាំង GPS ផ្ទាល់...', 'warning');
      onRefreshGps();
      return;
    }

    if (gps.lat !== null && gps.lon !== null) {
      const targetLat = type === 'ចេញ' ? settings.latOut : settings.latIn;
      const targetLon = type === 'ចេញ' ? settings.lonOut : settings.lonIn;
      const maxDist = Number(type === 'ចេញ' ? settings.maxDistOut : settings.maxDistIn) || 150;
      const d = Math.round(haversineMeters(gps.lat, gps.lon, targetLat, targetLon));
      if (d > maxDist) {
        notify(`⛔ អ្នកនៅក្រៅរង្វង់ទីតាំងចុះវត្តមាន${type} (${d}m > ${maxDist}m)!`, 'error');
        return;
      }
    }

    // Require Office QR scan for both check-in and check-out when enabled
    if (settings.requireQr) {
      notify(`សូមស្កែន QR កូដការិយាល័យសម្រាប់ «${session} - ${type}»!`, 'info');
      onOpenQrScan({ empName: activeEmpName, session, type });
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiPost<{ success: boolean; message: string }>('/api/attendance/record', {
        empName: activeEmpName,
        session,
        type,
        lat: gps.lat,
        lon: gps.lon,
        method: 'ប៊ូតុងផ្ទាល់',
      });
      if (res.success) {
        notify(res.message, 'success');
        onDataChanged();
      } else {
        notify(res.message, 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការចុះវត្តមាន!', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEventSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (settings.isSystemDenied) {
      notify('⛔ ប្រព័ន្ធចុះវត្តមានត្រូវបានបិទការអនុញ្ញាតជាបណ្ដោះអាសន្ន!', 'error');
      return;
    }
    if (activeEmpObj?.isDenied) {
      notify(`⛔ គណនី ${activeEmpName} ត្រូវបានបិទ មិនអាចចុះវត្តមានបានទេ!`, 'error');
      return;
    }
    const matchedMtg = todayMeetings.find((m) => m.meetingId === selectedMeetingId);
    if (shiftPolicy.meetingNotInvited && matchedMtg) {
      notify(`⛔ ${activeEmpName} មិនស្ថិតក្នុងបញ្ជីអ្នកចូលរួមសម្រាប់កិច្ចប្រជុំ «${matchedMtg.title}» ទេ!`, 'error');
      return;
    }
    const isAfternoon = eventShift === 'afternoon';
    const lvMsBlock = (isAfternoon ? shiftPolicy.afternoonBlock : shiftPolicy.morningBlock);
    if (lvMsBlock && (lvMsBlock.includes('ច្បាប់') || lvMsBlock.includes('បេសកកម្ម'))) {
      notify(`⛔ មិនអាចចុះវត្តមានកម្មវិធីបានទេ! ${activeEmpName} កំពុង${lvMsBlock}។`, 'error');
      return;
    }
    const activity = matchedMtg ? matchedMtg.title : customActivity.trim();
    if (!activity) {
      notify('សូមជ្រើសរើស ឬ បំពេញឈ្មោះកម្មវិធី / កិច្ចប្រជុំ!', 'warning');
      return;
    }
    if (eventAction === 'ចេញ' && !shiftPolicy.hasEventIn) {
      notify('⛔ សូមចុះវត្តមាន «ចូល» កម្មវិធី / ប្រជុំនេះជាមុនសិន!', 'warning');
      return;
    }
    if (settings.preventDuplicateShift !== false) {
      if (eventAction === 'ចូល' && shiftPolicy.hasEventIn) {
        notify('⛔ អ្នកបានចុះវត្តមាន «ចូល» កម្មវិធីនេះរួចហើយ!', 'warning');
        return;
      }
      if (eventAction === 'ចេញ' && shiftPolicy.hasEventOut) {
        notify('⛔ អ្នកបានចុះវត្តមាន «ចេញ» កម្មវិធីនេះរួចហើយ!', 'warning');
        return;
      }
    }
    const needsLoc = !(matchedMtg && !matchedMtg.locRequired);
    if (needsLoc && settings.requireLiveGps !== false && (gps.lat === null || gps.lon === null)) {
      notify('⛔ ត្រូវការទីតាំង GPS ពិតប្រាកដសម្រាប់កម្មវិធីនេះ! សូមទាញ GPS ជាមុនសិន។', 'warning');
      onRefreshGps();
      return;
    }
    if (needsLoc && gps.lat !== null && gps.lon !== null) {
      const targetLat =
        matchedMtg && matchedMtg.locRequired && matchedMtg.lat != null
          ? matchedMtg.lat
          : eventAction === 'ចេញ'
          ? settings.latOut
          : settings.latIn;
      const targetLon =
        matchedMtg && matchedMtg.locRequired && matchedMtg.lon != null
          ? matchedMtg.lon
          : eventAction === 'ចេញ'
          ? settings.lonOut
          : settings.lonIn;
      const maxD =
        matchedMtg && matchedMtg.locRequired && matchedMtg.maxDist
          ? matchedMtg.maxDist
          : Number(eventAction === 'ចេញ' ? settings.maxDistOut : settings.maxDistIn) || 150;
      const dist = Math.round(haversineMeters(gps.lat, gps.lon, targetLat, targetLon));
      if (dist > maxD) {
        notify(`⛔ អ្នកនៅក្រៅរង្វង់ទីតាំងកម្មវិធី (${dist}m > ${maxD}m)!`, 'error');
        return;
      }
    }
    setSubmitting(true);
    try {
      const shiftLabel =
        eventShift === 'morning' ? 'កម្មវិធី/ប្រជុំ (វេនព្រឹក)' : 'កម្មវិធី/ប្រជុំ (វេនរសៀល)';
      const res = await apiPost<{ success: boolean; message: string }>('/api/attendance/record', {
        empName: activeEmpName,
        session: shiftLabel,
        type: eventAction,
        lat: gps.lat,
        lon: gps.lon,
        method: matchedMtg ? 'កម្មវិធីកំណត់ដោយ Admin' : 'វត្តមានក្រៅកាលវិភាគ',
        activity,
        meetingId: matchedMtg ? matchedMtg.meetingId : '',
      });
      if (res.success) {
        setCustomActivity('');
        notify(res.message, 'success');
        onDataChanged();
      } else {
        notify(res.message, 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហា!', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportExcel = () => {
    if (!filteredHistory.length) {
      notify('គ្មានទិន្នន័យវត្តមានសម្រាប់ទាញចេញទេ!', 'warning');
      return;
    }
    const rows = filteredHistory.map((r, idx) => ({
      'ល.រ': idx + 1,
      កាលបរិច្ឆេទ: r.date,
      ម៉ោង: r.time,
      ឈ្មោះបុគ្គលិក: r.employee,
      វេន: r.session,
      ប្រភេទ: r.type,
      ចម្ងាយចុះវត្តមាន: r.distance || '0 m',
      ស្ថានភាព: r.status,
      វិធីសាស្ត្រ: r.method,
      'កម្មវិធី / មូលហេតុ': r.reason || '',
    }));
    exportObjectsToExcel(rows, 'AttendanceHistory', `ប្រវត្តិវត្តមាន_${getTodayYMDLocal()}.xlsx`);
    notify('បានទាញយកឯកសារ Excel រួចរាល់!', 'success');
  };

  const handleImportExcel = async (file: File) => {
    try {
      const rawObjs = await readExcelFileToObjects(file);
      if (!rawObjs.length) {
        notify('មិនមានទិន្នន័យក្នុងឯកសារ Excel ទេ!', 'warning');
        return;
      }
      const pick = (r: Record<string, string>, keys: string[]) => {
        for (const k of keys) {
          if (r[k] && r[k].trim()) return r[k].trim();
        }
        return '';
      };
      const rows: MasterImportRowInput[] = rawObjs
        .map((r) => {
          const vp = pick(r, ['វេន / ប្រភេទ']);
          let session = pick(r, ['session', 'វេន', 'វេនសិក្សា']);
          let type = pick(r, ['type', 'ប្រភេទ', 'សកម្មភាព']);
          if (!session && vp) {
            const m = vp.match(/^(.+?)\s*\((ចូល|ចេញ)\)$/);
            if (m) {
              session = m[1].trim();
              type = m[2].trim();
            } else {
              session = vp;
            }
          }
          return {
            date: pick(r, ['date', 'កាលបរិច្ឆេទ', 'ថ្ងៃទី']),
            time: pick(r, ['time', 'ម៉ោង']) || '07:00:00',
            employee: pick(r, ['employee', 'ឈ្មោះបុគ្គលិក', 'គោត្តនាម-នាម', 'បុគ្គលិក']),
            session: session || 'វេនព្រឹក',
            type: type || 'ចូល',
            distance: pick(r, ['distance', 'ចម្ងាយចុះវត្តមាន', 'ចម្ងាយ']) || '0 m',
            status: pick(r, ['status', 'ស្ថានភាព']) || 'ទាន់ពេល',
            method: pick(r, ['method', 'វិធីសាស្ត្រ']) || 'Excel Import',
            reason: pick(r, ['reason', 'កម្មវិធី / មូលហេតុ', 'មូលហេតុ']),
          };
        })
        .filter((r) => r.date && r.employee);

      if (!rows.length) {
        notify('ទម្រង់តារាង Excel មិនមានជួរឈរ កាលបរិច្ឆេទ និង ឈ្មោះបុគ្គលិក ទេ!', 'error');
        return;
      }
      const ok = await confirmReplaceOnImport(confirmAction, 'ប្រវត្តិវត្តមានបុគ្គលិក');
      if (!ok) return;
      const res = await apiPost<{ success: boolean; message: string }>('/api/master-data/import', {
        isAdmin: user.isAdmin,
        mode: 'replace',
        rows,
      });
      if (res.success) {
        notify(res.message, 'success');
        onDataChanged();
      } else {
        notify(res.message, 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការនាំចូល Excel!', 'error');
    }
  };

  const handleExportPdf = async () => {
    if (!historyPrintRef.current) return;
    notify('កំពុងរៀបចំឯកសារ PDF...', 'info');
    try {
      await exportElementToPdf(
        historyPrintRef.current,
        `ប្រវត្តិវត្តមាន_${getTodayYMDLocal()}.pdf`,
        'landscape'
      );
      notify('បានទាញយកឯកសារ PDF រួចរាល់!', 'success');
    } catch (err) {
      console.error('Attendance PDF export failed:', err);
      notify('មិនអាចទាញយកឯកសារ PDF បានទេ សូមព្យាយាមម្ដងទៀត!', 'error');
    }
  };

  const handleExportJpg = async () => {
    if (!historyPrintRef.current) return;
    notify('កំពុងរៀបចំរូបភាព JPG...', 'info');
    try {
      await exportElementAsJpg(historyPrintRef.current, `ប្រវត្តិវត្តមាន_${getTodayYMDLocal()}.jpg`);
      notify('បានទាញយករូបភាព JPG រួចរាល់!', 'success');
    } catch (err) {
      console.error('Attendance JPG export failed:', err);
      notify('មិនអាចទាញយករូបភាព JPG បានទេ សូមព្យាយាមម្ដងទៀត!', 'error');
    }
  };

  const morningInEnd = settings.morningInEnd || '11:30';
  const afternoonInEnd = settings.afternoonInEnd || '17:00';

  return (
    <div className="space-y-4">
      {/* Primary Check-in Workspace */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 space-y-4">
        {settings.isSystemDenied && (
          <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl px-4 py-2.5 text-xs md:text-sm font-bold flex items-center gap-2">
            <XCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span>ប្រព័ន្ធចុះវត្តមានត្រូវបានបិទការអនុញ្ញាតជាបណ្ដោះអាសន្នដោយអ្នកគ្រប់គ្រង។</span>
          </div>
        )}

        {/* Header Row: Title + Quick Links + Mode Switch */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h2 className="font-muol text-sm md:text-base text-slate-900">ចុះវត្តមានប្រចាំថ្ងៃ</h2>
            <div className="flex items-center gap-2.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setShowRecentHistory((prev) => {
                    const next = !prev;
                    if (next) {
                      setTimeout(() => {
                        historySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }, 60);
                    }
                    return next;
                  });
                }}
                className={`inline-flex items-center gap-1 font-semibold transition-colors whitespace-nowrap ${
                  showRecentHistory ? 'text-blue-700' : 'text-slate-600 hover:text-blue-700'
                }`}
              >
                <History className="w-3.5 h-3.5 shrink-0" />
                <span>ប្រវត្តិថ្មីៗ ({toKhmerNum(filteredHistory.length)})</span>
              </button>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <button
                type="button"
                onClick={() => setShowRules((v) => !v)}
                className={`inline-flex items-center gap-1 font-medium transition-colors whitespace-nowrap ${
                  showRules ? 'text-blue-700' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{showRules ? 'លាក់លក្ខខណ្ឌ' : 'លក្ខខណ្ឌ'}</span>
              </button>
            </div>
          </div>

          <div className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl shrink-0">
            <button
              type="button"
              onClick={() => setMode('normal')}
              className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                mode === 'normal' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              វត្តមានធម្មតា
            </button>
            <button
              type="button"
              onClick={() => setMode('event')}
              className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                mode === 'event' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              កម្មវិធី / ប្រជុំ
            </button>
          </div>
        </div>

        {/* Optional Collapsible Policy Details */}
        {showRules && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-600 space-y-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
              <span>
                ចូលព្រឹក <strong className="text-slate-800">{settings.allowedStart} - {morningInEnd}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                ចូលរសៀល <strong className="text-slate-800">{settings.afternoonAllowedStart} - {afternoonInEnd}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                បិទ <strong className="text-slate-800">{settings.allowedEnd}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                កាំ <strong className="text-slate-800">{toKhmerNum(settings.maxDistIn)}m</strong>
              </span>
            </div>
            <div>
              ហាមចុះស្ទួនក្នុងវេនតែមួយ · ចុះចេញក្រោយចូល ≥ <strong>{toKhmerNum(shiftPolicy.minDur)} នាទី</strong> · មុនម៉ោងចេញមិនលើស{' '}
              <strong>{toKhmerNum(shiftPolicy.maxEarly)} នាទី</strong> · បិទចូលពេលយឺតលើស{' '}
              <strong>{toKhmerNum(shiftPolicy.maxLate)} នាទី</strong>
              {settings.requireQr ? ' · តម្រូវស្កែន QR ការិយាល័យ' : ''}។
            </div>
          </div>
        )}

        {/* Staff Selector + Live GPS & Today's Schedule */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
          <div className="lg:col-span-5">
            {user.isAdmin ? (
              <select
                value={selectedEmp}
                onChange={(e) => setSelectedEmp(e.target.value)}
                aria-label="ជ្រើសរើសឈ្មោះបុគ្គលិក"
                className="w-full h-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold text-slate-900 focus:bg-white focus:border-blue-600 outline-none"
              >
                {staffList.map((e) => (
                  <option key={e.id} value={e.nameKh}>
                    {e.nameKh} ({e.duty || 'បុគ្គលិក'})
                  </option>
                ))}
              </select>
            ) : (
              <div className="h-full min-h-[44px] flex items-center px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-slate-900">
                <span className="truncate">{user.nameKh}</span>
                <span className="font-normal text-slate-500 ml-1.5 truncate">· {user.duty || 'បុគ្គលិក'}</span>
              </div>
            )}
          </div>

          <div
            className={`lg:col-span-7 rounded-xl px-3.5 py-2.5 border flex flex-wrap items-center justify-between gap-2 text-xs ${
              gps.lat === null || gps.lon === null
                ? 'bg-red-50/70 border-red-200 text-red-900'
                : gps.distIn !== null && gps.distIn > settings.maxDistIn
                ? 'bg-amber-50/70 border-amber-200 text-amber-900'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-bold text-slate-900 inline-flex items-center gap-1.5">
                  <ShieldCheck
                    className={`w-4 h-4 shrink-0 ${
                      gps.lat === null
                        ? 'text-red-600'
                        : (gps.distIn ?? 0) > settings.maxDistIn
                        ? 'text-amber-600'
                        : 'text-emerald-600'
                    }`}
                  />
                  {gps.lat === null || gps.lon === null
                    ? 'មិនទាន់មាន GPS ផ្ទាល់'
                    : gps.distIn !== null && gps.distIn > settings.maxDistIn
                    ? `ក្រៅរង្វង់ (${toKhmerNum(gps.distIn)}m / ${toKhmerNum(settings.maxDistIn)}m)`
                    : `GPS ត្រឹមត្រូវ (${toKhmerNum(gps.distIn ?? 0)}m${
                        hasSeparateOutPoint && distOut !== null ? ` · ចេញ ${toKhmerNum(distOut)}m` : ''
                      })`}
                </span>
                {settings.requireQr && (
                  <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                    <span aria-hidden="true">·</span>
                    <QrCode className="w-3 h-3 text-emerald-700" />
                    <span>តម្រូវ QR</span>
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                ព្រឹក{' '}
                {shiftPolicy.isEmpOffToday || shiftPolicy.morningOff
                  ? 'ឈប់'
                  : `${shiftPolicy.ruleMIn}-${shiftPolicy.ruleMOut}`}{' '}
                · រសៀល{' '}
                {shiftPolicy.isEmpOffToday || shiftPolicy.afternoonOff
                  ? 'ឈប់'
                  : `${shiftPolicy.ruleAIn}-${shiftPolicy.ruleAOut}`}
                {todayHoliday ? ` · បុណ្យជាតិ៖ ${todayHoliday}` : ''}
                {activeEmpObj?.onLeaveToday
                  ? ` · សុំច្បាប់ (${activeEmpObj.onLeaveToday.sessionPeriod || 'ពេញមួយថ្ងៃ'})`
                  : ''}
                {activeEmpObj?.onMissionToday
                  ? ` · បេសកកម្ម៖ ${activeEmpObj.onMissionToday.missionName}`
                  : ''}
              </div>
            </div>

            <button
              type="button"
              onClick={onRefreshGps}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 font-semibold text-xs shrink-0 transition-colors"
            >
              <MapPin className="w-3.5 h-3.5 text-blue-700" />
              <span>ទាញ GPS</span>
            </button>
          </div>
        </div>

        {/* Normal Mode: Clean 2-Shift Cards (Morning & Afternoon) */}
        {mode === 'normal' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* វេនព្រឹក Card */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-blue-700 shrink-0" />
                  <span className="font-bold text-sm text-slate-900">វេនព្រឹក</span>
                </div>
                <span className="text-xs font-mono-num font-semibold text-slate-500">
                  {shiftPolicy.isEmpOffToday || shiftPolicy.morningOff
                    ? 'ឈប់សម្រាក'
                    : `${shiftPolicy.ruleMIn} - ${shiftPolicy.ruleMOut}`}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={
                    submitting ||
                    Boolean(settings.isSystemDenied) ||
                    Boolean(shiftPolicy.morningBlock) ||
                    Boolean(shiftPolicy.morningInRec)
                  }
                  onClick={() => handleNormalCheck('វេនព្រឹក', 'ចូល')}
                  className="min-h-[64px] flex flex-col items-center justify-center py-2.5 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 active:scale-[0.98] transition-all text-white font-bold text-xs sm:text-sm disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <LogIn className="w-4 h-4" />
                    <span>ចូលព្រឹក</span>
                  </span>
                  <span className="text-[11px] font-normal mt-0.5 opacity-95 tabular-nums">
                    {settings.isSystemDenied
                      ? 'ប្រព័ន្ធបិទ'
                      : shiftPolicy.morningBlock
                      ? shiftPolicy.morningBlock
                      : shiftPolicy.morningInRec
                      ? `ចូលរួច ${shiftPolicy.morningInRec.time.slice(0, 5)}`
                      : shiftPolicy.morningInWindowNote
                      ? shiftPolicy.morningInWindowNote
                      : shiftPolicy.mTooLate
                      ? `ហួសយឺត ${shiftPolicy.maxLate} នាទី`
                      : settings.requireQr
                      ? 'ស្កែន QR + GPS'
                      : 'ចុះវត្តមានផ្ទាល់'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={
                    submitting ||
                    Boolean(settings.isSystemDenied) ||
                    Boolean(shiftPolicy.morningBlock) ||
                    !shiftPolicy.hasMorningIn ||
                    Boolean(shiftPolicy.morningOutRec)
                  }
                  title={!shiftPolicy.hasMorningIn ? 'ត្រូវចុះវត្តមាន «ចូល» វេនព្រឹកជាមុនសិន' : undefined}
                  onClick={() => handleNormalCheck('វេនព្រឹក', 'ចេញ')}
                  className="min-h-[64px] flex flex-col items-center justify-center py-2.5 px-3 rounded-xl bg-amber-600 hover:bg-amber-700 active:scale-[0.98] transition-all text-white font-bold text-xs sm:text-sm disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <LogOut className="w-4 h-4" />
                    <span>ចេញព្រឹក</span>
                  </span>
                  <span className="text-[11px] font-normal mt-0.5 opacity-95 tabular-nums">
                    {settings.isSystemDenied
                      ? 'ប្រព័ន្ធបិទ'
                      : shiftPolicy.morningBlock
                      ? shiftPolicy.morningBlock
                      : shiftPolicy.morningOutRec
                      ? `ចេញរួច ${shiftPolicy.morningOutRec.time.slice(0, 5)}`
                      : !shiftPolicy.hasMorningIn
                      ? 'ត្រូវចុចចូលជាមុន'
                      : shiftPolicy.mWaitMins > 0
                      ? `រង់ចាំ ${toKhmerNum(shiftPolicy.mWaitMins)} នាទី`
                      : shiftPolicy.mOutEarlyWait
                      ? `បើកពីម៉ោង ${shiftPolicy.mOutEarlyWait}`
                      : settings.requireQr
                      ? 'ស្កែន QR + GPS'
                      : 'ចុះវត្តមានផ្ទាល់'}
                  </span>
                </button>
              </div>
            </div>

            {/* វេនរសៀល Card */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-blue-700 shrink-0" />
                  <span className="font-bold text-sm text-slate-900">វេនរសៀល</span>
                </div>
                <span className="text-xs font-mono-num font-semibold text-slate-500">
                  {shiftPolicy.isEmpOffToday || shiftPolicy.afternoonOff
                    ? 'ឈប់សម្រាក'
                    : `${shiftPolicy.ruleAIn} - ${shiftPolicy.ruleAOut}`}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={
                    submitting ||
                    Boolean(settings.isSystemDenied) ||
                    Boolean(shiftPolicy.afternoonBlock) ||
                    Boolean(shiftPolicy.afternoonInRec)
                  }
                  onClick={() => handleNormalCheck('វេនរសៀល', 'ចូល')}
                  className="min-h-[64px] flex flex-col items-center justify-center py-2.5 px-3 rounded-xl bg-blue-700 hover:bg-blue-800 active:scale-[0.98] transition-all text-white font-bold text-xs sm:text-sm disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <LogIn className="w-4 h-4" />
                    <span>ចូលរសៀល</span>
                  </span>
                  <span className="text-[11px] font-normal mt-0.5 opacity-95 tabular-nums">
                    {settings.isSystemDenied
                      ? 'ប្រព័ន្ធបិទ'
                      : shiftPolicy.afternoonBlock
                      ? shiftPolicy.afternoonBlock
                      : shiftPolicy.afternoonInRec
                      ? `ចូលរួច ${shiftPolicy.afternoonInRec.time.slice(0, 5)}`
                      : shiftPolicy.afternoonInWindowNote
                      ? shiftPolicy.afternoonInWindowNote
                      : shiftPolicy.aTooLate
                      ? `ហួសយឺត ${shiftPolicy.maxLate} នាទី`
                      : settings.requireQr
                      ? 'ស្កែន QR + GPS'
                      : 'ចុះវត្តមានផ្ទាល់'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={
                    submitting ||
                    Boolean(settings.isSystemDenied) ||
                    Boolean(shiftPolicy.afternoonBlock) ||
                    !shiftPolicy.hasAfternoonIn ||
                    Boolean(shiftPolicy.afternoonOutRec)
                  }
                  title={!shiftPolicy.hasAfternoonIn ? 'ត្រូវចុះវត្តមាន «ចូល» វេនរសៀលជាមុនសិន' : undefined}
                  onClick={() => handleNormalCheck('វេនរសៀល', 'ចេញ')}
                  className="min-h-[64px] flex flex-col items-center justify-center py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-900 active:scale-[0.98] transition-all text-white font-bold text-xs sm:text-sm disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <LogOut className="w-4 h-4" />
                    <span>ចេញរសៀល</span>
                  </span>
                  <span className="text-[11px] font-normal mt-0.5 opacity-95 tabular-nums">
                    {settings.isSystemDenied
                      ? 'ប្រព័ន្ធបិទ'
                      : shiftPolicy.afternoonBlock
                      ? shiftPolicy.afternoonBlock
                      : shiftPolicy.afternoonOutRec
                      ? `ចេញរួច ${shiftPolicy.afternoonOutRec.time.slice(0, 5)}`
                      : !shiftPolicy.hasAfternoonIn
                      ? 'ត្រូវចុចចូលជាមុន'
                      : shiftPolicy.aWaitMins > 0
                      ? `រង់ចាំ ${toKhmerNum(shiftPolicy.aWaitMins)} នាទី`
                      : shiftPolicy.aOutEarlyWait
                      ? `បើកពីម៉ោង ${shiftPolicy.aOutEarlyWait}`
                      : settings.requireQr
                      ? 'ស្កែន QR + GPS'
                      : 'ចុះវត្តមានផ្ទាល់'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={handleEventSubmit} className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => setEventShift('morning')}
                className={`min-h-[42px] py-2 px-3 rounded-xl text-xs font-bold border transition-colors ${
                  eventShift === 'morning'
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                វេនព្រឹក
              </button>
              <button
                type="button"
                onClick={() => setEventShift('afternoon')}
                className={`min-h-[42px] py-2 px-3 rounded-xl text-xs font-bold border transition-colors ${
                  eventShift === 'afternoon'
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                វេនរសៀល
              </button>
              <button
                type="button"
                disabled={shiftPolicy.hasEventIn}
                onClick={() => setEventAction('ចូល')}
                className={`min-h-[42px] py-2 px-3 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 transition-colors disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed ${
                  eventAction === 'ចូល'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>ចូលរួម{shiftPolicy.hasEventIn ? ' (រួច)' : ''}</span>
              </button>
              <button
                type="button"
                disabled={!shiftPolicy.hasEventIn || shiftPolicy.hasEventOut}
                onClick={() => setEventAction('ចេញ')}
                className={`min-h-[42px] py-2 px-3 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 transition-colors disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed ${
                  eventAction === 'ចេញ'
                    ? 'bg-amber-600 text-white border-amber-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>ចេញ / បញ្ចប់{shiftPolicy.hasEventOut ? ' (រួច)' : ''}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <select
                value={selectedMeetingId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedMeetingId(id);
                  const found = todayMeetings.find((m) => m.meetingId === id);
                  if (found?.shift) {
                    setEventShift(found.shift.includes('រសៀល') ? 'afternoon' : 'morning');
                  }
                }}
                className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm sm:text-xs font-semibold text-slate-900"
              >
                {todayMeetings.map((m) => (
                  <option key={m.meetingId} value={m.meetingId}>
                    {m.title} ({m.shift})
                  </option>
                ))}
                <option value="__CUSTOM__">បញ្ចូលឈ្មោះកម្មវិធី / ប្រជុំផ្សេងទៀត...</option>
              </select>

              {selectedMeetingId === '__CUSTOM__' && (
                <input
                  type="text"
                  value={customActivity}
                  onChange={(e) => setCustomActivity(e.target.value)}
                  placeholder="បញ្ចូលឈ្មោះកម្មវិធី ឬ កិច្ចប្រជុំ..."
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm sm:text-xs"
                />
              )}
            </div>

            {/* Meeting Rule Info Box when a scheduled meeting is chosen */}
            {(() => {
              const mtg = todayMeetings.find((m) => m.meetingId === selectedMeetingId);
              if (!mtg) return null;
              const distToMtg =
                mtg.locRequired && mtg.lat != null && mtg.lon != null && gps.lat != null && gps.lon != null
                  ? Math.round(haversineMeters(gps.lat, gps.lon, mtg.lat, mtg.lon))
                  : null;
              return (
                <div className="bg-white border border-slate-200 rounded-xl p-3 text-xs space-y-1.5">
                  <div className="font-bold text-slate-900">លក្ខខណ្ឌកិច្ចប្រជុំ៖ {mtg.title}</div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 tabular-nums">
                    <span>
                      ម៉ោង <strong className="font-mono-num text-slate-800">{mtg.timeIn || '08:00'} - {mtg.timeOut || '11:00'}</strong>
                    </span>
                    <span>
                      អ្នកចូលរួម{' '}
                      <strong className="text-slate-800">
                        {mtg.participantsMode === 'ALL'
                          ? 'បុគ្គលិកទាំងអស់'
                          : `${toKhmerNum(mtg.participants?.length || 0)} នាក់`}
                      </strong>
                    </span>
                    <span>
                      ទីតាំង{' '}
                      <strong className="text-slate-800">
                        {mtg.locRequired
                          ? `${mtg.locName || 'សាលា'} (កាំ ${toKhmerNum(mtg.maxDist || 150)}m${
                              distToMtg !== null ? ` · ចម្ងាយអ្នក ${toKhmerNum(distToMtg)}m` : ''
                            })`
                          : 'មិនកំណត់ GPS'}
                      </strong>
                    </span>
                  </div>
                  {shiftPolicy.meetingNotInvited && (
                    <div className="text-[11px] font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1">
                      {activeEmpName} មិនស្ថិតក្នុងបញ្ជីអ្នកចូលរួមសម្រាប់កិច្ចប្រជុំនេះទេ។
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Quick-Fill Chips for today's active (not yet checked out) events */}
            {shiftPolicy.todayCheckedInEvents.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-1.5 text-xs">
                <div className="text-[11px] font-bold text-slate-700">
                  កម្មវិធីដែលបានចូលថ្ងៃនេះ (ចុចដើម្បីជ្រើសរើសចេញរហ័ស)៖
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {shiftPolicy.todayCheckedInEvents.map((ev, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        const found = todayMeetings.find((m) => m.title === ev.title);
                        if (found) setSelectedMeetingId(found.meetingId);
                        else {
                          setSelectedMeetingId('__CUSTOM__');
                          setCustomActivity(ev.title);
                        }
                        setEventShift(ev.session.includes('រសៀល') ? 'afternoon' : 'morning');
                        setEventAction('ចេញ');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-800 text-slate-800 font-semibold text-[11px] transition-colors"
                    >
                      {ev.title} (ចូល {ev.time})
                    </button>
                  ))}
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={
                submitting ||
                Boolean(settings.isSystemDenied) ||
                Boolean(activeEmpObj?.isDenied) ||
                shiftPolicy.meetingNotInvited ||
                (eventAction === 'ចេញ' && !shiftPolicy.hasEventIn)
              }
              className="w-full min-h-[46px] py-2.5 px-4 rounded-xl bg-blue-700 hover:bg-blue-800 active:scale-[0.99] transition-all text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                កត់ត្រាវត្តមានកម្មវិធី ({eventAction} — {eventShift === 'morning' ? 'វេនព្រឹក' : 'វេនរសៀល'})
              </span>
            </button>
          </form>
        )}
      </section>

      {/* Google Maps Geofence & Live GPS Verification — compact collapsible row */}
      <section className="bg-white border border-slate-200 rounded-2xl px-4 py-3 space-y-3">
        <button
          type="button"
          onClick={() => setShowMap((v) => !v)}
          className="w-full flex items-center justify-between gap-2 text-left"
        >
          <span className="font-bold text-xs md:text-sm text-slate-800 flex items-center gap-2">
            <MapIcon className="w-4 h-4 text-blue-700 shrink-0" />
            <span>ផែនទីទីតាំងសាលា & រង្វង់ GPS ({toKhmerNum(settings.maxDistIn)} m)</span>
          </span>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 shrink-0">
            {showMap ? (
              <>
                <ChevronUp className="w-4 h-4" />
                <span>បង្រួម</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-4 h-4" />
                <span>បង្ហាញ</span>
              </>
            )}
          </span>
        </button>

        {showMap && (
          <SchoolLocationMap
            mode="attendance"
            schoolName={settings.orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ'}
            schoolLat={settings.latIn}
            schoolLon={settings.lonIn}
            maxDistMeters={settings.maxDistIn}
            userLat={gps.lat}
            userLon={gps.lon}
            distIn={gps.distIn}
            recentAttendance={filteredHistory}
            onRefreshGps={onRefreshGps}
          />
        )}
      </section>

      {/* Recent Attendance History (Collapsible via button) */}
      <section
        ref={historySectionRef}
        className="bg-white border border-slate-200 rounded-2xl px-4 py-3 md:p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => setShowRecentHistory((v) => !v)}
            className="flex items-center gap-2 text-left group"
          >
            <History className="w-4 h-4 text-blue-700 shrink-0" />
            <h3 className="font-bold text-sm md:text-base text-slate-900 group-hover:text-blue-800 transition-colors">
              ប្រវត្តិវត្តមានថ្មីៗ
            </h3>
            <span className="text-xs font-semibold text-slate-500 tabular-nums">
              ({toKhmerNum(filteredHistory.length)})
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 ml-1">
              {showRecentHistory ? (
                <>
                  <ChevronUp className="w-4 h-4" />
                  <span>បង្រួម</span>
                </>
              ) : (
                <>
                  <ChevronDown className="w-4 h-4" />
                  <span>បង្ហាញ</span>
                </>
              )}
            </span>
          </button>

          {showRecentHistory && (
            <div className="w-full md:w-auto flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2">
              <div className="grid grid-cols-1 sm:flex gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder="ស្វែងរកឈ្មោះ / ស្ថានភាព..."
                    className="w-full sm:w-44 min-h-[42px] sm:min-h-0 pl-9 pr-3 py-2 sm:py-1.5 rounded-xl border border-slate-200 text-sm sm:text-xs"
                  />
                </div>
                <div className="relative flex items-center">
                  <Calendar className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
                  <input
                    type="date"
                    value={filterDate}
                    onChange={(e) => setFilterDate(e.target.value)}
                    className="w-full sm:w-auto min-h-[42px] sm:min-h-0 pl-9 pr-3 py-2 sm:py-1.5 rounded-xl border border-slate-200 text-sm sm:text-xs font-mono-num"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2">
                <button
                  type="button"
                  onClick={() => setMobileTableMode((v) => !v)}
                  className="md:hidden min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-800 text-xs font-bold"
                >
                  {mobileTableMode ? 'បង្ហាញជាកាត' : 'បង្ហាញជាតារាង'}
                </button>
                <ExportActionBar
                  onExportExcel={handleExportExcel}
                  onImportExcelFile={user.isAdmin ? handleImportExcel : undefined}
                  showImport={user.isAdmin}
                  onExportPdf={handleExportPdf}
                  onExportJpg={handleExportJpg}
                  printRef={historyPrintRef}
                  fileName={`ប្រវត្តិវត្តមាន_${getTodayYMDLocal()}`}
                  orientation="landscape"
                  shareTitle="ប្រវត្តិវត្តមានបុគ្គលិក — វិទ្យាល័យ ស្រែណូយ"
                  shareText={`ចំនួនកំណត់ត្រាសរុប ${filteredHistory.length} (${filterDate || 'គ្រប់កាលបរិច្ឆេទ'})`}
                  clearModuleKey="attendance"
                  clearModuleLabel="ប្រវត្តិវត្តមានបុគ្គលិក"
                  userForClear={user}
                  canClearOnExport={user.isAdmin}
                  onAfterClear={onDataChanged}
                />
              </div>
            </div>
          )}
        </div>

        {showRecentHistory && (
          <div ref={historyPrintRef} className="bg-white rounded-xl border border-slate-200 p-2">
            <div className="text-center font-bold text-xs text-slate-800 pb-2 hidden print:block">
              វិទ្យាល័យ ស្រែណូយ — ប្រវត្តិវត្តមានបុគ្គលិក
            </div>

            {/* Mobile Touch-Friendly Card List */}
            {!mobileTableMode && (
              <div className="md:hidden print:hidden divide-y divide-slate-100">
                {filteredHistory.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-400">
                    មិនមានទិន្នន័យវត្តមានត្រូវតាមលក្ខខណ្ឌទេ
                  </div>
                ) : (
                  filteredHistory.map((r, i) => (
                    <div key={r.id} className="py-2.5 px-1.5 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 truncate">
                            {toKhmerNum(i + 1)}. {r.employee}
                          </div>
                          <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5 tabular-nums">
                            <span className="font-mono-num font-semibold text-slate-800">{r.date}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-num font-bold text-blue-800">{r.time}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold">{r.session}</span>
                            <span
                              className={`font-bold ${
                                r.type === 'ចូល' ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              ({r.type})
                            </span>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 text-[11px] font-bold ${
                            r.status.includes('យឺត')
                              ? 'text-red-700'
                              : r.status.includes('ចេញមុន')
                              ? 'text-amber-700'
                              : r.status.includes('សុំច្បាប់')
                              ? 'text-purple-700'
                              : r.status.includes('បេសកកម្ម')
                              ? 'text-sky-700'
                              : r.status.includes('កម្មវិធី')
                              ? 'text-indigo-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {r.status}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500">
                        <span>
                          {r.method}
                          {r.reason ? ` · ${r.reason}` : ''}
                        </span>
                        <span className="font-mono-num font-semibold text-slate-700">
                          ចម្ងាយ {r.distance || '0 m'}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

          {/* Official Table (Always on Desktop & Print, or on Mobile when toggled) */}
          <div className={`overflow-x-auto ${mobileTableMode ? 'block' : 'hidden md:block print:block'}`}>
            <table className="official-table">
              <thead>
                <tr>
                  <th className="w-10">ល.រ</th>
                  <th>កាលបរិច្ឆេទ</th>
                  <th>ម៉ោង</th>
                  <th>គោត្តនាម-នាម</th>
                  <th>វេន / ប្រភេទ</th>
                  <th>ចម្ងាយចុះវត្តមាន</th>
                  <th>ស្ថានភាព</th>
                  <th>វិធីសាស្ត្រ / ផ្សេងៗ</th>
                </tr>
              </thead>
              <tbody>
                {filteredHistory.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center py-6 text-slate-400">
                      មិនមានទិន្នន័យវត្តមានត្រូវតាមលក្ខខណ្ឌទេ
                    </td>
                  </tr>
                ) : (
                  filteredHistory.map((r, i) => (
                    <tr key={r.id}>
                      <td className="text-center tabular-nums">{toKhmerNum(i + 1)}</td>
                      <td className="text-center font-mono-num whitespace-nowrap">{r.date}</td>
                      <td className="text-center font-mono-num whitespace-nowrap">{r.time}</td>
                      <td className="font-bold text-slate-900 whitespace-nowrap">{r.employee}</td>
                      <td className="text-center whitespace-nowrap">
                        <span className="font-semibold text-slate-800">{r.session}</span>{' '}
                        <span
                          className={`px-1.5 py-0.5 rounded text-[11px] font-bold ${
                            r.type === 'ចូល'
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {r.type}
                        </span>
                      </td>
                      <td className="text-center font-mono-num font-bold text-blue-800 whitespace-nowrap">
                        {r.distance || '0 m'}
                      </td>
                      <td className="text-center whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                            r.status.includes('យឺត')
                              ? 'bg-red-50 text-red-700 border border-red-200'
                              : r.status.includes('ចេញមុន')
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : r.status.includes('សុំច្បាប់')
                              ? 'bg-purple-50 text-purple-800 border border-purple-200'
                              : r.status.includes('បេសកកម្ម')
                              ? 'bg-sky-50 text-sky-800 border border-sky-200'
                              : r.status.includes('កម្មវិធី')
                              ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          }`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="text-slate-600 text-[11px]">
                        {r.method}
                        {r.reason ? ` • ${r.reason}` : ''}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {(() => {
            const dt = getKhmerFormattedDates(filterDate || undefined, settings.orgInfo?.placeShort);
            return (
              <div className="hidden print:flex justify-end pt-4 pr-4 text-[11px] leading-relaxed text-slate-900">
                <div className="text-center min-w-[240px] space-y-0.5">
                  <div>{dt.lunarLine}</div>
                  <div>{dt.solarLine}</div>
                  <div className="font-bold mt-1">នាយកសាលា</div>
                </div>
              </div>
            );
          })()}
        </div>
        )}
      </section>
    </div>
  );
}
