import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GraduationCap,
  Plus,
  Trash2,
  Save,
  Printer,
  RotateCcw,
  Eye,
  RefreshCw,
  Sparkles,
  X,
  CheckCircle2,
  Download,
  Upload,
  ScrollText,
  ClipboardCheck,
  Inbox,
  Calendar,
  ListChecks,
  FileBarChart2,
  Compass,
} from 'lucide-react';
import type {
  DirectiveMember,
  DirectiveRecord,
  DirectiveSection,
  Employee,
  InspectionEvaluation,
  InspectionIndicatorScore,
  InspectionMonthlyReport,
  InspectionPlan,
  InspectionRequest,
  ManagementSelfEvaluation,
  OrgInfo,
  StaffMonthlySelfInspection,
  UserSession,
} from '../types';
import { apiDelete, apiGet, apiPost } from '../utils/api';
import { exportObjectsToExcel, readExcelFileToObjects } from '../utils/export';
import {
  KH_MONTHS,
  getKhmerFormattedDates,
  getParentOrgWithDistrict,
  getTodayYMDLocal,
  isFemStr,
  toKhmerNum,
} from '../utils/khmer';
import {
  TI_89_NON_HOMEROOM_MAX_SCORE,
  TI_89_SECTIONS,
  TI_89_TOTAL_SCORE,
  getEvalMaxScore,
  getSectionCommentKey,
  getSectionsForTeacher,
  isHomeroomTeacherFromEmp,
} from '../utils/inspectionTool89';
import { ExportActionBar } from './ExportActionBar';
import { InspectionRequestsSection } from './InspectionRequestsSection';
import { InspectionTool89PrintSheet } from './InspectionTool89PrintSheet';
import { KhmerDateInput } from './KhmerDateInput';
import { ManagementSelfEvalSection } from './ManagementSelfEvalSection';
import { StaffMonthlySelfInspectionSection } from './StaffMonthlySelfInspectionSection';
import { StaffSignatureBlock } from './StaffSignatureBlock';
import { useUi } from './UiFeedback';
import { ModuleBackBar, ModuleLauncherGrid, type LauncherItem } from './ModuleLauncher';
import { confirmClearModuleAfterExport, confirmReplaceOnImport } from '../utils/exportClear';

interface TechInspectViewProps {
  user: UserSession;
  orgInfo: OrgInfo;
  staffList: Employee[];
  externalSubTab?: string;
  externalSubTabSignal?: number;
  onSubTabChange?: (subTabId: string) => void;
}

type TiSubTab = 'dir' | 'self' | 'requests' | 'plan' | 'tool' | 'rep' | 'staffself';

function createDefaultScoresMap(): Record<string, { score: 'GOOD' | 'IMPROVE'; comment: string }> {
  const m: Record<string, { score: 'GOOD' | 'IMPROVE'; comment: string }> = {};
  TI_89_SECTIONS.forEach((sec) => {
    sec.items.forEach((_, idx) => {
      m[`${sec.sec}-${idx}`] = { score: 'GOOD', comment: '' };
    });
  });
  return m;
}

function buildDirectiveTemplate(
  type: 'TECH' | 'INSPECT',
  orgInfo: OrgInfo,
  staffList: Employee[]
) {
  const dtFmt = getKhmerFormattedDates(new Date(), orgInfo.placeShort);
  const copyToLines = `-ការិ-អយក ${orgInfo.district || 'ស្រុក'}\n-សាមីខ្លួនទុកជាឯកសារ\n-ឯកសារកាលប្បវត្តិ`;

  if (type === 'TECH') {
    const empList: DirectiveMember[] = (staffList || []).slice(0, 6).map((e) => ({
      title: isFemStr(e.gender) ? 'លោកស្រី' : 'លោក',
      name: e.nameKh,
      position: e.level || e.duty || 'គ្រូបង្រៀន',
      subject1: e.subject || '',
      subject2: '',
      role: 'សមាជិក',
      classCharge: e.homeroomClass || '',
    }));
    return {
      docNumber: 'លេខ៖................ វិសណ.លបក',
      title: 'លិខិតបង្គាប់ការស្តីពីការបង្កើតក្រុមការងារទទួលបន្ទុក ICT និងក្រុមបច្ចេកទេសមុខវិជ្ជា',
      refLines: 'លិខិតលេខ ៥៥ អយក.សណន\nលិខិតលេខ ២៦ អយក.សណន',
      intro: `គណៈគ្រប់គ្រងនៃ${orgInfo.orgName} សម្រេចបង្កើតក្រុមការងារទទួលបន្ទុក ICT និងក្រុមបច្ចេកទេសមុខវិជ្ជា ដែលមានសមាសភាពដូចខាងក្រោម៖`,
      sections: [
        { sectionTitle: '១. ក្រុមការងារទទួលបន្ទុក ICT', members: empList.slice(0, 2) },
        { sectionTitle: '២. ក្រុមបច្ចេកទេសតាមមុខវិជ្ជា', members: empList.slice(2, 6) },
      ] as DirectiveSection[],
      duties: 'ពង្រឹងចំណេះដឹងមូលដ្ឋាន និងសមត្ថភាពវិជ្ជាជីវៈ\nប្រជុំបច្ចេកទេសប្រចាំខែ',
      closing:
        'សមាសភាព ដែលមានរាយនាមខាងលើ ត្រូវអនុវត្តភារកិច្ចឱ្យមានប្រសិទ្ធភាព ចាប់ពីថ្ងៃចុះហត្ថលេខានេះតទៅ ។',
      copyToLines,
      signLunar: dtFmt.lunarLine,
      signSolar: dtFmt.solarLine,
      signTitle: 'នាយកសាលា',
    };
  }

  const leaders = (staffList || []).filter((e) => /នាយក|ប្រធាន/.test(e.duty || '')).slice(0, 6);
  const src = leaders.length ? leaders : (staffList || []).slice(0, 5);
  return {
    docNumber: 'លេខ៖................ វិសណ.លបក',
    title: 'លិខិតបង្គាប់ការស្តីពីការបង្កើតក្រុមការងារអធិការកិច្ចផ្ទៃក្នុង',
    refLines: 'លិខិតលេខ ៤៦ អយក.សណន\nលិខិតលេខ ២៦ អយក.សណន',
    intro: `គណៈគ្រប់គ្រងនៃ${orgInfo.orgName} សម្រេចបង្កើតក្រុមការងារអធិការកិច្ចផ្ទៃក្នុង ដែលមានសមាសភាពដូចខាងក្រោម៖`,
    sections: [
      {
        sectionTitle: 'សមាសភាពក្រុមការងារអធិការកិច្ច',
        members: src.map((e, i) => ({
          title: isFemStr(e.gender) ? 'លោកស្រី' : 'លោក',
          name: e.nameKh,
          position: e.duty || e.level || 'គ្រូបង្រៀន',
          subject1: e.subject || '',
          subject2: '',
          role: i === 0 ? 'ប្រធាន' : i === 1 ? 'អនុប្រធាន' : 'សមាជិក',
          classCharge: e.homeroomClass || '',
        })),
      },
    ] as DirectiveSection[],
    duties:
      'រៀបចំផែនការអធិការកិច្ចថ្នាក់រៀនប្រចាំខែ\nត្រួតពិនិត្យរដ្ឋបាលគ្រូ រដ្ឋបាលថ្នាក់ និងផ្តល់មតិត្រឡប់',
    closing:
      'ក្រុមការងារអធិការកិច្ច ត្រូវអនុវត្តភារកិច្ចឱ្យបានខ្ជាប់ខ្ជួនចាប់ពីថ្ងៃចុះហត្ថលេខានេះតទៅ ។',
    copyToLines,
    signLunar: dtFmt.lunarLine,
    signSolar: dtFmt.solarLine,
    signTitle: 'នាយកសាលា',
  };
}

function computeAutoSummaryFromEvaluations(list: InspectionEvaluation[]) {
  const sets: Record<number, { imp: Set<string>; good: Set<string> }> = {
    1: { imp: new Set(), good: new Set() },
    2: { imp: new Set(), good: new Set() },
    3: { imp: new Set(), good: new Set() },
  };
  const recs: string[] = [];

  // Map 9 sections into the 3 monthly report summary buckets:
  // 1 = រដ្ឋបាលថ្នាក់រៀន (Sections I & II)
  // 2 = រដ្ឋបាលគ្រូ (Sections III & IV)
  // 3 = ដំណើរការមេរៀន (Sections V..IX)
  const mapSecToBucket = (secNum: number): 1 | 2 | 3 => {
    if (secNum <= 2) return 1;
    if (secNum <= 4) return 2;
    return 3;
  };

  list.forEach((it) => {
    if (it.recommendations?.trim()) {
      recs.push(`• ${it.teacherName}៖ ${it.recommendations.trim()}`);
    }
    const indLookup = new Map<string, 'GOOD' | 'IMPROVE'>();
    (it.indicators || []).forEach((ind) => {
      indLookup.set(`${ind.section}-${ind.index}`, ind.score);
    });
    const isHr =
      it.isHomeroomTeacher !== false && getEvalMaxScore(it) !== TI_89_NON_HOMEROOM_MAX_SCORE;
    getSectionsForTeacher(isHr).forEach((sec) => {
      const bucket = mapSecToBucket(sec.sec);
      sec.items.forEach((lbl, idx) => {
        const sc = indLookup.get(`${sec.sec}-${idx}`) || 'GOOD';
        if (sc === 'IMPROVE') sets[bucket].imp.add(lbl);
        else sets[bucket].good.add(lbl);
      });
    });
  });

  return {
    sec1Improve: Array.from(sets[1].imp).join(', '),
    sec1Good: Array.from(sets[1].good).join(', '),
    sec2Improve: Array.from(sets[2].imp).join(', '),
    sec2Good: Array.from(sets[2].good).join(', '),
    sec3Improve: Array.from(sets[3].imp).join(', '),
    sec3Good: Array.from(sets[3].good).join(', '),
    priorityRecs: recs.join('\n'),
  };
}

export function TechInspectView({
  user,
  orgInfo,
  staffList,
  externalSubTab,
  externalSubTabSignal,
  onSubTabChange,
}: TechInspectViewProps) {
  const { notify, confirmAction } = useUi();
  const [subTab, setSubTab] = useState<TiSubTab>(() => {
    if (
      (externalSubTab === 'dir' && user.canTechInspect) ||
      externalSubTab === 'self' ||
      externalSubTab === 'requests' ||
      externalSubTab === 'plan' ||
      externalSubTab === 'tool' ||
      externalSubTab === 'rep' ||
      externalSubTab === 'staffself'
    ) {
      return externalSubTab;
    }
    return user.canTechInspect ? 'dir' : 'plan';
  });

  const [showLauncher, setShowLauncher] = useState<boolean>(
    () => !(externalSubTabSignal && externalSubTabSignal > 0)
  );
  const prevExtSignalRef = useRef<number>(externalSubTabSignal || 0);

  useEffect(() => {
    const cur = externalSubTabSignal || 0;
    if (cur === prevExtSignalRef.current) return;
    prevExtSignalRef.current = cur;
    if (
      cur > 0 &&
      ((externalSubTab === 'dir' && user.canTechInspect) ||
        externalSubTab === 'self' ||
        externalSubTab === 'requests' ||
        externalSubTab === 'plan' ||
        externalSubTab === 'tool' ||
        externalSubTab === 'rep' ||
        externalSubTab === 'staffself')
    ) {
      setSubTab(externalSubTab);
      setShowLauncher(false);
    } else if (cur === 0) {
      setShowLauncher(true);
    }
  }, [externalSubTabSignal, externalSubTab, user.canTechInspect]);

  useEffect(() => {
    onSubTabChange?.(subTab);
  }, [subTab, onSubTabChange]);
  const canImport = Boolean(user.isAdmin || user.canTechInspect || user.canInspect);
  const jsonImportRef = useRef<HTMLInputElement>(null);

  const [directives, setDirectives] = useState<DirectiveRecord[]>([]);
  const [plans, setPlans] = useState<InspectionPlan[]>([]);
  const [inspections, setInspections] = useState<InspectionEvaluation[]>([]);
  const [savedReports, setSavedReports] = useState<InspectionMonthlyReport[]>([]);
  const [selfEvaluations, setSelfEvaluations] = useState<ManagementSelfEvaluation[]>([]);
  const [inspectionRequests, setInspectionRequests] = useState<InspectionRequest[]>([]);
  const [staffSelfInspections, setStaffSelfInspections] = useState<StaffMonthlySelfInspection[]>([]);
  const [requestsIsReviewer, setRequestsIsReviewer] = useState<boolean>(canImport);

  // ---------------- SUBTAB 1: DIRECTIVES ----------------
  const initialDirTpl = useMemo(
    () => buildDirectiveTemplate('TECH', orgInfo, staffList),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const [dirId, setDirId] = useState('');
  const [dirType, setDirType] = useState<'TECH' | 'INSPECT'>('TECH');
  const [dirDocNum, setDirDocNum] = useState(initialDirTpl.docNumber);
  const [dirTitle, setDirTitle] = useState(initialDirTpl.title);
  const [dirIntro, setDirIntro] = useState(initialDirTpl.intro);
  const [dirRefLines, setDirRefLines] = useState(initialDirTpl.refLines);
  const [dirSections, setDirSections] = useState<DirectiveSection[]>(initialDirTpl.sections);
  const [dirDuties, setDirDuties] = useState(initialDirTpl.duties);
  const [dirClosing, setDirClosing] = useState(initialDirTpl.closing);
  const [dirCopyTo, setDirCopyTo] = useState(initialDirTpl.copyToLines);
  const [dirLunarDate, setDirLunarDate] = useState(initialDirTpl.signLunar);
  const [dirSignDate, setDirSignDate] = useState(initialDirTpl.signSolar);
  const [dirRefDate, setDirRefDate] = useState(getTodayYMDLocal);
  const [dirSignTitle, setDirSignTitle] = useState(initialDirTpl.signTitle);
  const [dirSaving, setDirSaving] = useState(false);
  const dirPreviewRef = useRef<HTMLDivElement>(null);

  // ---------------- SUBTAB 2: PLANS ----------------
  const [planFilterMonth, setPlanFilterMonth] = useState(String(new Date().getMonth() + 1));
  const [planFilterYear, setPlanFilterYear] = useState(String(new Date().getFullYear()));
  const [planId, setPlanId] = useState('');
  const [planTeacher, setPlanTeacher] = useState('');
  const [planGender, setPlanGender] = useState('');
  const [planClass, setPlanClass] = useState('');
  const [planSubject, setPlanSubject] = useState('');
  const [planWeek, setPlanWeek] = useState('1');
  const [planDate, setPlanDate] = useState(getTodayYMDLocal);
  const [planTime, setPlanTime] = useState('08:00 - 09:00');
  const [planGroup, setPlanGroup] = useState('ក្រុមទី ១');
  const [planInspectors, setPlanInspectors] = useState<string[]>(() =>
    user.nameKh ? [user.nameKh] : []
  );
  const [planNote, setPlanNote] = useState('');
  const [planApprHeader, setPlanApprHeader] = useState('បានឃើញ និងឯកភាព');
  const [planApprRefDate, setPlanApprRefDate] = useState(getTodayYMDLocal);
  const [planApprLunar, setPlanApprLunar] = useState(
    () => getKhmerFormattedDates(new Date(), orgInfo.placeShort).lunarLine
  );
  const [planApprSolar, setPlanApprSolar] = useState(
    () => getKhmerFormattedDates(new Date(), orgInfo.placeShort).solarLine
  );
  const [planApprTitle, setPlanApprTitle] = useState('នាយកសាលា');
  const [planSaving, setPlanSaving] = useState(false);
  const planPreviewRef = useRef<HTMLDivElement>(null);

  // ---------------- SUBTAB 3: 89-INDICATOR TOOL ----------------
  const [evalId, setEvalId] = useState('');
  const [selectedPlanKey, setSelectedPlanKey] = useState('');
  const [evalDate, setEvalDate] = useState(getTodayYMDLocal);
  const [evalDuration, setEvalDuration] = useState('៥០ នាទី');
  const [evalStart, setEvalStart] = useState('08:00');
  const [evalEnd, setEvalEnd] = useState('08:50');
  const [evalTeacher, setEvalTeacher] = useState('');
  const [evalIsHomeroom, setEvalIsHomeroom] = useState(true);
  const [evalGender, setEvalGender] = useState('');
  const [evalExperience, setEvalExperience] = useState('');
  const [evalPhone, setEvalPhone] = useState('');
  const [evalClass, setEvalClass] = useState('');
  const [evalTotalStu, setEvalTotalStu] = useState('');
  const [evalFemStu, setEvalFemStu] = useState('');
  const [evalAbsStu, setEvalAbsStu] = useState('');
  const [evalAbsFem, setEvalAbsFem] = useState('');
  const [evalSubject, setEvalSubject] = useState('');
  const [evalChapter, setEvalChapter] = useState('');
  const [evalLessonNum, setEvalLessonNum] = useState('');
  const [evalLessonTitle, setEvalLessonTitle] = useState('');
  const [evalGroup, setEvalGroup] = useState('ក្រុមទី ១');
  const [evalInspector, setEvalInspector] = useState(user.nameKh);
  const [evalRecs, setEvalRecs] = useState('');
  const [evalTeacherComment, setEvalTeacherComment] = useState('');
  const [sectionComments, setSectionComments] = useState<Record<string, string>>({});
  const [scoresMap, setScoresMap] = useState<
    Record<string, { score: 'GOOD' | 'IMPROVE'; comment: string }>
  >(createDefaultScoresMap);
  const [evalSaving, setEvalSaving] = useState(false);
  const [evalPrintRec, setEvalPrintRec] = useState<InspectionEvaluation | null>(null);
  const evalPrintModalRef = useRef<HTMLDivElement>(null);
  const evalHistoryRef = useRef<HTMLDivElement>(null);

  // ---------------- SUBTAB 4: MONTHLY REPORT ----------------
  const [reportMonth, setReportMonth] = useState(String(new Date().getMonth() + 1));
  const [reportYear, setReportYear] = useState(String(new Date().getFullYear()));
  const [reportTeacherFilter, setReportTeacherFilter] = useState<string>('ALL');
  const defaultDtFmt = useMemo(
    () => getKhmerFormattedDates(new Date(), orgInfo.placeShort),
    [orgInfo.placeShort]
  );
  const [repS1Imp, setRepS1Imp] = useState('');
  const [repS1Good, setRepS1Good] = useState('');
  const [repS2Imp, setRepS2Imp] = useState('');
  const [repS2Good, setRepS2Good] = useState('');
  const [repS3Imp, setRepS3Imp] = useState('');
  const [repS3Good, setRepS3Good] = useState('');
  const [repPriorityRecs, setRepPriorityRecs] = useState('');
  const [repRefDate, setRepRefDate] = useState(getTodayYMDLocal);
  const [repLunarDate, setRepLunarDate] = useState(defaultDtFmt.lunarLine);
  const [repSignDate, setRepSignDate] = useState(defaultDtFmt.solarLine);
  const [repChairTitle, setRepChairTitle] = useState('ប្រធានក្រុមអធិការកិច្ច');
  const [repSaving, setRepSaving] = useState(false);
  const reportPdfRef = useRef<HTMLDivElement>(null);

  const loadData = useCallback(async () => {
    const [res, reqRes, staffSelfRes] = await Promise.all([
      apiGet<{
        success: boolean;
        directives: DirectiveRecord[];
        plans: InspectionPlan[];
        inspections: InspectionEvaluation[];
        reports?: InspectionMonthlyReport[];
        selfEvaluations?: ManagementSelfEvaluation[];
      }>('/api/tech-inspect'),
      apiGet<{
        success: boolean;
        isReviewer?: boolean;
        items?: InspectionRequest[];
      }>('/api/tech-inspect/requests').catch(
        () => ({ success: false, isReviewer: undefined, items: [] as InspectionRequest[] })
      ),
      apiGet<{
        success: boolean;
        isReviewer?: boolean;
        items?: StaffMonthlySelfInspection[];
      }>('/api/tech-inspect/staff-self-inspections').catch(
        () => ({ success: false, isReviewer: undefined, items: [] as StaffMonthlySelfInspection[] })
      ),
    ]);
    if (res.success) {
      setDirectives(res.directives || []);
      setPlans(res.plans || []);
      setInspections(res.inspections || []);
      setSavedReports(res.reports || []);
      setSelfEvaluations(res.selfEvaluations || []);
    }
    if (reqRes?.success) {
      setInspectionRequests(Array.isArray(reqRes.items) ? reqRes.items : []);
      if (typeof reqRes.isReviewer === 'boolean') setRequestsIsReviewer(reqRes.isReviewer);
    }
    if (staffSelfRes?.success) {
      setStaffSelfInspections(Array.isArray(staffSelfRes.items) ? staffSelfRes.items : []);
      if (typeof staffSelfRes.isReviewer === 'boolean') setRequestsIsReviewer(staffSelfRes.isReviewer);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Populate initial directive staff list once staffList arrives if sections are empty
  useEffect(() => {
    if (staffList.length > 0 && dirSections.every((s) => s.members.length === 0) && !dirId) {
      const tpl = buildDirectiveTemplate(dirType, orgInfo, staffList);
      setDirSections(tpl.sections);
    }
  }, [staffList, dirSections, dirId, dirType, orgInfo]);

  // ---------------- DIRECTIVE HANDLERS ----------------
  const applyDirectiveTemplate = (targetType: 'TECH' | 'INSPECT', keepId: boolean) => {
    if (!keepId) setDirId('');
    setDirType(targetType);
    const tpl = buildDirectiveTemplate(targetType, orgInfo, staffList);
    setDirDocNum(tpl.docNumber);
    setDirTitle(tpl.title);
    setDirIntro(tpl.intro);
    setDirRefLines(tpl.refLines);
    setDirSections(tpl.sections);
    setDirDuties(tpl.duties);
    setDirClosing(tpl.closing);
    setDirCopyTo(tpl.copyToLines);
    setDirLunarDate(tpl.signLunar);
    setDirSignDate(tpl.signSolar);
    setDirSignTitle(tpl.signTitle);
  };

  const handleEditDirective = (d: DirectiveRecord) => {
    setDirId(d.id);
    setDirType(d.type || (/ICT|បច្ចេកទេសមុខវិជ្ជា/.test(d.title || '') ? 'TECH' : 'INSPECT'));
    setDirDocNum(d.docNumber || '');
    setDirTitle(d.title || 'លិខិតបង្គាប់ការ');
    setDirIntro(d.intro || '');
    setDirRefLines(d.refLines || '');
    setDirSections(
      (d.sections || []).map((s) => ({
        sectionTitle: s.sectionTitle,
        members: (s.members || []).map((m) => ({ ...m })),
      }))
    );
    setDirDuties(d.duties || '');
    setDirClosing(d.closing || '');
    setDirCopyTo(
      d.copyToLines ||
        `-ការិ-អយក ${orgInfo.district || 'ស្រុក'}\n-សាមីខ្លួនទុកជាឯកសារ\n-ឯកសារកាលប្បវត្តិ`
    );
    setDirLunarDate(d.signLunar || '');
    setDirSignDate(d.signSolar || '');
    setDirSignTitle(d.signTitle || 'នាយកសាលា');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveDirective = async () => {
    setDirSaving(true);
    try {
      const nowY = new Date().getFullYear();
      const res = await apiPost<{ success: boolean; message: string; directive?: DirectiveRecord }>(
        '/api/tech-inspect/directives',
        {
          id: dirId || undefined,
          type: dirType,
          docNumber: dirDocNum.trim(),
          academicYear: `${nowY - 1}-${nowY}`,
          title:
            dirTitle.trim() ||
            (dirType === 'TECH'
              ? 'លិខិតបង្គាប់ការ ក្រុមបច្ចេកទេស & ICT'
              : 'លិខិតបង្គាប់ការ ក្រុមការងារអធិការកិច្ច'),
          refLines: dirRefLines,
          intro: dirIntro,
          sections: dirSections,
          duties: dirDuties,
          closing: dirClosing,
          copyToLines: dirCopyTo,
          signLunar: dirLunarDate,
          signSolar: dirSignDate,
          signTitle: dirSignTitle,
          signName: user.nameKh,
        }
      );
      if (res.success) {
        if (res.directive?.id) setDirId(res.directive.id);
        notify(res.message, 'success');
        loadData();
      }
    } finally {
      setDirSaving(false);
    }
  };

  const handleDeleteDirective = async (id: string) => {
    if (!(await confirmAction('តើអ្នកពិតជាចង់លុបលិខិតបង្គាប់ការនេះមែនទេ?'))) return;
    const res = await apiDelete<{ success: boolean; message: string }>(
      `/api/tech-inspect/directives/${id}`
    );
    if (res.success) {
      if (dirId === id) applyDirectiveTemplate(dirType, false);
      notify(res.message, 'info');
      loadData();
    }
  };

  const addDirSection = () => {
    setDirSections((prev) => [
      ...prev,
      {
        sectionTitle: 'ផ្នែកថ្មី',
        members: [
          {
            title: 'លោក',
            name: '',
            position: 'គ្រូបង្រៀន',
            subject1: '',
            subject2: '',
            role: 'សមាជិក',
            classCharge: '',
          },
        ],
      },
    ]);
  };

  const removeDirSection = (sIdx: number) => {
    setDirSections((prev) => prev.filter((_, idx) => idx !== sIdx));
  };

  const addDirMember = (sIdx: number) => {
    setDirSections((prev) =>
      prev.map((sec, idx) =>
        idx === sIdx
          ? {
              ...sec,
              members: [
                ...sec.members,
                {
                  title: 'លោក',
                  name: '',
                  position: 'គ្រូបង្រៀន',
                  subject1: '',
                  subject2: '',
                  role: 'សមាជិក',
                  classCharge: '',
                },
              ],
            }
          : sec
      )
    );
  };

  const removeDirMember = (sIdx: number, mIdx: number) => {
    setDirSections((prev) =>
      prev.map((sec, idx) =>
        idx === sIdx ? { ...sec, members: sec.members.filter((_, mi) => mi !== mIdx) } : sec
      )
    );
  };

  const updateDirMember = (
    sIdx: number,
    mIdx: number,
    field: keyof DirectiveMember,
    val: string
  ) => {
    setDirSections((prev) =>
      prev.map((sec, idx) =>
        idx === sIdx
          ? {
              ...sec,
              members: sec.members.map((m, mi) => (mi === mIdx ? { ...m, [field]: val } : m)),
            }
          : sec
      )
    );
  };

  const pickStaffForDirMember = (sIdx: number, mIdx: number, empName: string) => {
    const emp = staffList.find((e) => e.nameKh === empName);
    if (!emp) return;
    setDirSections((prev) =>
      prev.map((sec, idx) =>
        idx === sIdx
          ? {
              ...sec,
              members: sec.members.map((m, mi) =>
                mi === mIdx
                  ? {
                      ...m,
                      title: isFemStr(emp.gender) ? 'លោកស្រី' : 'លោក',
                      name: emp.nameKh,
                      position: emp.duty || emp.level || 'គ្រូបង្រៀន',
                      subject1: emp.subject || '',
                      classCharge: emp.homeroomClass || m.classCharge,
                    }
                  : m
              ),
            }
          : sec
      )
    );
  };

  // ---------------- PLAN HANDLERS ----------------
  const filteredPlans = useMemo(() => {
    return plans.filter((p) => {
      if (planFilterYear && String(p.year) !== planFilterYear) return false;
      if (planFilterMonth !== 'ALL' && String(p.month) !== planFilterMonth) return false;
      return true;
    });
  }, [plans, planFilterMonth, planFilterYear]);

  const onPlanTeacherSelect = (name: string) => {
    setPlanTeacher(name);
    const emp = staffList.find((e) => e.nameKh === name);
    if (emp) {
      setPlanGender(emp.gender || '');
      if (emp.subject) setPlanSubject(emp.subject);
      if (emp.homeroomClass && !planClass) setPlanClass(emp.homeroomClass);
    }
  };

  const resetPlanForm = () => {
    setPlanId('');
    setPlanTeacher('');
    setPlanGender('');
    setPlanClass('');
    setPlanSubject('');
    setPlanWeek('1');
    setPlanDate(getTodayYMDLocal());
    setPlanTime('08:00 - 09:00');
    setPlanGroup('ក្រុមទី ១');
    setPlanInspectors(user.nameKh ? [user.nameKh] : []);
    setPlanNote('');
  };

  const handleEditPlan = (p: InspectionPlan) => {
    setPlanId(p.id);
    setPlanTeacher(p.teacherName || '');
    setPlanGender(p.gender || '');
    setPlanClass(p.gradeClass || '');
    setPlanSubject(p.subject || '');
    setPlanWeek(String(p.weekNum || 1));
    setPlanDate(p.date || getTodayYMDLocal());
    setPlanTime(p.timeSlot || '');
    setPlanGroup(p.inspectGroup || '');
    setPlanInspectors(
      Array.isArray(p.inspectors) && p.inspectors.length
        ? p.inspectors
        : user.nameKh
        ? [user.nameKh]
        : []
    );
    setPlanNote(p.note || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planTeacher.trim()) {
      notify('សូមជ្រើសរើសគ្រូបង្រៀន!', 'warning');
      return;
    }
    setPlanSaving(true);
    try {
      const dateObj = new Date(`${planDate}T12:00:00`);
      const targetMonth =
        planFilterMonth !== 'ALL'
          ? parseInt(planFilterMonth, 10)
          : dateObj.getMonth() + 1;
      const targetYear =
        parseInt(planFilterYear, 10) || dateObj.getFullYear();

      const res = await apiPost<{ success: boolean; message: string }>(
        '/api/tech-inspect/plans',
        {
          id: planId || undefined,
          month: targetMonth,
          year: targetYear,
          weekNum: parseInt(planWeek, 10) || 1,
          date: planDate,
          teacherName: planTeacher.trim(),
          gender: planGender.trim() || 'ប្រុស',
          gradeClass: planClass.trim(),
          subject: planSubject.trim(),
          inspectGroup: planGroup.trim(),
          inspectors: planInspectors.length ? planInspectors : [user.nameKh],
          timeSlot: planTime.trim(),
          note: planNote.trim(),
        }
      );
      if (res.success) {
        notify(res.message, 'success');
        resetPlanForm();
        loadData();
      }
    } finally {
      setPlanSaving(false);
    }
  };

  const handleDeletePlan = async (id: string) => {
    if (!(await confirmAction('តើអ្នកពិតជាចង់លុបផែនការអធិការកិច្ចនេះមែនទេ?'))) return;
    const res = await apiDelete<{ success: boolean; message: string }>(
      `/api/tech-inspect/plans/${id}`
    );
    if (res.success) {
      if (planId === id) resetPlanForm();
      notify(res.message, 'info');
      loadData();
    }
  };

  // ---------------- 89/81-INDICATOR TOOL HANDLERS ----------------
  const evalActiveSections = useMemo(
    () => getSectionsForTeacher(evalIsHomeroom),
    [evalIsHomeroom]
  );
  const evalMaxScore = evalIsHomeroom ? TI_89_TOTAL_SCORE : TI_89_NON_HOMEROOM_MAX_SCORE;

  const totalEvalScore = useMemo(() => {
    let sum = 0;
    evalActiveSections.forEach((sec) => {
      sec.items.forEach((_, idx) => {
        if ((scoresMap[`${sec.sec}-${idx}`]?.score || 'GOOD') === 'GOOD') sum += 1;
      });
    });
    return sum;
  }, [evalActiveSections, scoresMap]);

  const onToolPlanSelect = (pId: string) => {
    setSelectedPlanKey(pId);
    const plan = plans.find((p) => p.id === pId);
    if (!plan) return;
    setEvalTeacher(plan.teacherName || '');
    const emp = staffList.find((e) => e.nameKh === plan.teacherName);
    setEvalIsHomeroom(emp ? isHomeroomTeacherFromEmp(emp) : true);
    setEvalGender(plan.gender || emp?.gender || '');
    setEvalPhone(emp?.phone || '');
    setEvalClass(plan.gradeClass || '');
    setEvalSubject(plan.subject || emp?.subject || '');
    if (plan.date) setEvalDate(plan.date);
    setEvalGroup(plan.inspectGroup || '');
  };

  const onToolTeacherSelect = (name: string) => {
    setEvalTeacher(name);
    const emp = staffList.find((e) => e.nameKh === name);
    if (emp) {
      setEvalIsHomeroom(isHomeroomTeacherFromEmp(emp));
      setEvalGender(emp.gender || '');
      setEvalPhone(emp.phone || '');
      if (emp.subject && !evalSubject) setEvalSubject(emp.subject);
      if (emp.homeroomClass && !evalClass) setEvalClass(emp.homeroomClass);
    } else {
      setEvalIsHomeroom(true);
    }
  };

  const resetToolForm = () => {
    setEvalId('');
    setSelectedPlanKey('');
    setEvalDate(getTodayYMDLocal());
    setEvalDuration('៥០ នាទី');
    setEvalStart('08:00');
    setEvalEnd('08:50');
    setEvalTeacher('');
    setEvalIsHomeroom(true);
    setEvalGender('');
    setEvalExperience('');
    setEvalPhone('');
    setEvalClass('');
    setEvalTotalStu('');
    setEvalFemStu('');
    setEvalAbsStu('');
    setEvalAbsFem('');
    setEvalSubject('');
    setEvalChapter('');
    setEvalLessonNum('');
    setEvalLessonTitle('');
    setEvalGroup('ក្រុមទី ១');
    setEvalInspector(user.nameKh);
    setEvalRecs('');
    setEvalTeacherComment('');
    setSectionComments({});
    setScoresMap(createDefaultScoresMap());
  };

  const handleEditEvaluation = (it: InspectionEvaluation) => {
    setEvalId(it.id);
    setSelectedPlanKey('');
    setEvalDate(it.date || getTodayYMDLocal());
    setEvalDuration(it.duration || '៥០ នាទី');
    setEvalStart(it.startTime || '08:00');
    setEvalEnd(it.endTime || '08:50');
    setEvalClass(it.gradeClass || '');
    setEvalTotalStu(it.totalStudents !== undefined ? String(it.totalStudents) : '');
    setEvalFemStu(it.femaleStudents !== undefined ? String(it.femaleStudents) : '');
    setEvalAbsStu(it.absentStudents !== undefined ? String(it.absentStudents) : '');
    setEvalAbsFem(it.absentFemale !== undefined ? String(it.absentFemale) : '');
    setEvalSubject(it.subject || '');
    setEvalChapter(it.chapter || '');
    setEvalLessonNum(it.lessonNum || '');
    setEvalLessonTitle(it.lessonTitle || '');
    setEvalTeacher(it.teacherName || '');
    setEvalIsHomeroom(
      it.isHomeroomTeacher !== false && getEvalMaxScore(it) !== TI_89_NON_HOMEROOM_MAX_SCORE
    );
    setEvalGender(it.gender || '');
    setEvalExperience(it.teachingExperience || '');
    setEvalPhone(it.phone || '');
    setEvalGroup(it.inspectGroup || '');
    setEvalInspector(it.inspectorName || user.nameKh);
    setEvalRecs(it.recommendations || '');
    setEvalTeacherComment(it.teacherComment || '');

    const freshMap = createDefaultScoresMap();
    const freshSecComments: Record<string, string> = { ...(it.sectionComments || {}) };
    (it.indicators || []).forEach((ind) => {
      const k = `${ind.section}-${ind.index}`;
      if (freshMap[k]) {
        freshMap[k] = {
          score: ind.score === 'IMPROVE' ? 'IMPROVE' : 'GOOD',
          comment: ind.comment || '',
        };
      }
      if (ind.comment?.trim()) {
        const sKey = getSectionCommentKey(ind.section, ind.step);
        if (!freshSecComments[sKey]) freshSecComments[sKey] = ind.comment.trim();
      }
    });
    setSectionComments(freshSecComments);
    setScoresMap(freshMap);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const buildCurrentEvaluationSnapshot = (): InspectionEvaluation => {
    const indicators: InspectionIndicatorScore[] = [];
    evalActiveSections.forEach((sec) => {
      if (sec.sec === 7 && sec.steps) {
        let runningIdx = 0;
        sec.steps.forEach((st) => {
          st.items.forEach((lbl) => {
            const idx = runningIdx++;
            const stVal = scoresMap[`7-${idx}`] || { score: 'GOOD', comment: '' };
            const sKey = getSectionCommentKey(7, st.stepNum);
            indicators.push({
              section: 7,
              step: st.stepNum,
              index: idx,
              label: lbl,
              score: stVal.score,
              comment: stVal.comment || sectionComments[sKey] || '',
            });
          });
        });
      } else {
        const sKey = getSectionCommentKey(sec.sec);
        sec.items.forEach((lbl, idx) => {
          const stVal = scoresMap[`${sec.sec}-${idx}`] || { score: 'GOOD', comment: '' };
          indicators.push({
            section: sec.sec,
            index: idx,
            label: lbl,
            score: stVal.score,
            comment: stVal.comment || sectionComments[sKey] || '',
          });
        });
      }
    });
    return {
      id: evalId || 'PREVIEW',
      date: evalDate,
      duration: evalDuration || '៥០ នាទី',
      startTime: evalStart,
      endTime: evalEnd,
      gradeClass: evalClass,
      totalStudents: Number(evalTotalStu) || 0,
      femaleStudents: Number(evalFemStu) || 0,
      absentStudents: Number(evalAbsStu) || 0,
      absentFemale: Number(evalAbsFem) || 0,
      subject: evalSubject,
      chapter: evalChapter,
      lessonNum: evalLessonNum,
      lessonTitle: evalLessonTitle,
      teacherName: evalTeacher,
      isHomeroomTeacher: evalIsHomeroom,
      gender: evalGender,
      phone: evalPhone,
      teachingExperience: evalExperience,
      inspectorName: evalInspector || user.nameKh,
      inspectGroup: evalGroup,
      indicators,
      sectionComments,
      totalScore: totalEvalScore,
      maxScore: evalMaxScore,
      recommendations: evalRecs,
      teacherComment: evalTeacherComment,
    };
  };

  const handleSaveEvaluation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evalTeacher.trim()) {
      notify('សូមជ្រើសរើសឈ្មោះគ្រូបង្រៀន!', 'warning');
      return;
    }
    setEvalSaving(true);
    try {
      const snap = buildCurrentEvaluationSnapshot();
      const res = await apiPost<{
        success: boolean;
        message: string;
        inspection?: InspectionEvaluation;
      }>('/api/tech-inspect/evaluations', {
        ...snap,
        id: evalId || undefined,
      });
      if (res.success) {
        if (res.inspection?.id) setEvalId(res.inspection.id);
        notify(res.message, 'success');
        loadData();
      }
    } finally {
      setEvalSaving(false);
    }
  };

  const handleDeleteEvaluation = async (id: string) => {
    if (!(await confirmAction('តើអ្នកពិតជាចង់លុបកំណត់ត្រាអធិការកិច្ចនេះមែនទេ?'))) return;
    const res = await apiDelete<{ success: boolean; message: string }>(
      `/api/tech-inspect/evaluations/${id}`
    );
    if (res.success) {
      if (evalId === id) resetToolForm();
      notify(res.message, 'info');
      loadData();
    }
  };

  // ---------------- MONTHLY REPORT HANDLERS + v6 #6 TEACHER FILTER ----------------
  const teacherOptionsFromPlansAndIndicators = useMemo(() => {
    const set = new Set<string>();
    plans.forEach((p) => {
      if (p.teacherName?.trim()) set.add(p.teacherName.trim());
    });
    inspections.forEach((i) => {
      if (i.teacherName?.trim()) set.add(i.teacherName.trim());
    });
    return Array.from(set).sort();
  }, [plans, inspections]);

  const filteredReportInspections = useMemo(() => {
    return inspections.filter((ins) => {
      if (reportTeacherFilter !== 'ALL' && ins.teacherName !== reportTeacherFilter) return false;
      if (ins.date) {
        const [y, m] = ins.date.split('-').map((x) => parseInt(x, 10));
        if (reportYear && y !== parseInt(reportYear, 10)) return false;
        if (reportMonth !== 'ALL' && m !== parseInt(reportMonth, 10)) return false;
      }
      return true;
    });
  }, [inspections, reportTeacherFilter, reportMonth, reportYear]);

  const filteredReportPlans = useMemo(() => {
    return plans.filter((p) => {
      if (reportTeacherFilter !== 'ALL' && p.teacherName !== reportTeacherFilter) return false;
      if (reportYear && p.year !== parseInt(reportYear, 10)) return false;
      if (reportMonth !== 'ALL' && p.month !== parseInt(reportMonth, 10)) return false;
      return true;
    });
  }, [plans, reportTeacherFilter, reportMonth, reportYear]);

  const applyAutoSummary = useCallback(
    (list: InspectionEvaluation[]) => {
      const auto = computeAutoSummaryFromEvaluations(list);
      setRepS1Imp(auto.sec1Improve);
      setRepS1Good(auto.sec1Good);
      setRepS2Imp(auto.sec2Improve);
      setRepS2Good(auto.sec2Good);
      setRepS3Imp(auto.sec3Improve);
      setRepS3Good(auto.sec3Good);
      setRepPriorityRecs(auto.priorityRecs);
    },
    []
  );

  // Sync monthly report fields when filters or savedReports/inspections change
  useEffect(() => {
    const saved =
      reportTeacherFilter === 'ALL'
        ? savedReports.find(
            (r) => r.month === reportMonth && String(r.year) === String(reportYear)
          )
        : undefined;

    if (saved) {
      setRepS1Imp(saved.sec1Improve || '');
      setRepS1Good(saved.sec1Good || '');
      setRepS2Imp(saved.sec2Improve || '');
      setRepS2Good(saved.sec2Good || '');
      setRepS3Imp(saved.sec3Improve || '');
      setRepS3Good(saved.sec3Good || '');
      setRepPriorityRecs(saved.priorityRecs || '');
      setRepLunarDate(saved.lunarDate || defaultDtFmt.lunarLine);
      setRepSignDate(saved.signDate || defaultDtFmt.solarLine);
      setRepChairTitle(saved.chairTitle || 'ប្រធានក្រុមអធិការកិច្ច');
    } else {
      applyAutoSummary(filteredReportInspections);
      setRepLunarDate((prev) => prev || defaultDtFmt.lunarLine);
      setRepSignDate((prev) => prev || defaultDtFmt.solarLine);
    }
  }, [
    reportMonth,
    reportYear,
    reportTeacherFilter,
    savedReports,
    filteredReportInspections,
    applyAutoSummary,
    defaultDtFmt,
  ]);

  const handleSaveMonthlyReport = async () => {
    setRepSaving(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message: string;
        report?: InspectionMonthlyReport;
      }>('/api/tech-inspect/reports', {
        month: reportMonth,
        year: reportYear,
        sec1Improve: repS1Imp,
        sec1Good: repS1Good,
        sec2Improve: repS2Imp,
        sec2Good: repS2Good,
        sec3Improve: repS3Imp,
        sec3Good: repS3Good,
        priorityRecs: repPriorityRecs,
        lunarDate: repLunarDate,
        signDate: repSignDate,
        chairTitle: repChairTitle,
      });
      if (res.success) {
        notify(res.message, 'success');
        loadData();
      }
    } finally {
      setRepSaving(false);
    }
  };

  const reportStats = useMemo(() => {
    const uniqueTeachers = new Map<string, string>();
    filteredReportInspections.forEach((it) => {
      if (it.teacherName && !uniqueTeachers.has(it.teacherName)) {
        uniqueTeachers.set(it.teacherName, it.gender);
      }
    });
    let femCount = 0;
    uniqueTeachers.forEach((gender) => {
      if (isFemStr(gender)) femCount++;
    });
    return {
      totalVisits: filteredReportInspections.length,
      uniqueCount: uniqueTeachers.size,
      femCount,
    };
  }, [filteredReportInspections]);

  const parentOrgLine = useMemo(() => getParentOrgWithDistrict(orgInfo), [orgInfo]);

  const handleImportPlansExcel = async (file: File) => {
    try {
      const rows = await readExcelFileToObjects(file);
      if (!rows.length) {
        notify('ឯកសារ Excel មិនមានទិន្នន័យផែនការទេ!', 'warning');
        return;
      }
      const confirmed = await confirmReplaceOnImport(confirmAction, 'ផែនការអធិការកិច្ច');
      if (!confirmed) return;
      const res = await apiPost<{ success: boolean; message: string }>('/api/tech-inspect/import', {
        isAdmin: user.isAdmin,
        canTechInspect: user.canTechInspect,
        canInspect: user.canInspect,
        kind: 'plans',
        mode: 'replace',
        rows,
      });
      if (res.success) {
        notify(res.message, 'success');
        loadData();
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចអានឯកសារ Excel បានទេ!', 'error');
    }
  };

  const handleImportEvaluationsExcel = async (file: File) => {
    try {
      const rows = await readExcelFileToObjects(file);
      if (!rows.length) {
        notify('ឯកសារ Excel មិនមានទិន្នន័យអធិការកិច្ចទេ!', 'warning');
        return;
      }
      const confirmed = await confirmReplaceOnImport(confirmAction, 'លទ្ធផលអធិការកិច្ច ៨៩ សូចនាករ');
      if (!confirmed) return;
      const res = await apiPost<{ success: boolean; message: string }>('/api/tech-inspect/import', {
        isAdmin: user.isAdmin,
        canTechInspect: user.canTechInspect,
        canInspect: user.canInspect,
        kind: 'evaluations',
        mode: 'replace',
        rows,
      });
      if (res.success) {
        notify(res.message, 'success');
        loadData();
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចអានឯកសារ Excel បានទេ!', 'error');
    }
  };

  const handleImportDirectiveExcel = async (file: File) => {
    try {
      const rows = await readExcelFileToObjects(file);
      if (!rows.length) {
        notify('ឯកសារ Excel មិនមានទិន្នន័យសមាសភាពលិខិតបង្គាប់ការទេ!', 'warning');
        return;
      }
      const confirmed = await confirmReplaceOnImport(confirmAction, 'សមាសភាពលិខិតបង្គាប់ការ');
      if (!confirmed) return;
      const pick = (r: Record<string, string>, keys: string[]) => {
        for (const k of keys) {
          if (r[k] !== undefined && String(r[k]).trim() !== '') return String(r[k]).trim();
        }
        return '';
      };
      const sectionOrder: string[] = [];
      const sectionMap = new Map<string, DirectiveMember[]>();
      let memberCount = 0;

      rows.forEach((raw) => {
        const name = pick(raw, ['ឈ្មោះ', 'name', 'គោត្តនាម-នាម']);
        if (!name) return;
        const secName = pick(raw, ['ផ្នែក', 'section', 'sectionTitle', 'ក្រុម']) || 'សមាសភាពក្រុមការងារ';
        if (!sectionMap.has(secName)) {
          sectionMap.set(secName, []);
          sectionOrder.push(secName);
        }
        sectionMap.get(secName)!.push({
          title: pick(raw, ['គោរមងារ', 'title']) || 'លោក',
          name,
          position: pick(raw, ['តួនាទី', 'position']) || 'គ្រូបង្រៀន',
          subject1: pick(raw, ['មុខវិជ្ជា១', 'មុខវិជ្ជា ១', 'មុខវិជ្ជា', 'subject1']),
          subject2: pick(raw, ['មុខវិជ្ជា២', 'មុខវិជ្ជា ២', 'subject2']),
          role: pick(raw, ['ភារកិច្ច', 'មុខងារក្នុងក្រុម', 'role']) || 'សមាជិក',
          classCharge: pick(raw, ['ទទួលបន្ទុកថ្នាក់', 'បន្ទុកថ្នាក់', 'classCharge']),
        });
        memberCount++;
      });

      if (memberCount === 0) {
        notify('រកមិនឃើញជួរឈ្មោះសមាជិក (កូឡោន «ឈ្មោះ») ក្នុងឯកសារ Excel ទេ!', 'warning');
        return;
      }

      setDirSections(sectionOrder.map((secTitle) => ({ sectionTitle: secTitle, members: sectionMap.get(secTitle) || [] })));
      notify(`បាននាំចូលសមាសភាពចំនួន ${toKhmerNum(memberCount)} នាក់ (${toKhmerNum(sectionOrder.length)} ផ្នែក) ពី Excel រួចរាល់! សូមចុចរក្សាទុក។`, 'success');
    } catch (err: any) {
      notify(err?.message || 'មិនអាចអានឯកសារ Excel បានទេ!', 'error');
    }
  };

  const handleExportSingleToolExcel = () => {
    const snap = buildCurrentEvaluationSnapshot();
    const rows = TI_89_SECTIONS.flatMap((sec) => {
      if (sec.sec === 7 && sec.steps) {
        let rIdx = 0;
        return sec.steps.flatMap((st) =>
          st.items.map((lbl, i) => {
            const globalIdx = rIdx++;
            const m = (snap.indicators || []).find((x) => x.section === 7 && x.index === globalIdx);
            const cKey = getSectionCommentKey(7, st.stepNum);
            return {
              ផ្នែក: `${sec.title} (${st.title})`,
              សូចនាករ: `${i + 1}. ${lbl}`,
              លទ្ធផល: m?.score === 'IMPROVE' ? 'កែលម្អ' : 'ល្អ',
              យោបល់: snap.sectionComments?.[cKey] || m?.comment || '',
            };
          })
        );
      }
      const cKey = getSectionCommentKey(sec.sec);
      return sec.items.map((lbl, idx) => {
        const m = (snap.indicators || []).find((x) => x.section === sec.sec && x.index === idx);
        return {
          ផ្នែក: sec.title,
          សូចនាករ: `${idx + 1}. ${lbl}`,
          លទ្ធផល: m?.score === 'IMPROVE' ? 'កែលម្អ' : 'ល្អ',
          យោបល់: snap.sectionComments?.[cKey] || m?.comment || '',
        };
      });
    });
    exportObjectsToExcel(
      rows,
      'Evaluation89',
      `ឧបករណ៍អធិការកិច្ច_${evalTeacher || 'Template'}_${evalDate || getTodayYMDLocal()}.xlsx`
    );
  };

  const handleImportSingleToolExcel = async (file: File) => {
    try {
      const rows = await readExcelFileToObjects(file);
      if (!rows.length) {
        notify('ឯកសារ Excel មិនមានទិន្នន័យសូចនាករទេ!', 'warning');
        return;
      }
      const confirmed = await confirmReplaceOnImport(confirmAction, 'ឧបករណ៍អធិការកិច្ច ៨៩ សូចនាករ');
      if (!confirmed) return;
      const nextScores = createDefaultScoresMap();
      const nextComments: Record<string, string> = {};

      const orderedSlots: { key: string; secKey: string; secNum: number; label: string }[] = [];
      TI_89_SECTIONS.forEach((sec) => {
        if (sec.sec === 7 && sec.steps) {
          let rIdx = 0;
          sec.steps.forEach((st) => {
            const secKey = getSectionCommentKey(7, st.stepNum);
            st.items.forEach((lbl) => {
              orderedSlots.push({ key: `7-${rIdx++}`, secKey, secNum: 7, label: lbl });
            });
          });
        } else {
          const secKey = getSectionCommentKey(sec.sec);
          sec.items.forEach((lbl, idx) => {
            orderedSlots.push({ key: `${sec.sec}-${idx}`, secKey, secNum: sec.sec, label: lbl });
          });
        }
      });

      let matched = 0;
      rows.forEach((raw, rowIdx) => {
        const indText = String(raw['សូចនាករ'] || raw['indicator'] || '').replace(/^\d+\.\s*/, '').trim();
        const resultText = String(raw['លទ្ធផល'] || raw['score'] || raw['result'] || '').trim();
        const commentText = String(raw['យោបល់'] || raw['comment'] || '').trim();
        if (!indText && !resultText) return;

        const slot =
          orderedSlots.find((s) => indText && s.label === indText) ||
          orderedSlots.find((s) => indText && s.label.slice(0, 24) === indText.slice(0, 24)) ||
          (rowIdx < orderedSlots.length ? orderedSlots[rowIdx] : undefined);
        if (!slot) return;

        const isImprove = /កែលម្អ|improve|0|no/i.test(resultText);
        nextScores[slot.key] = {
          score: isImprove ? 'IMPROVE' : 'GOOD',
          comment: commentText,
        };
        if (commentText && !nextComments[slot.secKey]) {
          nextComments[slot.secKey] = commentText;
        }
        matched++;
      });

      if (matched === 0) {
        notify('រកមិនឃើញទិន្នន័យសូចនាករ ៨៩ ចំណុចក្នុងឯកសារ Excel ទេ!', 'warning');
        return;
      }

      setScoresMap(nextScores);
      setSectionComments(nextComments);
      notify(`បាននាំចូលលទ្ធផលសូចនាករចំនួន ${toKhmerNum(matched)} ចំណុចពី Excel រួចរាល់! សូមចុចរក្សាទុក។`, 'success');
    } catch (err: any) {
      notify(err?.message || 'មិនអាចអានឯកសារ Excel បានទេ!', 'error');
    }
  };

  const handleExportAllJson = () => {
    const payload = {
      version: 1,
      module: 'tech-inspect',
      exportedAt: new Date().toISOString(),
      directives,
      selfEvaluations,
      plans,
      inspections,
      reports: savedReports,
      requests: inspectionRequests,
      staffSelfInspections,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ក្រុមបច្ចេកទេស_និង_អធិការកិច្ច_${getTodayYMDLocal()}.json`;
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      try {
        document.body.removeChild(link);
      } catch {
        // ignore
      }
      URL.revokeObjectURL(url);
    }, 1000);
    notify('បានទាញចេញទិន្នន័យបម្រុងទុក JSON ពេញលេញរួចរាល់!', 'success');
    if (canImport) {
      void confirmClearModuleAfterExport({
        moduleKey: 'tech_inspect',
        moduleLabel: 'ក្រុមបច្ចេកទេស និងអធិការកិច្ច',
        user,
        auth: {
          isAdmin: user.isAdmin,
          canTechInspect: user.canTechInspect,
          canInspect: user.canInspect,
          canManage: canImport,
        },
        confirmAction,
        notify,
        onCleared: loadData,
      });
    }
  };

  const handleImportAllJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const dataObj = parsed?.data && typeof parsed.data === 'object' ? parsed.data : parsed;
      const dLen = Array.isArray(dataObj?.directives) ? dataObj.directives.length : 0;
      const sLen = Array.isArray(dataObj?.selfEvaluations) ? dataObj.selfEvaluations.length : 0;
      const pLen = Array.isArray(dataObj?.plans) ? dataObj.plans.length : 0;
      const iLen = Array.isArray(dataObj?.inspections) ? dataObj.inspections.length : 0;
      const rLen = Array.isArray(dataObj?.reports) ? dataObj.reports.length : 0;
      const reqLen = Array.isArray(dataObj?.requests) ? dataObj.requests.length : 0;
      const ssLen = Array.isArray(dataObj?.staffSelfInspections) ? dataObj.staffSelfInspections.length : 0;

      if (dLen + sLen + pLen + iLen + rLen + reqLen + ssLen === 0) {
        notify('ឯកសារ JSON មិនមានទិន្នន័យក្រុមបច្ចេកទេស និងអធិការកិច្ចទេ!', 'warning');
        return;
      }

      const ok = await confirmAction(
        `ការនាំចូល JSON នេះនឹងលុបទិន្នន័យចាស់ចេញពីក្នុងប្រព័ន្ធសម្រាប់ផ្នែកដែលមានក្នុងឯកសារ មុននឹងបញ្ចូលទិន្នន័យថ្មី៖\n• លិខិតបង្គាប់ការ៖ ${toKhmerNum(dLen)}\n• ប័ណ្ណស្វ័យវាយតម្លៃគណៈគ្រប់គ្រង៖ ${toKhmerNum(sLen)}\n• ផែនការអធិការកិច្ច៖ ${toKhmerNum(pLen)}\n• ឧបករណ៍ ៨៩ សូចនាករ៖ ${toKhmerNum(iLen)}\n• របាយការណ៍ប្រចាំខែ៖ ${toKhmerNum(rLen)}\n• សំណើសុំអធិការកិច្ច៖ ${toKhmerNum(reqLen)}\n• ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន៖ ${toKhmerNum(ssLen)}\n\nតើអ្នកយល់ព្រមបន្តនាំចូលដែរឬទេ?`,
        'បញ្ជាក់ការនាំចូល JSON និងលុបទិន្នន័យចាស់',
        true
      );
      if (!ok) return;

      const res = await apiPost<{ success: boolean; message: string }>('/api/tech-inspect/import-json', {
        isAdmin: user.isAdmin,
        canTechInspect: user.canTechInspect,
        canInspect: user.canInspect,
        mode: 'replace',
        data: {
          directives: dataObj.directives || [],
          selfEvaluations: dataObj.selfEvaluations || [],
          plans: dataObj.plans || [],
          inspections: dataObj.inspections || [],
          reports: dataObj.reports || [],
          requests: dataObj.requests || [],
          staffSelfInspections: dataObj.staffSelfInspections || [],
        },
      });
      if (res.success) {
        notify(res.message, 'success');
        loadData();
      }
    } catch (err: any) {
      notify(err?.message || 'ទម្រង់ឯកសារ JSON មិនត្រឹមត្រូវទេ!', 'error');
    }
  };

  const handleExportDirectiveExcel = () => {
    const memberRows = dirSections.flatMap((sec) =>
      sec.members.map((m, idx) => ({
        ផ្នែក: sec.sectionTitle,
        'ល.រ': idx + 1,
        គោរមងារ: m.title,
        ឈ្មោះ: m.name,
        តួនាទី: m.position,
        មុខវិជ្ជា១: m.subject1,
        មុខវិជ្ជា២: m.subject2,
        ភារកិច្ច: m.role,
        ទទួលបន្ទុកថ្នាក់: m.classCharge,
      }))
    );
    if (!memberRows.length) {
      notify('គ្មានទិន្នន័យសមាជិកសម្រាប់ទាញចេញទេ!', 'warning');
      return;
    }
    exportObjectsToExcel(memberRows, 'Directives', `លិខិតបង្គាប់ការ_${dirType}.xlsx`);
  };

  const handleExportEvaluationsExcel = () => {
    if (!inspections.length) {
      notify('គ្មានទិន្នន័យអធិការកិច្ចសម្រាប់ទាញចេញទេ!', 'warning');
      return;
    }
    exportObjectsToExcel(
      inspections.map((it, i) => ({
        'ល.រ': i + 1,
        កាលបរិច្ឆេទ: it.date,
        ឈ្មោះគ្រូ: it.teacherName,
        ភេទ: it.gender,
        បទពិសោធបង្រៀន: it.teachingExperience || '',
        ថ្នាក់: it.gradeClass,
        មុខវិជ្ជា: it.subject,
        ក្រុមបច្ចេកទេស: it.inspectGroup,
        អ្នកសង្កេតការបង្រៀន: it.inspectorName,
        ពិន្ទុសរុប: `${it.totalScore}/${getEvalMaxScore(it)}`,
        អនុសាសន៍: it.recommendations || '',
        យោបល់គ្រូបង្រៀន: it.teacherComment || '',
      })),
      'Inspections89',
      `ប្រវត្តិអធិការកិច្ច_89សូចនាករ_${getTodayYMDLocal()}.xlsx`
    );
  };

  const pendingReqCount = inspectionRequests.filter((r) => r.status === 'PENDING').length;
  const tiLauncherItems: LauncherItem[] = [
    ...(user.canTechInspect
      ? [
          {
            id: 'dir',
            label: 'លិខិតបង្គាប់ការ',
            desc: 'រៀបចំ និងបោះពុម្ពលិខិតបង្គាប់ការក្រុមបច្ចេកទេស និងអធិការកិច្ច',
            icon: ScrollText,
            colorKey: 'amber',
            badge: directives.length > 0 ? toKhmerNum(directives.length) : undefined,
          },
        ]
      : []),
    {
      id: 'self',
      label: 'ប័ណ្ណស្វ័យវាយតម្លៃគណៈគ្រប់គ្រង',
      desc: 'បំពេញ និងពិនិត្យប័ណ្ណស្វ័យវាយតម្លៃការងារគណៈគ្រប់គ្រងប្រចាំខែ',
      icon: ClipboardCheck,
      colorKey: 'violet',
      badge: selfEvaluations.length > 0 ? toKhmerNum(selfEvaluations.length) : undefined,
    },
    {
      id: 'requests',
      label: 'ស្នើសុំអធិការកិច្ច',
      desc: 'ទទួល អនុម័ត និងទាញសំណើសុំអធិការកិច្ចចូលផែនការប្រចាំខែ',
      icon: Inbox,
      colorKey: 'rose',
      badge: pendingReqCount > 0 ? `${toKhmerNum(pendingReqCount)} រង់ចាំ` : undefined,
    },
    {
      id: 'plan',
      label: 'ផែនការអធិការកិច្ច',
      desc: 'កំណត់កាលវិភាគចុះអធិការកិច្ច ក្រុមវិទ្យាសាស្ត្រពិត និងសង្គម',
      icon: Calendar,
      colorKey: 'blue',
      badge: plans.length > 0 ? toKhmerNum(plans.length) : undefined,
    },
    {
      id: 'tool',
      label: 'ឧបករណ៍ (៨៩ សូចនាករ)',
      desc: 'ចុះវាយតម្លៃការបង្រៀនតាមឧបករណ៍ ៨៩ សូចនាករ និងបោះពុម្ព A4',
      icon: ListChecks,
      colorKey: 'teal',
      badge: inspections.length > 0 ? toKhmerNum(inspections.length) : undefined,
    },
    {
      id: 'rep',
      label: 'របាយការណ៍អធិការកិច្ច',
      desc: 'សំយោគរបាយការណ៍ប្រចាំខែ ចំណុចល្អ ចំណុចកែលម្អ និងអនុសាសន៍',
      icon: FileBarChart2,
      colorKey: 'emerald',
      badge: savedReports.length > 0 ? toKhmerNum(savedReports.length) : undefined,
    },
    {
      id: 'staffself',
      label: 'ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន',
      desc: 'បំពេញ និងតាមដានស្វ័យវាយតម្លៃ ៨៩ សូចនាកររបស់គ្រូបង្រៀន',
      icon: Compass,
      colorKey: 'indigo',
      badge: staffSelfInspections.length > 0 ? toKhmerNum(staffSelfInspections.length) : undefined,
    },
  ];
  const activeTiLabel = tiLauncherItems.find((it) => it.id === subTab)?.label || 'ក្រុមបច្ចេកទេស និង អធិការកិច្ច';

  const jsonBackupControls = (
    <div className="flex flex-wrap items-center gap-1.5 print:hidden">
      <button
        type="button"
        onClick={handleExportAllJson}
        className="nav-btn-animated inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs whitespace-nowrap shrink-0"
        title="ទាញចេញទិន្នន័យទាំងអស់ជាឯកសារបម្រុងទុក JSON"
      >
        <Download className="w-3.5 h-3.5 nav-icon-animated" />
        <span>ទាញចេញ JSON</span>
      </button>
      {canImport && (
        <>
          <input
            ref={jsonImportRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportAllJson}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => jsonImportRef.current?.click()}
            className="nav-btn-animated inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-xs whitespace-nowrap shrink-0"
            title="នាំចូលទិន្នន័យពីឯកសារ JSON"
          >
            <Upload className="w-3.5 h-3.5 nav-icon-animated" />
            <span>នាំចូល JSON</span>
          </button>
        </>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      {showLauncher ? (
        <ModuleLauncherGrid
          title="ក្រុមបច្ចេកទេស និង អធិការកិច្ច"
          subtitle="លិខិតបង្គាប់ការ ប័ណ្ណស្វ័យវាយតម្លៃ ផែនការអធិការកិច្ច ឧបករណ៍ ៨៩ សូចនាករ និងរបាយការណ៍ប្រចាំខែ"
          headerIcon={<GraduationCap className="w-6 h-6" />}
          headerColorKey="teal"
          items={tiLauncherItems}
          topRightExtra={jsonBackupControls}
          onSelect={(id) => {
            setSubTab(id as TiSubTab);
            setShowLauncher(false);
          }}
        />
      ) : (
        <>
          <ModuleBackBar
            onBack={() => setShowLauncher(true)}
            moduleTitle="ក្រុមបច្ចេកទេស និង អធិការកិច្ច"
            activeLabel={activeTiLabel}
            rightExtra={jsonBackupControls}
          />
          <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-xs space-y-4">

        {/* ============================================================
            SUBTAB 1: លិខិតបង្គាប់ការ (Directives Builder + Table + A4 Preview)
           ============================================================ */}
        {subTab === 'dir' && user.canTechInspect && (
          <div className="space-y-4">
            <div className="bg-amber-50/60 border border-amber-200 rounded-2xl p-4 space-y-3 text-xs">
              <div className="flex flex-wrap justify-between items-center gap-2 border-b border-amber-200 pb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="font-bold text-amber-950">ប្រភេទលិខិតបង្គាប់ការ៖</label>
                  <select
                    value={dirType}
                    onChange={(e) =>
                      applyDirectiveTemplate(e.target.value as 'TECH' | 'INSPECT', true)
                    }
                    className="px-3 py-1.5 border border-amber-300 rounded-xl bg-white font-semibold"
                  >
                    <option value="TECH">💻 លិខិតបង្គាប់ការ ក្រុមបច្ចេកទេស & ICT</option>
                    <option value="INSPECT">🔍 លិខិតបង្គាប់ការ ក្រុមការងារអធិការកិច្ច</option>
                  </select>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyDirectiveTemplate(dirType, false)}
                    className="inline-flex items-center gap-1 bg-white hover:bg-amber-100 text-amber-900 px-3 py-1.5 rounded-lg border border-amber-300 font-semibold"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>ផ្ទុកគំរូស្វ័យប្រវត្តិ</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => applyDirectiveTemplate(dirType, false)}
                    className="inline-flex items-center gap-1 bg-slate-200 hover:bg-slate-300 text-slate-800 px-3 py-1.5 rounded-lg font-semibold"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>បង្កើតថ្មី</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">លេខលិខិត</label>
                  <input
                    type="text"
                    value={dirDocNum}
                    onChange={(e) => setDirDocNum(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-xl bg-white"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">ចំណងជើងសម្គាល់ (ក្នុងបញ្ជី)</label>
                  <input
                    type="text"
                    value={dirTitle}
                    onChange={(e) => setDirTitle(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-xl bg-white font-semibold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">យោង (១ បន្ទាត់ ១ ចំណុច)</label>
                  <textarea
                    rows={3}
                    value={dirRefLines}
                    onChange={(e) => setDirRefLines(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-xl bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">សេចក្តីផ្តើម</label>
                  <textarea
                    rows={3}
                    value={dirIntro}
                    onChange={(e) => setDirIntro(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-xl bg-white"
                  />
                </div>
              </div>

              {/* Dynamic Sections & Members */}
              <div className="bg-white border border-amber-200 rounded-xl p-3 space-y-2.5">
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <span className="font-bold text-amber-900">👥 សមាសភាពក្រុមការងារតាមផ្នែក</span>
                  <button
                    type="button"
                    onClick={addDirSection}
                    className="inline-flex items-center gap-1 bg-amber-600 hover:bg-amber-700 text-white px-3 py-1 rounded-lg font-bold text-[11px]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>បន្ថែមផ្នែក/ក្រុម</span>
                  </button>
                </div>

                <div className="space-y-3">
                  {dirSections.map((sec, sIdx) => (
                    <div
                      key={sIdx}
                      className="border border-amber-200 rounded-xl p-3 bg-amber-50/40 space-y-2"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={sec.sectionTitle}
                          onChange={(e) =>
                            setDirSections((prev) =>
                              prev.map((s, idx) =>
                                idx === sIdx ? { ...s, sectionTitle: e.target.value } : s
                              )
                            )
                          }
                          placeholder="ឈ្មោះផ្នែក/ក្រុម..."
                          className="flex-1 min-w-[200px] px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-bold text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => addDirMember(sIdx)}
                          className="inline-flex items-center gap-1 bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1 rounded-lg text-[11px] font-semibold"
                        >
                          <Plus className="w-3 h-3" />
                          <span>សមាជិក</span>
                        </button>
                        {dirSections.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeDirSection(sIdx)}
                            className="bg-red-50 text-red-600 hover:bg-red-100 px-2 py-1 rounded-lg border border-red-200 text-[11px]"
                            title="លុបផ្នែក"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="hidden lg:grid lg:grid-cols-8 gap-1.5 px-1.5 text-[10px] font-bold text-slate-500">
                        <span>ទាញពីបញ្ជី</span>
                        <span>គោរមងារ</span>
                        <span>ឈ្មោះ *</span>
                        <span>តួនាទី</span>
                        <span>មុខវិជ្ជា ១</span>
                        <span>មុខវិជ្ជា ២</span>
                        <span>មុខងារក្នុងក្រុម</span>
                        <span>បន្ទុកថ្នាក់</span>
                      </div>

                      <div className="space-y-1.5">
                        {sec.members.map((m, mIdx) => (
                          <div
                            key={mIdx}
                            className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-1.5 items-center bg-white p-1.5 rounded-lg border border-slate-200"
                          >
                            <select
                              value=""
                              onChange={(e) => pickStaffForDirMember(sIdx, mIdx, e.target.value)}
                              className="px-1.5 py-1 border border-slate-300 rounded text-[11px] bg-slate-50"
                            >
                              <option value="">-- ជ្រើសពីបញ្ជី --</option>
                              {staffList.map((emp) => (
                                <option key={emp.id} value={emp.nameKh}>
                                  {emp.nameKh}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              value={m.title}
                              onChange={(e) => updateDirMember(sIdx, mIdx, 'title', e.target.value)}
                              placeholder="គោរមងារ"
                              className="px-1.5 py-1 border border-slate-300 rounded text-[11px]"
                            />
                            <input
                              type="text"
                              value={m.name}
                              onChange={(e) => updateDirMember(sIdx, mIdx, 'name', e.target.value)}
                              placeholder="ឈ្មោះ"
                              className="px-1.5 py-1 border border-slate-300 rounded text-[11px] font-semibold"
                            />
                            <input
                              type="text"
                              value={m.position}
                              onChange={(e) =>
                                updateDirMember(sIdx, mIdx, 'position', e.target.value)
                              }
                              placeholder="តួនាទី"
                              className="px-1.5 py-1 border border-slate-300 rounded text-[11px]"
                            />
                            <input
                              type="text"
                              value={m.subject1}
                              onChange={(e) =>
                                updateDirMember(sIdx, mIdx, 'subject1', e.target.value)
                              }
                              placeholder="មុខវិជ្ជា ១"
                              className="px-1.5 py-1 border border-slate-300 rounded text-[11px]"
                            />
                            <input
                              type="text"
                              value={m.subject2}
                              onChange={(e) =>
                                updateDirMember(sIdx, mIdx, 'subject2', e.target.value)
                              }
                              placeholder="មុខវិជ្ជា ២"
                              className="px-1.5 py-1 border border-slate-300 rounded text-[11px]"
                            />
                            <input
                              type="text"
                              value={m.role}
                              onChange={(e) => updateDirMember(sIdx, mIdx, 'role', e.target.value)}
                              placeholder="មុខងារ"
                              className="px-1.5 py-1 border border-slate-300 rounded text-[11px] font-bold"
                            />
                            <div className="flex gap-1">
                              <input
                                type="text"
                                value={m.classCharge}
                                onChange={(e) =>
                                  updateDirMember(sIdx, mIdx, 'classCharge', e.target.value)
                                }
                                placeholder="បន្ទុក"
                                className="flex-1 min-w-0 px-1.5 py-1 border border-slate-300 rounded text-[11px]"
                              />
                              <button
                                type="button"
                                onClick={() => removeDirMember(sIdx, mIdx)}
                                className="text-red-500 hover:bg-red-50 px-1.5 rounded font-bold"
                                title="ដកសមាជិក"
                              >
                                ×
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  ភារកិច្ច/ការងារត្រូវអនុវត្ត
                </label>
                <textarea
                  rows={3}
                  value={dirDuties}
                  onChange={(e) => setDirDuties(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-xl bg-white"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">សេចក្តីបញ្ចប់</label>
                  <input
                    type="text"
                    value={dirClosing}
                    onChange={(e) => setDirClosing(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-xl bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">ចម្លងជូន</label>
                  <textarea
                    rows={2}
                    value={dirCopyTo}
                    onChange={(e) => setDirCopyTo(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-xl bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-start">
                <div className="md:col-span-2">
                  <KhmerDateInput
                    dateValue={dirRefDate}
                    lunarValue={dirLunarDate}
                    solarValue={dirSignDate}
                    placeShort={orgInfo.placeShort}
                    dateLabel="រើសកាលបរិច្ឆេទលិខិត (បំប្លែងចន្ទគតិស្វ័យប្រវត្តិ)"
                    lunarLabel="ថ្ងៃខែឆ្នាំចន្ទគតិ / ព.ស."
                    solarLabel="ទីកន្លែង និងថ្ងៃខែឆ្នាំ"
                    compact
                    onChange={(next) => {
                      setDirRefDate(next.date);
                      setDirLunarDate(next.lunarDate);
                      setDirSignDate(next.solarDate);
                    }}
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">តួនាទីចុះហត្ថលេខា</label>
                  <input
                    type="text"
                    value={dirSignTitle}
                    onChange={(e) => setDirSignTitle(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-xl bg-white"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t border-amber-200">
                <button
                  type="button"
                  disabled={dirSaving}
                  onClick={handleSaveDirective}
                  className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white px-4 py-2 rounded-xl font-bold shadow-xs"
                >
                  <Save className="w-4 h-4" />
                  <span>{dirSaving ? 'កំពុងរក្សាទុក...' : dirId ? 'កែប្រែលិខិតបង្គាប់ការ' : 'រក្សាទុកលិខិតបង្គាប់ការ'}</span>
                </button>
                <ExportActionBar
                  onExportExcel={handleExportDirectiveExcel}
                  showImport={canImport}
                  onImportExcelFile={handleImportDirectiveExcel}
                  printRef={dirPreviewRef}
                  fileName={`លិខិតបង្គាប់ការ_${dirType}`}
                  orientation="portrait"
                  shareTitle={`លិខិតបង្គាប់ការ (${dirType === 'TECH' ? 'បច្ចេកទេស & ICT' : 'អធិការកិច្ច'})`}
                  shareText={`${dirDocNum} • ${dirTitle}`}
                  clearModuleKey="tech_inspect_directives"
                  clearModuleLabel="លិខិតបង្គាប់ការ"
                  userForClear={user}
                  clearAuth={{
                    isAdmin: user.isAdmin,
                    canTechInspect: user.canTechInspect,
                    canInspect: user.canInspect,
                    canManage: canImport,
                  }}
                  canClearOnExport={canImport}
                  onAfterClear={loadData}
                />
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 bg-slate-700 hover:bg-slate-800 text-white px-4 py-1.5 rounded-xl font-bold shadow-xs"
                >
                  <Printer className="w-4 h-4" />
                  <span>បោះពុម្ព</span>
                </button>
              </div>
            </div>

            {/* Saved Directives Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 border-b border-slate-200 text-slate-700">
                  <tr>
                    <th className="p-2.5">ប្រភេទ</th>
                    <th className="p-2.5">លេខលិខិត</th>
                    <th className="p-2.5">ថ្ងៃខែ</th>
                    <th className="p-2.5 text-center w-40">សកម្មភាព</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {directives.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-4 text-center text-slate-400">
                        មិនទាន់មានលិខិតបង្គាប់ការរក្សាទុកទេ
                      </td>
                    </tr>
                  ) : (
                    directives.map((d) => {
                      const isInspect =
                        d.type === 'INSPECT' ||
                        (!d.type && /អធិការកិច្ច/.test(d.title || ''));
                      return (
                        <tr key={d.id} className="hover:bg-slate-50">
                          <td className="p-2.5 font-bold">
                            {isInspect
                              ? '🔍 ក្រុមអធិការកិច្ច'
                              : '💻 ក្រុមបច្ចេកទេស & ICT'}
                          </td>
                          <td className="p-2.5 font-mono-num">{d.docNumber || '-'}</td>
                          <td className="p-2.5">{d.signSolar || d.createdAt || '-'}</td>
                          <td className="p-2.5 text-center space-x-1.5">
                            <button
                              type="button"
                              onClick={() => handleEditDirective(d)}
                              className="inline-flex items-center gap-1 bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1 rounded text-[11px] font-semibold"
                            >
                              <Eye className="w-3 h-3" />
                              <span>មើល/កែ</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteDirective(d.id)}
                              className="inline-flex items-center gap-1 bg-red-500 hover:bg-red-600 text-white px-2 py-1 rounded text-[11px] font-semibold"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>លុប</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Live Official A4 Directive Preview */}
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-slate-700">📄 ទម្រង់មើលមុនបោះពុម្ព (Preview A4)</p>
              <div
                ref={dirPreviewRef}
                className={`${
                  !evalPrintRec ? 'print-target' : ''
                } bg-white border border-slate-300 rounded-xl p-6 md:p-8 text-slate-900 overflow-x-auto leading-relaxed text-[12.5px]`}
              >
                <div className="text-center font-muol space-y-1">
                  <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
                  <div>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
                </div>
                <div className="text-left font-muol leading-relaxed mt-2 space-y-0.5 text-[12px]">
                  <div>{orgInfo.district}</div>
                  <div>{orgInfo.parentOrg}</div>
                  <div>{orgInfo.orgName}</div>
                </div>
                <div className="text-[11.5px] mt-1 mb-2">{dirDocNum}</div>
                <div className="text-center font-muol text-[14.5px] my-3">លិខិតបង្គាប់ការ</div>

                <div className="flex gap-3 items-start mb-2">
                  <b className="whitespace-nowrap">យោង៖</b>
                  <div>
                    {dirRefLines
                      .split('\n')
                      .map((s) => s.trim())
                      .filter(Boolean)
                      .map((r, i) => (
                        <div key={i}>- {r.replace(/^-\s*/, '')}</div>
                      ))}
                  </div>
                </div>

                <p className="indent-7 text-justify my-2">{dirIntro}</p>

                {dirSections.map((sec, sIdx) => (
                  <div key={sIdx} className="mt-3">
                    <div className="font-bold mb-1">{sec.sectionTitle}</div>
                    <table className="w-full border-collapse text-[11.5px]">
                      <tbody>
                        {sec.members.map((m, idx) => (
                          <tr key={idx}>
                            <td className="w-7 text-center py-0.5">{toKhmerNum(idx + 1)}.</td>
                            <td className="w-14 py-0.5">{m.title}</td>
                            <td className="w-36 font-bold py-0.5">{m.name}</td>
                            <td className="w-32 py-0.5">{m.position}</td>
                            <td className="py-0.5">{m.subject1}</td>
                            <td className="py-0.5">{m.subject2}</td>
                            <td className="w-20 font-bold py-0.5">{m.role}</td>
                            <td className="py-0.5">{m.classCharge}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}

                <div className="mt-3 pl-4 space-y-0.5">
                  {dirDuties
                    .split('\n')
                    .map((s) => s.trim())
                    .filter(Boolean)
                    .map((d, i) => (
                      <div key={i}>- {d.replace(/^-\s*/, '')}</div>
                    ))}
                </div>

                <p className="indent-7 mt-3 text-justify">{dirClosing}</p>

                <div className="flex justify-between items-start mt-6 text-[11.5px] gap-6">
                  <div className="pt-8">
                    <div className="font-bold underline mb-1">ចម្លងជូន</div>
                    {dirCopyTo
                      .split('\n')
                      .map((s) => s.trim())
                      .filter(Boolean)
                      .map((c, i) => (
                        <div key={i}>{c}</div>
                      ))}
                  </div>
                  <div className="text-center min-w-[240px]">
                    <div>{dirLunarDate}</div>
                    <div>{dirSignDate}</div>
                    <div className="font-bold mt-1">{dirSignTitle}</div>
                    <StaffSignatureBlock
                      signerName={
                        staffList.find((e) =>
                          dirSignTitle && (e.duty || '').includes(dirSignTitle.trim())
                        )?.nameKh || user.nameKh
                      }
                      staffList={staffList}
                      compact
                      align="center"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ============================================================
            SUBTAB 1B: ប័ណ្ណស្វ័យវាយតម្លៃគណៈគ្រប់គ្រង (១៣ ចំណុច / A4 Landscape)
           ============================================================ */}
        {subTab === 'self' && (
          <ManagementSelfEvalSection
            user={user}
            orgInfo={orgInfo}
            parentOrgLine={parentOrgLine}
            items={selfEvaluations}
            staffList={staffList}
            staffSelfInspections={staffSelfInspections}
            onReload={loadData}
            canImport={canImport}
          />
        )}

        {/* ============================================================
            SUBTAB 1C: ស្នើសុំអធិការកិច្ច & អនុម័ត / ទាញដាក់ផែនការ
           ============================================================ */}
        {subTab === 'requests' && (
          <InspectionRequestsSection
            user={user}
            staffList={staffList}
            requests={inspectionRequests}
            staffSelfInspections={staffSelfInspections}
            isReviewer={requestsIsReviewer || canImport}
            onReload={loadData}
            onOpenSelfEval={() => setSubTab('staffself')}
            onPulledToPlan={(plan) => {
              setPlanFilterMonth(String(plan.month || new Date().getMonth() + 1));
              setPlanFilterYear(String(plan.year || new Date().getFullYear()));
              setSubTab('plan');
            }}
          />
        )}

        {/* ============================================================
            SUBTAB 5: ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន (៨៩ សូចនាករ)
           ============================================================ */}
        {subTab === 'staffself' && (
          <StaffMonthlySelfInspectionSection
            user={user}
            orgInfo={orgInfo}
            staffList={staffList}
            items={staffSelfInspections}
            isReviewer={requestsIsReviewer || canImport}
            defaultTab="all"
            onReload={loadData}
          />
        )}

        {/* ============================================================
            SUBTAB 2: ផែនការអធិការកិច្ច (Filter + Form + Edit + A4 Landscape Preview)
           ============================================================ */}
        {subTab === 'plan' && (
          <div className="space-y-4">
            {(() => {
              const readyRequests = inspectionRequests.filter(
                (r) => r.status === 'APPROVED' && !r.linkedPlanId
              );
              if (readyRequests.length === 0) return null;
              return (
                <div className="bg-sky-50 border border-sky-200 rounded-2xl p-3.5 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-extrabold text-sky-950">
                      📩 មានសំណើសុំអធិការកិច្ចដែលបានយល់ព្រមរួច ចំនួន {toKhmerNum(readyRequests.length)} សំណើ — អាចទាញដាក់ក្នុងផែនការភ្លាមៗ៖
                    </div>
                    <button
                      type="button"
                      onClick={() => setSubTab('requests')}
                      className="text-sky-700 hover:underline font-bold"
                    >
                      មើលសំណើទាំងអស់ →
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {readyRequests.map((rq) => (
                      <div
                        key={rq.id}
                        className="flex flex-wrap items-center gap-2 bg-white border border-sky-200 rounded-xl px-3 py-1.5"
                      >
                        <span className="font-bold text-slate-900">{rq.requesterName}</span>
                        <span className="text-slate-600">
                          ({rq.subject} · {rq.gradeClass} · {rq.preferredDate})
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await apiPost<{
                              success: boolean;
                              message?: string;
                              plan?: InspectionPlan;
                            }>(`/api/tech-inspect/requests/${rq.id}/pull-to-plan`, {});
                            if (res?.success) {
                              notify(
                                res.message || 'បានទាញដាក់ក្នុងផែនការអធិការកិច្ចជោគជ័យ!',
                                'success'
                              );
                              if (res.plan) {
                                setPlanFilterMonth(String(res.plan.month));
                                setPlanFilterYear(String(res.plan.year));
                              }
                              await loadData();
                            } else {
                              notify(res?.message || 'មិនអាចទាញដាក់ក្នុងផែនការបានទេ!', 'error');
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold"
                        >
                          + ទាញដាក់ផែនការ
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-end justify-between gap-2.5 border-b border-slate-200 pb-3">
                <div className="flex flex-wrap items-end gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ប្រចាំខែ</label>
                    <select
                      value={planFilterMonth}
                      onChange={(e) => setPlanFilterMonth(e.target.value)}
                      className="px-3 py-1.5 border border-slate-300 rounded-xl bg-white font-semibold"
                    >
                      <option value="ALL">គ្រប់ខែទាំងអស់</option>
                      {KH_MONTHS.map((m, idx) => (
                        <option key={m} value={String(idx + 1)}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ឆ្នាំ</label>
                    <select
                      value={planFilterYear}
                      onChange={(e) => setPlanFilterYear(e.target.value)}
                      className="px-3 py-1.5 border border-slate-300 rounded-xl bg-white font-semibold tabular-nums"
                    >
                      <option value="2025">២០២៥</option>
                      <option value="2026">២០២៦</option>
                      <option value="2027">២០២៧</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <ExportActionBar
                    onExportExcel={() => {
                      if (!filteredPlans.length) {
                        notify('គ្មានទិន្នន័យផែនការសម្រាប់ទាញចេញទេ!', 'warning');
                        return;
                      }
                      exportObjectsToExcel(
                        filteredPlans.map((p, i) => ({
                          'ល.រ': i + 1,
                          គ្រូបង្រៀន: p.teacherName,
                          ភេទ: p.gender,
                          ថ្នាក់ទី: p.gradeClass,
                          មុខវិជ្ជា: p.subject,
                          សប្តាហ៍: p.weekNum || 1,
                          កាលបរិច្ឆេទ: p.date,
                          ម៉ោង: p.timeSlot,
                          ក្រុមអធិការកិច្ច: p.inspectGroup,
                          ផ្សេងៗ: p.note || '',
                        })),
                        'InspectionPlan',
                        `ផែនការអធិការកិច្ច_${planFilterMonth}_${planFilterYear}.xlsx`
                      );
                    }}
                    showImport={canImport}
                    onImportExcelFile={handleImportPlansExcel}
                    printRef={planPreviewRef}
                    fileName={`ផែនការអធិការកិច្ច_${planFilterMonth}_${planFilterYear}`}
                    orientation="landscape"
                    shareTitle={`ផែនការអធិការកិច្ច (${planFilterMonth}/${planFilterYear})`}
                    shareText={`ចំនួនសរុប ${toKhmerNum(filteredPlans.length)} លើក`}
                    clearModuleKey="tech_inspect_plans"
                    clearModuleLabel="ផែនការអធិការកិច្ច"
                    userForClear={user}
                    clearAuth={{
                      isAdmin: user.isAdmin,
                      canTechInspect: user.canTechInspect,
                      canInspect: user.canInspect,
                      canManage: canImport,
                    }}
                    canClearOnExport={canImport}
                    onAfterClear={loadData}
                  />
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 bg-slate-700 hover:bg-slate-800 text-white px-3.5 py-1.5 rounded-xl font-semibold"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>បោះពុម្ព</span>
                  </button>
                </div>
              </div>

              <form onSubmit={handleSavePlan} className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">គ្រូបង្រៀន *</label>
                  <select
                    value={planTeacher}
                    onChange={(e) => onPlanTeacherSelect(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
                  >
                    <option value="">-- ជ្រើសរើសគ្រូបង្រៀន --</option>
                    {planTeacher &&
                      !staffList.some((s) => s.nameKh === planTeacher) && (
                        <option value={planTeacher}>{planTeacher}</option>
                      )}
                    {staffList.map((s) => (
                      <option key={s.id} value={s.nameKh}>
                        {s.nameKh}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">ភេទ</label>
                  <input
                    type="text"
                    value={planGender}
                    onChange={(e) => setPlanGender(e.target.value)}
                    placeholder="ប្រុស / ស្រី"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">ថ្នាក់ទី *</label>
                  <input
                    type="text"
                    value={planClass}
                    onChange={(e) => setPlanClass(e.target.value)}
                    placeholder="ឧ. 8A"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">មុខវិជ្ជា *</label>
                  <input
                    type="text"
                    value={planSubject}
                    onChange={(e) => setPlanSubject(e.target.value)}
                    placeholder="មុខវិជ្ជា..."
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">សប្តាហ៍ទី</label>
                  <select
                    value={planWeek}
                    onChange={(e) => setPlanWeek(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="1">សប្តាហ៍ទី ១</option>
                    <option value="2">សប្តាហ៍ទី ២</option>
                    <option value="3">សប្តាហ៍ទី ៣</option>
                    <option value="4">សប្តាហ៍ទី ៤</option>
                  </select>
                </div>
                <div>
                  <KhmerDateInput
                    dateValue={planDate}
                    dateLabel="កាលបរិច្ឆេទ"
                    showLunarAndSolarInputs={false}
                    compact
                    onChange={(next) => setPlanDate(next.date)}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">ម៉ោងអធិការកិច្ច</label>
                  <input
                    type="text"
                    value={planTime}
                    onChange={(e) => setPlanTime(e.target.value)}
                    placeholder="08:00 - 09:00"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">ក្រុមអធិការកិច្ច</label>
                  <input
                    type="text"
                    value={planGroup}
                    onChange={(e) => setPlanGroup(e.target.value)}
                    placeholder="ក្រុមទី ១"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    អ្នកចុះអធិការកិច្ច (ផ្ញើសារជូនដំណឹងតាមគណនី)
                  </label>
                  <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto p-1.5 rounded-lg border border-slate-300 bg-white">
                    {staffList
                      .filter(
                        (s) =>
                          /នាយក|ប្រធាន|បច្ចេកទេស|អធិការ/.test(s.duty || '') ||
                          (s.nameKh === user.nameKh && (user.isAdmin || user.canInspect || user.canTechInspect)) ||
                          planInspectors.includes(s.nameKh)
                      )
                      .map((s) => {
                        const checked = planInspectors.includes(s.nameKh);
                        return (
                          <label
                            key={s.id || s.nameKh}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] cursor-pointer ${
                              checked
                                ? 'bg-amber-100 border-amber-400 text-amber-950 font-bold'
                                : 'bg-slate-50 border-slate-200 text-slate-700'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const on = e.target.checked;
                                setPlanInspectors((prev) =>
                                  on
                                    ? Array.from(new Set([...prev, s.nameKh]))
                                    : prev.filter((n) => n !== s.nameKh)
                                );
                              }}
                              className="w-3 h-3"
                            />
                            <span>{s.nameKh}</span>
                          </label>
                        );
                      })}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">ផ្សេងៗ</label>
                  <input
                    type="text"
                    value={planNote}
                    onChange={(e) => setPlanNote(e.target.value)}
                    placeholder="កំណត់សម្គាល់..."
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div className="sm:col-span-2 flex items-end gap-2">
                  <button
                    type="submit"
                    disabled={planSaving}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white py-1.5 px-3 rounded-xl font-bold"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>
                      {planSaving
                        ? 'កំពុងរក្សាទុក...'
                        : planId
                        ? 'កែប្រែផែនការ'
                        : 'រក្សាទុកផែនការ'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={resetPlanForm}
                    className="inline-flex items-center gap-1 bg-slate-200 hover:bg-slate-300 text-slate-800 px-3 py-1.5 rounded-xl font-semibold"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>ថ្មី</span>
                  </button>
                </div>

                {/* Principal Approval Signature Controls */}
                <div className="sm:col-span-3 md:col-span-4 border-t border-slate-200 pt-2.5 mt-1 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2 items-start">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">ឃ្លាអនុម័ត (នាយក)</label>
                    <input
                      type="text"
                      value={planApprHeader}
                      onChange={(e) => setPlanApprHeader(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <KhmerDateInput
                      dateValue={planApprRefDate}
                      lunarValue={planApprLunar}
                      solarValue={planApprSolar}
                      placeShort={orgInfo.placeShort}
                      dateLabel="ថ្ងៃអនុម័ត (បំប្លែងចន្ទគតិស្វ័យប្រវត្តិ)"
                      lunarLabel="ថ្ងៃចន្ទគតិ (អនុម័ត)"
                      solarLabel="ថ្ងៃសុរិយគតិ (អនុម័ត)"
                      compact
                      onChange={(next) => {
                        setPlanApprRefDate(next.date);
                        setPlanApprLunar(next.lunarDate);
                        setPlanApprSolar(next.solarDate);
                      }}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">តួនាទីអ្នកអនុម័ត</label>
                    <input
                      type="text"
                      value={planApprTitle}
                      onChange={(e) => setPlanApprTitle(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
                    />
                  </div>
                </div>
              </form>
            </div>

            {/* Management Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 border-b border-slate-200">
                  <tr>
                    <th className="p-2 text-center w-10">ល.រ</th>
                    <th className="p-2">គ្រូបង្រៀន</th>
                    <th className="p-2 text-center">ថ្នាក់</th>
                    <th className="p-2">មុខវិជ្ជា</th>
                    <th className="p-2 text-center">សប្តាហ៍</th>
                    <th className="p-2 text-center">កាលបរិច្ឆេទ</th>
                    <th className="p-2 text-center">ម៉ោង</th>
                    <th className="p-2 text-center">ក្រុម</th>
                    <th className="p-2 text-center w-28">កែ / លុប</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPlans.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-4 text-center text-slate-400">
                        មិនទាន់មានផែនការសម្រាប់ខែនេះទេ
                      </td>
                    </tr>
                  ) : (
                    filteredPlans.map((p, idx) => (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="p-2 text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                        <td className="p-2 font-bold">{p.teacherName}</td>
                        <td className="p-2 text-center font-semibold">{p.gradeClass}</td>
                        <td className="p-2">{p.subject}</td>
                        <td className="p-2 text-center">សប្តាហ៍ {toKhmerNum(p.weekNum || 1)}</td>
                        <td className="p-2 text-center font-mono-num">{p.date}</td>
                        <td className="p-2 text-center font-mono-num">{p.timeSlot}</td>
                        <td className="p-2 text-center">{p.inspectGroup}</td>
                        <td className="p-2 text-center">
                          <div className="inline-flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleEditPlan(p)}
                              className="bg-amber-500 hover:bg-amber-600 text-white px-2 py-1 rounded text-[10px] font-semibold whitespace-nowrap"
                            >
                              កែ
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletePlan(p.id)}
                              className="inline-flex items-center gap-0.5 bg-rose-600 hover:bg-rose-700 text-white px-2 py-1 rounded text-[10px] font-semibold whitespace-nowrap"
                              title="លុបផែនការអធិការកិច្ច"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>លុប</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Live Official A4 Landscape Preview */}
            <div
              ref={planPreviewRef}
              className={`${
                !evalPrintRec ? 'print-target' : ''
              } bg-white border border-slate-300 rounded-xl p-5 md:p-6 overflow-x-auto text-slate-900`}
            >
              <div className="text-center font-muol text-xs md:text-sm space-y-0.5">
                <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
                <div>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
              </div>
              <div className="text-[11.5px] leading-relaxed mb-2 font-semibold">
                <div>មន្ទីរអប់រំ យុវជន និងកីឡា {orgInfo.province}</div>
                <div>{parentOrgLine}</div>
                <div>{orgInfo.orgName}</div>
              </div>
              <div className="text-center font-bold text-[13px] mb-2">
                ផែនការអធិការកិច្ចថ្នាក់រៀន{' '}
                {planFilterMonth === 'ALL'
                  ? 'ប្រចាំឆ្នាំ'
                  : `ប្រចាំខែ ${KH_MONTHS[(parseInt(planFilterMonth, 10) || 1) - 1]}`}{' '}
                ឆ្នាំ{toKhmerNum(planFilterYear)}
              </div>

              <table className="official-table text-[11px]">
                <thead>
                  <tr>
                    <th rowSpan={2} className="w-10">
                      ល.រ
                    </th>
                    <th rowSpan={2}>
                      គោត្តនាម-នាម
                      <br />
                      គ្រូបង្រៀន
                    </th>
                    <th rowSpan={2} className="w-12">
                      ភេទ
                    </th>
                    <th rowSpan={2} className="w-16">
                      ថ្នាក់ទី
                    </th>
                    <th rowSpan={2}>មុខវិជ្ជា</th>
                    <th colSpan={4}>សប្ដាហ៍</th>
                    <th rowSpan={2}>កាលបរិច្ឆេទ</th>
                    <th rowSpan={2}>
                      ម៉ោង
                      <br />
                      អធិការកិច្ច
                    </th>
                    <th rowSpan={2}>
                      ក្រុម
                      <br />
                      អធិការកិច្ច
                    </th>
                    <th rowSpan={2}>ផ្សេងៗ</th>
                  </tr>
                  <tr>
                    <th className="w-8">១</th>
                    <th className="w-8">២</th>
                    <th className="w-8">៣</th>
                    <th className="w-8">៤</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPlans.length === 0 ? (
                    <tr>
                      <td colSpan={13} className="text-center py-4 text-slate-400">
                        មិនទាន់មានទិន្នន័យ
                      </td>
                    </tr>
                  ) : (
                    filteredPlans.map((p, idx) => {
                      const wk = Number(p.weekNum || 1);
                      return (
                        <tr key={p.id}>
                          <td className="text-center">{toKhmerNum(idx + 1)}</td>
                          <td className="font-semibold">{p.teacherName}</td>
                          <td className="text-center">{p.gender}</td>
                          <td className="text-center">{p.gradeClass}</td>
                          <td className="text-center">{p.subject}</td>
                          <td className="text-center font-bold">{wk === 1 ? '✓' : ''}</td>
                          <td className="text-center font-bold">{wk === 2 ? '✓' : ''}</td>
                          <td className="text-center font-bold">{wk === 3 ? '✓' : ''}</td>
                          <td className="text-center font-bold">{wk === 4 ? '✓' : ''}</td>
                          <td className="text-center font-mono-num">{p.date}</td>
                          <td className="text-center font-mono-num">{p.timeSlot}</td>
                          <td className="text-center">{p.inspectGroup}</td>
                          <td>{p.note || ''}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>

              <div className="mt-4 text-[11px] space-y-3">
                <div className="space-y-0.5">
                  <div className="font-bold">សម្គាល់៖</div>
                  <div>• ត្រូវរៀបចំផែនការអធិការកិច្ចថ្នាក់រៀន ចាប់ពីខែទី២ នៃឆ្នាំសិក្សា រហូតដល់ដំណាច់ឆ្នាំ</div>
                  <div>• ត្រូវចុះអធិការកិច្ចយ៉ាងតិច ២ដង ក្នុង ១ឆ្នាំសិក្សា សម្រាប់គ្រូ ១រូប</div>
                </div>
                <div className="flex flex-wrap justify-between items-start gap-6 pt-1">
                  <div className="text-center min-w-[260px] space-y-0.5">
                    <div>{planApprHeader}</div>
                    <div>{planApprLunar}</div>
                    <div>{planApprSolar}</div>
                    <div className="font-bold pt-1">{planApprTitle}</div>
                    <StaffSignatureBlock
                      signerName={
                        staffList.find((e) =>
                          planApprTitle && (e.duty || '').includes(planApprTitle.trim())
                        )?.nameKh
                      }
                      staffList={staffList}
                      compact
                      align="center"
                    />
                  </div>
                  <div className="text-center min-w-[240px] space-y-0.5">
                    <div>{defaultDtFmt.lunarLine}</div>
                    <div>{defaultDtFmt.solarLine}</div>
                    <div className="font-bold pt-1">ហត្ថលេខាអ្នកធ្វើផែនការ</div>
                    <StaffSignatureBlock
                      signerName={user.nameKh}
                      staffList={staffList}
                      compact
                      align="center"
                    />
                    <div className="font-semibold">{user.nameKh}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ============================================================
            SUBTAB 3: ឧបករណ៍អធិការកិច្ចថ្នាក់រៀន (៨៩ សូចនាករ / ៨៩ ពិន្ទុ)
           ============================================================ */}
        {subTab === 'tool' && (
          <div className="space-y-4">
            <form
              onSubmit={handleSaveEvaluation}
              className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3 text-xs"
            >
              <div className="flex flex-wrap justify-between items-center gap-2 border-b border-slate-200 pb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="font-bold text-slate-800">ទាញពីផែនការ៖</label>
                  <select
                    value={selectedPlanKey}
                    onChange={(e) => onToolPlanSelect(e.target.value)}
                    className="px-3 py-1.5 border border-slate-300 rounded-xl bg-white min-w-[220px]"
                  >
                    <option value="">-- ជ្រើសពីផែនការ (បើមាន) --</option>
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        ខែ{KH_MONTHS[(Number(p.month) || 1) - 1]} • {p.teacherName} ({p.gradeClass} -{' '}
                        {p.subject})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-800 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={evalIsHomeroom}
                      onChange={(e) => setEvalIsHomeroom(e.target.checked)}
                      className="w-3.5 h-3.5 accent-emerald-700"
                    />
                    <span>
                      {evalIsHomeroom
                        ? 'គ្រូបន្ទុកថ្នាក់ (៨៩ សូចនាករ)'
                        : 'គ្រូមិនមែនបន្ទុកថ្នាក់ (៨១ សូចនាករ — រំលងផ្នែក I)'}
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setScoresMap(createDefaultScoresMap())}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 font-semibold whitespace-nowrap shrink-0"
                  >
                    កំណត់ «ល្អ» ទាំងអស់
                  </button>
                  <div className="px-3 py-1.5 rounded-lg bg-emerald-100 text-emerald-900 font-extrabold border border-emerald-300 tabular-nums whitespace-nowrap shrink-0">
                    ពិន្ទុសរុប៖ {toKhmerNum(totalEvalScore)} / {toKhmerNum(evalMaxScore)} ពិន្ទុ
                  </div>
                </div>
              </div>

              {/* Metadata Fields matching Official 89-Indicator Tool */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">ឈ្មោះគ្រូបង្រៀន *</label>
                  <select
                    value={evalTeacher}
                    onChange={(e) => onToolTeacherSelect(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
                  >
                    <option value="">-- ជ្រើសរើសគ្រូ --</option>
                    {evalTeacher &&
                      !staffList.some((s) => s.nameKh === evalTeacher) && (
                        <option value={evalTeacher}>{evalTeacher}</option>
                      )}
                    {staffList.map((s) => (
                      <option key={s.id} value={s.nameKh}>
                        {s.nameKh}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">ភេទ</label>
                  <input
                    type="text"
                    value={evalGender}
                    onChange={(e) => setEvalGender(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">បទពិសោធបង្រៀន</label>
                  <input
                    type="text"
                    value={evalExperience}
                    onChange={(e) => setEvalExperience(e.target.value)}
                    placeholder="ឧ. ៥ ឆ្នាំ"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">លេខទូរសព្ទ</label>
                  <input
                    type="text"
                    value={evalPhone}
                    onChange={(e) => setEvalPhone(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono-num"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">មុខវិជ្ជា *</label>
                  <input
                    type="text"
                    value={evalSubject}
                    onChange={(e) => setEvalSubject(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">ជំពូកទី</label>
                  <input
                    type="text"
                    value={evalChapter}
                    onChange={(e) => setEvalChapter(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">មេរៀនទី</label>
                  <input
                    type="text"
                    value={evalLessonNum}
                    onChange={(e) => setEvalLessonNum(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">ចំណងជើងមេរៀន</label>
                  <input
                    type="text"
                    value={evalLessonTitle}
                    onChange={(e) => setEvalLessonTitle(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">ថ្នាក់ទី *</label>
                  <input
                    type="text"
                    value={evalClass}
                    onChange={(e) => setEvalClass(e.target.value)}
                    placeholder="ឧ. 8A"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">សិស្សសរុប</label>
                  <input
                    type="number"
                    value={evalTotalStu}
                    onChange={(e) => setEvalTotalStu(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">សិស្សស្រី</label>
                  <input
                    type="number"
                    value={evalFemStu}
                    onChange={(e) => setEvalFemStu(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono-num"
                  />
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">អវត្តមាន</label>
                    <input
                      type="number"
                      value={evalAbsStu}
                      onChange={(e) => setEvalAbsStu(e.target.value)}
                      className="w-full px-2 py-1.5 border border-slate-300 rounded-lg bg-white font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">ស្រី</label>
                    <input
                      type="number"
                      value={evalAbsFem}
                      onChange={(e) => setEvalAbsFem(e.target.value)}
                      className="w-full px-2 py-1.5 border border-slate-300 rounded-lg bg-white font-mono-num"
                    />
                  </div>
                </div>

                <div>
                  <KhmerDateInput
                    dateValue={evalDate}
                    dateLabel="កាលបរិច្ឆេទ *"
                    showLunarAndSolarInputs={false}
                    compact
                    onChange={(next) => setEvalDate(next.date)}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">រយៈពេល</label>
                  <input
                    type="text"
                    value={evalDuration}
                    onChange={(e) => setEvalDuration(e.target.value)}
                    placeholder="៥០ នាទី"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">ចាប់ពីម៉ោង</label>
                  <input
                    type="time"
                    value={evalStart}
                    onChange={(e) => setEvalStart(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">ដល់ម៉ោង</label>
                  <input
                    type="time"
                    value={evalEnd}
                    onChange={(e) => setEvalEnd(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono-num"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">ក្រុមអធិការកិច្ច</label>
                  <input
                    type="text"
                    value={evalGroup}
                    onChange={(e) => setEvalGroup(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">អ្នកសង្កេតការបង្រៀន</label>
                  <input
                    type="text"
                    value={evalInspector}
                    onChange={(e) => setEvalInspector(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
                  />
                </div>
              </div>

              {/* Official 89 Indicators Interactive Table */}
              <div className="overflow-x-auto rounded-xl border border-slate-300 bg-white">
                <table className="official-table text-xs">
                  <thead>
                    <tr>
                      <th rowSpan={2} className="w-44 bg-[#C5E0B3] text-slate-900">
                        ផ្នែកវាយតម្លៃ
                      </th>
                      <th rowSpan={2} className="bg-[#C5E0B3] text-slate-900">
                        សូចនាករវាយតម្លៃ
                      </th>
                      <th colSpan={2} className="bg-[#C5E0B3] text-slate-900 font-bold">
                        លទ្ធផលវាយតម្លៃ
                      </th>
                      <th rowSpan={2} className="w-52 bg-[#C5E0B3] text-slate-900">
                        យោបល់
                      </th>
                    </tr>
                    <tr>
                      <th className="w-16 bg-[#C5E0B3] text-slate-900 font-bold">ល្អ</th>
                      <th className="w-16 bg-[#C5E0B3] text-slate-900 font-bold">កែលម្អ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {evalActiveSections.map((sec) => {
                      if (sec.sec === 7 && sec.steps) {
                        const totalSec7Rows = sec.steps.reduce(
                          (acc, st) => acc + 1 + st.items.length,
                          0
                        );
                        let runningIdx = 0;
                        return (
                          <React.Fragment key={sec.sec}>
                            {sec.steps.map((st, sIdx) => {
                              const cKey = getSectionCommentKey(7, st.stepNum);
                              return (
                                <React.Fragment key={cKey}>
                                  <tr className="bg-emerald-50/50">
                                    {sIdx === 0 && (
                                      <td
                                        rowSpan={totalSec7Rows}
                                        className="font-bold bg-slate-50 align-top"
                                      >
                                        <div>{sec.title}</div>
                                        <div className="text-center text-emerald-800 mt-0.5">
                                          {sec.pointsLabel}
                                        </div>
                                      </td>
                                    )}
                                    <td className="font-bold text-slate-900">{st.title}</td>
                                    <td />
                                    <td />
                                    <td rowSpan={st.items.length + 1} className="align-top p-1.5">
                                      <textarea
                                        rows={Math.max(3, Math.min(8, st.items.length))}
                                        value={sectionComments[cKey] || ''}
                                        onChange={(e) =>
                                          setSectionComments((prev) => ({
                                            ...prev,
                                            [cKey]: e.target.value,
                                          }))
                                        }
                                        placeholder={`យោបល់ ${st.title}...`}
                                        className="w-full px-2 py-1.5 rounded border border-slate-200 text-[11px] bg-white"
                                      />
                                    </td>
                                  </tr>
                                  {st.items.map((lbl, itemIdx) => {
                                    const gIdx = runningIdx++;
                                    const k = `7-${gIdx}`;
                                    const cur = scoresMap[k] || { score: 'GOOD', comment: '' };
                                    return (
                                      <tr key={k}>
                                        <td className="pl-3">
                                          {itemIdx + 1}. {lbl}
                                        </td>
                                        <td className="text-center">
                                          <input
                                            type="radio"
                                            name={`score-${k}`}
                                            checked={cur.score === 'GOOD'}
                                            onChange={() =>
                                              setScoresMap((prev) => ({
                                                ...prev,
                                                [k]: { ...cur, score: 'GOOD' },
                                              }))
                                            }
                                          />
                                        </td>
                                        <td className="text-center">
                                          <input
                                            type="radio"
                                            name={`score-${k}`}
                                            checked={cur.score === 'IMPROVE'}
                                            onChange={() =>
                                              setScoresMap((prev) => ({
                                                ...prev,
                                                [k]: { ...cur, score: 'IMPROVE' },
                                              }))
                                            }
                                          />
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </React.Fragment>
                              );
                            })}
                          </React.Fragment>
                        );
                      }

                      const cKey = getSectionCommentKey(sec.sec);
                      return sec.items.map((lbl, idx) => {
                        const k = `${sec.sec}-${idx}`;
                        const cur = scoresMap[k] || { score: 'GOOD', comment: '' };
                        return (
                          <tr key={k}>
                            {idx === 0 && (
                              <td
                                rowSpan={sec.items.length}
                                className="font-bold bg-slate-50 align-top"
                              >
                                <div>{sec.title}</div>
                                <div className="text-center text-emerald-800 mt-0.5">
                                  {sec.pointsLabel}
                                </div>
                              </td>
                            )}
                            <td>
                              {idx + 1}. {lbl}
                            </td>
                            <td className="text-center">
                              <input
                                type="radio"
                                name={`score-${k}`}
                                checked={cur.score === 'GOOD'}
                                onChange={() =>
                                  setScoresMap((prev) => ({
                                    ...prev,
                                    [k]: { ...cur, score: 'GOOD' },
                                  }))
                                }
                              />
                            </td>
                            <td className="text-center">
                              <input
                                type="radio"
                                name={`score-${k}`}
                                checked={cur.score === 'IMPROVE'}
                                onChange={() =>
                                  setScoresMap((prev) => ({
                                    ...prev,
                                    [k]: { ...cur, score: 'IMPROVE' },
                                  }))
                                }
                              />
                            </td>
                            {idx === 0 && (
                              <td rowSpan={sec.items.length} className="align-top p-1.5">
                                <textarea
                                  rows={Math.max(3, Math.min(8, sec.items.length))}
                                  value={sectionComments[cKey] || ''}
                                  onChange={(e) =>
                                    setSectionComments((prev) => ({
                                      ...prev,
                                      [cKey]: e.target.value,
                                    }))
                                  }
                                  placeholder="យោបល់..."
                                  className="w-full px-2 py-1.5 rounded border border-slate-200 text-[11px] bg-white"
                                />
                              </td>
                            )}
                          </tr>
                        );
                      });
                    })}
                    <tr className="bg-[#A8D08D] text-slate-950 font-bold">
                      <td colSpan={2} className="text-right pr-3">
                        ពិន្ទុសរុប ({toKhmerNum(evalMaxScore)})
                      </td>
                      <td colSpan={3} className="text-center tabular-nums">
                        {toKhmerNum(totalEvalScore)} / {toKhmerNum(evalMaxScore)} ពិន្ទុ
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ✍ អនុសាសន៍៖
                  </label>
                  <textarea
                    rows={3}
                    value={evalRecs}
                    onChange={(e) => setEvalRecs(e.target.value)}
                    placeholder="អនុសាសន៍អធិការកិច្ចរួម..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    💬 យោបល់គ្រូបង្រៀន
                  </label>
                  <textarea
                    rows={3}
                    value={evalTeacherComment}
                    onChange={(e) => setEvalTeacherComment(e.target.value)}
                    placeholder="យោបល់របស់គ្រូបង្រៀនក្រោយទទួលអធិការកិច្ច..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={evalSaving}
                    className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white px-4 py-2 rounded-xl font-bold"
                  >
                    <Save className="w-4 h-4" />
                    <span>
                      {evalSaving
                        ? 'កំពុងរក្សាទុក...'
                        : evalId
                        ? 'កែប្រែឧបករណ៍ ៨៩ សូចនាករ'
                        : 'រក្សាទុកឧបករណ៍ ៨៩ សូចនាករ'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={resetToolForm}
                    className="inline-flex items-center gap-1.5 bg-slate-200 hover:bg-slate-300 text-slate-800 px-4 py-2 rounded-xl font-semibold"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>បង្កើតថ្មី</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEvalPrintRec(buildCurrentEvaluationSnapshot())}
                    className="inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl font-bold"
                  >
                    <Printer className="w-4 h-4" />
                    <span>បោះពុម្ពឧបករណ៍ / PDF (A4)</span>
                  </button>
                </div>
                <ExportActionBar
                  compact
                  onExportExcel={handleExportSingleToolExcel}
                  showImport={canImport}
                  onImportExcelFile={handleImportSingleToolExcel}
                  importLabel="នាំចូល ៨៩ សូចនាករ"
                  fileName={`ឧបករណ៍អធិការកិច្ច_${evalTeacher || 'Template'}`}
                  shareTitle={`ឧបករណ៍អធិការកិច្ច — ${evalTeacher || 'គ្រូបង្រៀន'}`}
                  shareText={`ពិន្ទុសរុប ${toKhmerNum(totalEvalScore)} / ៨៩ ពិន្ទុ`}
                  clearModuleKey="tech_inspect_evaluations"
                  clearModuleLabel="លទ្ធផលអធិការកិច្ច ៨៩ សូចនាករ"
                  userForClear={user}
                  clearAuth={{
                    isAdmin: user.isAdmin,
                    canTechInspect: user.canTechInspect,
                    canInspect: user.canInspect,
                    canManage: canImport,
                  }}
                  canClearOnExport={canImport}
                  onAfterClear={loadData}
                />
              </div>
            </form>

            {/* Saved Inspections History Table */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-bold text-xs text-slate-800">
                  📋 ប្រវត្តិអធិការកិច្ច ៨៩ សូចនាករ ({toKhmerNum(inspections.length)} កំណត់ត្រា)
                </h4>
                <ExportActionBar
                  compact
                  onExportExcel={handleExportEvaluationsExcel}
                  showImport={canImport}
                  onImportExcelFile={handleImportEvaluationsExcel}
                  printRef={evalHistoryRef}
                  fileName={`ប្រវត្តិអធិការកិច្ច_89សូចនាករ_${getTodayYMDLocal()}`}
                  orientation="landscape"
                  shareTitle="ប្រវត្តិអធិការកិច្ច ៨៩ សូចនាករ"
                  shareText={`ចំនួនកំណត់ត្រាសរុប ${toKhmerNum(inspections.length)}`}
                  clearModuleKey="tech_inspect_evaluations"
                  clearModuleLabel="លទ្ធផលអធិការកិច្ច ៨៩ សូចនាករ"
                  userForClear={user}
                  clearAuth={{
                    isAdmin: user.isAdmin,
                    canTechInspect: user.canTechInspect,
                    canInspect: user.canInspect,
                    canManage: canImport,
                  }}
                  canClearOnExport={canImport}
                  onAfterClear={loadData}
                />
              </div>
              <div ref={evalHistoryRef} className="overflow-x-auto border border-slate-200 rounded-xl bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 border-b border-slate-200">
                    <tr>
                      <th className="p-2.5">ថ្ងៃ</th>
                      <th className="p-2.5">ឈ្មោះគ្រូ</th>
                      <th className="p-2.5 text-center">ថ្នាក់</th>
                      <th className="p-2.5">មុខវិជ្ជា</th>
                      <th className="p-2.5 text-center">ក្រុម</th>
                      <th className="p-2.5 text-center">ពិន្ទុ (/៨៩)</th>
                      <th className="p-2.5 text-center w-44">សកម្មភាព</th>
                    </tr>
                  </thead>
                <tbody className="divide-y divide-slate-100">
                  {inspections.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-4 text-center text-slate-400">
                        មិនទាន់មានកំណត់ត្រាអធិការកិច្ចទេ
                      </td>
                    </tr>
                  ) : (
                    inspections.map((it) => (
                      <tr key={it.id} className="hover:bg-slate-50">
                        <td className="p-2.5 font-mono-num">{it.date}</td>
                        <td className="p-2.5 font-bold">{it.teacherName}</td>
                        <td className="p-2.5 text-center font-semibold">{it.gradeClass}</td>
                        <td className="p-2.5">{it.subject}</td>
                        <td className="p-2.5 text-center">{it.inspectGroup}</td>
                        <td className="p-2.5 text-center font-bold text-emerald-700 tabular-nums">
                          {toKhmerNum(it.totalScore)} / {toKhmerNum(getEvalMaxScore(it))}
                        </td>
                        <td className="p-2.5 text-center space-x-1">
                          <button
                            type="button"
                            onClick={() => handleEditEvaluation(it)}
                            className="bg-amber-500 hover:bg-amber-600 text-white px-2 py-1 rounded text-[10px] font-semibold"
                          >
                            កែ/មើល
                          </button>
                          <button
                            type="button"
                            onClick={() => setEvalPrintRec(it)}
                            className="bg-indigo-600 hover:bg-indigo-700 text-white px-2 py-1 rounded text-[10px] font-semibold"
                          >
                            🖨️ PDF
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteEvaluation(it.id)}
                            className="bg-red-500 hover:bg-red-600 text-white px-2 py-1 rounded text-[10px] font-semibold"
                          >
                            លុប
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ============================================================
            SUBTAB 4: របាយការណ៍អធិការកិច្ច (v6 Teacher Filter + Editable Summaries + Save + A4 Preview + PDF/Excel)
           ============================================================ */}
        {subTab === 'rep' && (
          <div className="space-y-4">
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-end justify-between gap-2.5 border-b border-slate-200 pb-3">
                <div className="flex flex-wrap items-end gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      👩‍🏫 ជ្រើសរើសឈ្មោះគ្រូ (ទាញពីផែនការ និងសូចនាករ)
                    </label>
                    <select
                      value={reportTeacherFilter}
                      onChange={(e) => setReportTeacherFilter(e.target.value)}
                      className="px-3 py-1.5 rounded-xl border border-amber-300 bg-white font-bold min-w-[210px]"
                    >
                      <option value="ALL">
                        -- គ្រូបង្រៀនទាំងអស់ ({toKhmerNum(teacherOptionsFromPlansAndIndicators.length)} នាក់) --
                      </option>
                      {teacherOptionsFromPlansAndIndicators.map((tName) => (
                        <option key={tName} value={tName}>
                          {tName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ប្រចាំខែ</label>
                    <select
                      value={reportMonth}
                      onChange={(e) => setReportMonth(e.target.value)}
                      className="px-3 py-1.5 border border-slate-300 rounded-xl bg-white font-semibold"
                    >
                      <option value="ALL">គ្រប់ខែ</option>
                      {KH_MONTHS.map((m, idx) => (
                        <option key={m} value={String(idx + 1)}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ឆ្នាំ</label>
                    <select
                      value={reportYear}
                      onChange={(e) => setReportYear(e.target.value)}
                      className="px-3 py-1.5 border border-slate-300 rounded-xl bg-white font-semibold tabular-nums"
                    >
                      <option value="2025">២០២៥</option>
                      <option value="2026">២០២៦</option>
                      <option value="2027">២០២៧</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => applyAutoSummary(filteredReportInspections)}
                    className="inline-flex items-center gap-1 bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 rounded-xl font-semibold"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>បូកសរុបស្វ័យប្រវត្តិពីឧបករណ៍</span>
                  </button>
                  <button
                    type="button"
                    disabled={repSaving}
                    onClick={handleSaveMonthlyReport}
                    className="inline-flex items-center gap-1 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white px-3.5 py-1.5 rounded-xl font-bold"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{repSaving ? 'កំពុងរក្សាទុក...' : 'រក្សាទុករបាយការណ៍'}</span>
                  </button>
                  <ExportActionBar
                    onExportExcel={() => {
                      if (!filteredReportInspections.length) {
                        notify('គ្មានទិន្នន័យរបាយការណ៍សម្រាប់ទាញចេញទេ!', 'warning');
                        return;
                      }
                      const rows = filteredReportInspections.map((r, i) => ({
                        'ល.រ': i + 1,
                        ឈ្មោះគ្រូ: r.teacherName,
                        ភេទ: r.gender,
                        ថ្នាក់ទី: r.gradeClass,
                        មុខវិជ្ជា: r.subject,
                        កាលបរិច្ឆេទ: r.date,
                        ក្រុមអធិការកិច្ច: r.inspectGroup,
                        ពិន្ទុ: `${r.totalScore}/${getEvalMaxScore(r)}`,
                        អនុសាសន៍: r.recommendations,
                      }));
                      exportObjectsToExcel(
                        rows,
                        'InspectionReport',
                        `របាយការណ៍អធិការកិច្ច_${reportMonth}_${reportYear}.xlsx`
                      );
                    }}
                    showImport={canImport}
                    onImportExcelFile={handleImportEvaluationsExcel}
                    printRef={reportPdfRef}
                    fileName={`របាយការណ៍អធិការកិច្ច_${reportMonth}_${reportYear}`}
                    orientation="portrait"
                    shareTitle={`របាយការណ៍អធិការកិច្ច (${reportMonth}/${reportYear})`}
                    shareText={`ចុះអធិការកិច្ចសរុប ${toKhmerNum(reportStats.totalVisits)} លើក`}
                    clearModuleKey="tech_inspect_reports"
                    clearModuleLabel="របាយការណ៍អធិការកិច្ច"
                    userForClear={user}
                    clearAuth={{
                      isAdmin: user.isAdmin,
                      canTechInspect: user.canTechInspect,
                      canInspect: user.canInspect,
                      canManage: canImport,
                    }}
                    canClearOnExport={canImport}
                    onAfterClear={loadData}
                  />
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 bg-slate-700 hover:bg-slate-800 text-white px-3 py-1.5 rounded-xl font-bold"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>បោះពុម្ព</span>
                  </button>
                </div>
              </div>

              {/* Editable 3-Section Summaries & Priority Recs */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ១. រដ្ឋបាលថ្នាក់រៀន — ចំណុចគួរកែលម្អ
                  </label>
                  <textarea
                    rows={2}
                    value={repS1Imp}
                    onChange={(e) => setRepS1Imp(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ១. រដ្ឋបាលថ្នាក់រៀន — ចំណុចល្អ
                  </label>
                  <textarea
                    rows={2}
                    value={repS1Good}
                    onChange={(e) => setRepS1Good(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ២. រដ្ឋបាលគ្រូ — ចំណុចគួរកែលម្អ
                  </label>
                  <textarea
                    rows={2}
                    value={repS2Imp}
                    onChange={(e) => setRepS2Imp(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ២. រដ្ឋបាលគ្រូ — ចំណុចល្អ
                  </label>
                  <textarea
                    rows={2}
                    value={repS2Good}
                    onChange={(e) => setRepS2Good(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ៣. ដំណើរការមេរៀន — ចំណុចគួរកែលម្អ
                  </label>
                  <textarea
                    rows={2}
                    value={repS3Imp}
                    onChange={(e) => setRepS3Imp(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ៣. ដំណើរការមេរៀន — ចំណុចល្អ
                  </label>
                  <textarea
                    rows={2}
                    value={repS3Good}
                    onChange={(e) => setRepS3Good(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  ✍ អនុសាសន៍អធិការកិច្ចជាអាទិភាព
                </label>
                <textarea
                  rows={3}
                  value={repPriorityRecs}
                  onChange={(e) => setRepPriorityRecs(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                <div className="sm:col-span-2">
                  <KhmerDateInput
                    dateValue={repRefDate}
                    lunarValue={repLunarDate}
                    solarValue={repSignDate}
                    placeShort={orgInfo.placeShort}
                    dateLabel="រើសកាលបរិច្ឆេទរបាយការណ៍"
                    lunarLabel="ថ្ងៃចន្ទគតិ / ព.ស."
                    solarLabel="ថ្ងៃទីខែឆ្នាំ"
                    compact
                    onChange={(next) => {
                      setRepRefDate(next.date);
                      setRepLunarDate(next.lunarDate);
                      setRepSignDate(next.solarDate);
                    }}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    តួនាទីចុះហត្ថលេខា
                  </label>
                  <input
                    type="text"
                    value={repChairTitle}
                    onChange={(e) => setRepChairTitle(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
              </div>
            </div>

            {/* Live Official A4 Monthly Report Preview */}
            <div
              ref={reportPdfRef}
              className={`${
                !evalPrintRec ? 'print-target' : ''
              } bg-white border border-slate-300 rounded-xl p-5 md:p-6 overflow-x-auto text-slate-900 space-y-3`}
            >
              <div className="text-center font-muol text-xs md:text-sm space-y-0.5">
                <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
                <div>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
              </div>

              <div className="text-[11.5px] leading-relaxed font-semibold">
                <div>មន្ទីរអប់រំ យុវជន និងកីឡា {orgInfo.province}</div>
                <div>{parentOrgLine}</div>
                <div>{orgInfo.orgName}</div>
              </div>

              <div className="text-center font-bold text-[13.5px]">
                របាយការណ៍អធិការកិច្ចថ្នាក់រៀន{' '}
                {reportMonth === 'ALL'
                  ? 'ប្រចាំឆ្នាំ'
                  : `ប្រចាំខែ ${KH_MONTHS[(parseInt(reportMonth, 10) || 1) - 1]}`}{' '}
                ឆ្នាំ{toKhmerNum(reportYear)}
                {reportTeacherFilter !== 'ALL' ? ` — គ្រូបង្រៀន៖ ${reportTeacherFilter}` : ''}
              </div>

              <div className="flex flex-wrap items-center gap-4 text-[11.5px] font-bold text-blue-900">
                <span>
                  សរុបចុះអធិការកិច្ច
                  {reportMonth === 'ALL'
                    ? `ក្នុងឆ្នាំ${toKhmerNum(reportYear)}`
                    : `ក្នុងខែ${KH_MONTHS[(parseInt(reportMonth, 10) || 1) - 1]} ឆ្នាំ${toKhmerNum(
                        reportYear
                      )}`}
                  ៖ ចំនួន {toKhmerNum(reportStats.totalVisits)} លើក (គ្រូសរុប{' '}
                  {toKhmerNum(reportStats.uniqueCount)} នាក់, ស្រី {toKhmerNum(reportStats.femCount)}{' '}
                  នាក់)
                </span>
                <span className="text-slate-600 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5 inline text-emerald-600 mr-1" />
                  ផែនការក្នុងបញ្ជី៖ {toKhmerNum(filteredReportPlans.length)} លើក
                </span>
              </div>

              <table className="official-table text-[11px]">
                <thead>
                  <tr>
                    <th className="w-10">ល.រ</th>
                    <th>
                      គោត្តនាម-នាម
                      <br />
                      គ្រូបង្រៀន
                    </th>
                    <th className="w-12">ភេទ</th>
                    <th className="w-16">ថ្នាក់ទី</th>
                    <th>មុខវិជ្ជា</th>
                    <th>កាលបរិច្ឆេទ</th>
                    <th>
                      ក្រុម
                      <br />
                      អធិការកិច្ច
                    </th>
                    <th>
                      ពិន្ទុ
                      <br />
                      អធិការកិច្ច
                    </th>
                    <th>ផ្សេងៗ</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReportInspections.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="text-center py-4 text-slate-400">
                        មិនទាន់មានទិន្នន័យអធិការកិច្ចក្នុងខែនេះទេ
                      </td>
                    </tr>
                  ) : (
                    filteredReportInspections.map((it, idx) => (
                      <tr key={it.id}>
                        <td className="text-center">{toKhmerNum(idx + 1)}</td>
                        <td className="font-semibold">{it.teacherName}</td>
                        <td className="text-center">{it.gender}</td>
                        <td className="text-center">{it.gradeClass}</td>
                        <td className="text-center">{it.subject}</td>
                        <td className="text-center font-mono-num">{it.date}</td>
                        <td className="text-center">{it.inspectGroup}</td>
                        <td className="text-center font-bold tabular-nums">
                          {toKhmerNum(it.totalScore)}/{toKhmerNum(getEvalMaxScore(it))}
                        </td>
                        <td />
                      </tr>
                    ))
                  )}
                </tbody>
              </table>

              <table className="official-table text-[11px]">
                <thead>
                  <tr>
                    <th className="w-40">សូចនាករអធិការកិច្ច</th>
                    <th>ចំណុចគួរកែលម្អ</th>
                    <th>ចំណុចល្អ</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="font-bold">១. រដ្ឋបាលថ្នាក់រៀន</td>
                    <td className="whitespace-pre-line">{repS1Imp || '-'}</td>
                    <td className="whitespace-pre-line">{repS1Good || '-'}</td>
                  </tr>
                  <tr>
                    <td className="font-bold">២. រដ្ឋបាលគ្រូ</td>
                    <td className="whitespace-pre-line">{repS2Imp || '-'}</td>
                    <td className="whitespace-pre-line">{repS2Good || '-'}</td>
                  </tr>
                  <tr>
                    <td className="font-bold">៣. ដំណើរការមេរៀន</td>
                    <td className="whitespace-pre-line">{repS3Imp || '-'}</td>
                    <td className="whitespace-pre-line">{repS3Good || '-'}</td>
                  </tr>
                </tbody>
              </table>

              <div className="text-[11.5px] border border-slate-700 p-2.5 rounded">
                <div className="font-bold">✍ អនុសាសន៍អធិការកិច្ចជាអាទិភាព</div>
                <div className="whitespace-pre-line mt-1">{repPriorityRecs || '-'}</div>
              </div>

              <div className="text-right text-[11.5px] pr-6 pt-2">
                <div>{repLunarDate}</div>
                <div>{repSignDate}</div>
                <div className="font-bold mt-1 pr-10">{repChairTitle}</div>
                <StaffSignatureBlock
                  signerName={user.nameKh}
                  staffList={staffList}
                  compact
                  align="right"
                  className="pr-4"
                />
                <div className="font-semibold pr-10">{user.nameKh}</div>
              </div>
            </div>
          </div>
        )}
      </section>
        </>
      )}

      {/* ============================================================
          MODAL: ទម្រង់ A4 បោះពុម្ពឧបករណ៍អធិការកិច្ច ៨៩ សូចនាករ
         ============================================================ */}
      {evalPrintRec && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden">
            <div className="no-print flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 bg-slate-50">
              <div className="font-bold text-sm text-slate-900">
                🖨️ ទម្រង់ឧបករណ៍អធិការកិច្ចថ្នាក់រៀន (A4) — {evalPrintRec.teacherName || 'គ្រូបង្រៀន'}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ExportActionBar
                  compact
                  onExportExcel={() => {
                    const isHr =
                      evalPrintRec.isHomeroomTeacher !== false &&
                      getEvalMaxScore(evalPrintRec) !== TI_89_NON_HOMEROOM_MAX_SCORE;
                    const rows = getSectionsForTeacher(isHr).flatMap((sec) => {
                      if (sec.sec === 7 && sec.steps) {
                        let rIdx = 0;
                        return sec.steps.flatMap((st) =>
                          st.items.map((lbl, i) => {
                            const globalIdx = rIdx++;
                            const m = (evalPrintRec.indicators || []).find(
                              (x) => x.section === 7 && x.index === globalIdx
                            );
                            const cKey = getSectionCommentKey(7, st.stepNum);
                            return {
                              ផ្នែក: `${sec.title} (${st.title})`,
                              សូចនាករ: `${i + 1}. ${lbl}`,
                              លទ្ធផល: m?.score === 'IMPROVE' ? 'កែលម្អ' : 'ល្អ',
                              យោបល់:
                                evalPrintRec.sectionComments?.[cKey] ||
                                m?.comment ||
                                '',
                            };
                          })
                        );
                      }
                      const cKey = getSectionCommentKey(sec.sec);
                      return sec.items.map((lbl, idx) => {
                        const m = (evalPrintRec.indicators || []).find(
                          (x) => x.section === sec.sec && x.index === idx
                        );
                        return {
                          ផ្នែក: sec.title,
                          សូចនាករ: `${idx + 1}. ${lbl}`,
                          លទ្ធផល: m?.score === 'IMPROVE' ? 'កែលម្អ' : 'ល្អ',
                          យោបល់:
                            evalPrintRec.sectionComments?.[cKey] ||
                            m?.comment ||
                            '',
                        };
                      });
                    });
                    exportObjectsToExcel(
                      rows,
                      'Evaluation89',
                      `ឧបករណ៍អធិការកិច្ច_${evalPrintRec.teacherName || 'Evaluation'}.xlsx`
                    );
                  }}
                  printRef={evalPrintModalRef}
                  fileName={`ឧបករណ៍អធិការកិច្ច_${evalPrintRec.teacherName || 'Evaluation'}`}
                  orientation="portrait"
                  shareTitle={`ឧបករណ៍អធិការកិច្ច — ${evalPrintRec.teacherName || 'គ្រូបង្រៀន'}`}
                  shareText={`ពិន្ទុសរុប ${toKhmerNum(evalPrintRec.totalScore)}/${toKhmerNum(
                    getEvalMaxScore(evalPrintRec)
                  )} • ${evalPrintRec.gradeClass} (${evalPrintRec.subject})`}
                  clearModuleKey="tech_inspect_evaluations"
                  clearModuleLabel="លទ្ធផលអធិការកិច្ច ៨៩ សូចនាករ"
                  userForClear={user}
                  clearAuth={{
                    isAdmin: user.isAdmin,
                    canTechInspect: user.canTechInspect,
                    canInspect: user.canInspect,
                    canManage: canImport,
                  }}
                  canClearOnExport={canImport}
                  onAfterClear={() => {
                    setEvalPrintRec(null);
                    loadData();
                  }}
                />
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 bg-slate-700 hover:bg-slate-800 text-white px-3 py-1.5 rounded-lg text-xs font-bold"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>បោះពុម្ព</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEvalPrintRec(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto p-5 bg-slate-100">
              <div
                ref={evalPrintModalRef}
                className="print-target bg-white border border-slate-300 rounded-xl p-6 text-slate-900"
              >
                <InspectionTool89PrintSheet
                  record={evalPrintRec}
                  orgInfo={orgInfo}
                  parentOrgLine={parentOrgLine}
                  staffList={staffList}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
