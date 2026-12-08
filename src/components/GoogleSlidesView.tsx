import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  Copy,
  ExternalLink,
  FilePlus2,
  FolderOpen,
  Layers,
  LogOut,
  Plus,
  Presentation,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AttendanceRecord,
  Employee,
  LeaveRecord,
  MeetingRecord,
  MissionRecord,
  OrgInfo,
  StudentMonthlyEntry,
  StudentRecord,
  StudentScopeStats,
  UserSession,
} from '../types';
import { apiGet } from '../utils/api';
import {
  clearGoogleAccessToken,
  getGoogleAccessToken,
  googleSignIn,
  googleSignOut,
  initGoogleAuth,
} from '../utils/googleAuth';
import {
  addTextSlide,
  createBlankPresentation,
  createPresentationWithSlides,
  deleteSlide,
  duplicateSlide,
  extractPresentationId,
  getPresentation,
  getSlideThumbnailUrl,
  GoogleApiAuthError,
  listGooglePresentations,
  updateSlideTexts,
  type DrivePresentationFile,
  type PresentationDetail,
  type SlideDraftInput,
} from '../utils/googleSlidesApi';
import {
  getKhmerFormattedDates,
  getTodayYMDLocal,
  KH_MONTHS,
  toKhmerNum,
} from '../utils/khmer';
import { useUi } from './UiFeedback';
import { ModuleBackBar, ModuleLauncherGrid, type LauncherItem } from './ModuleLauncher';

interface GoogleSlidesViewProps {
  user: UserSession;
  orgInfo: OrgInfo;
  staffList: Employee[];
  attendance: AttendanceRecord[];
  leaves: LeaveRecord[];
  missions: MissionRecord[];
  todayMeetings: MeetingRecord[];
  studentStats: StudentScopeStats | null;
  externalSubTab?: string;
  externalSubTabSignal?: number;
  onSubTabChange?: (subTabId: string) => void;
}

type SlidesPanel = 'browser' | 'generator';
type DeckTemplate = 'overview' | 'attendance' | 'homeroom' | 'operations';

export function GoogleSlidesView({
  user,
  orgInfo,
  staffList,
  attendance,
  leaves,
  missions,
  todayMeetings,
  studentStats,
  externalSubTab,
  externalSubTabSignal,
  onSubTabChange,
}: GoogleSlidesViewProps) {
  const { notify, confirmAction } = useUi();

  // Google Auth State
  const [needsAuth, setNeedsAuth] = useState(true);
  const [googleUser, setGoogleUser] = useState<FirebaseUser | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Panel State
  const [panel, setPanel] = useState<SlidesPanel>(() =>
    externalSubTab === 'generator' ? 'generator' : 'browser'
  );
  const [showLauncher, setShowLauncher] = useState<boolean>(
    () => !(externalSubTabSignal && externalSubTabSignal > 0)
  );
  const prevExtSignalRef = useRef<number>(externalSubTabSignal || 0);

  useEffect(() => {
    const cur = externalSubTabSignal || 0;
    if (cur === prevExtSignalRef.current) return;
    prevExtSignalRef.current = cur;
    if (cur === 0) {
      setShowLauncher(true);
      return;
    }
    if (externalSubTab === 'browser' || externalSubTab === 'generator') {
      setPanel(externalSubTab);
      setShowLauncher(false);
    }
  }, [externalSubTabSignal, externalSubTab]);

  useEffect(() => {
    onSubTabChange?.(panel);
  }, [panel, onSubTabChange]);

  // Drive Presentations List State
  const [files, setFiles] = useState<DrivePresentationFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [fileSearch, setFileSearch] = useState('');
  const [urlInput, setUrlInput] = useState('');

  // Create New Blank Presentation
  const [newDeckTitle, setNewDeckTitle] = useState(
    `${orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'} — បទបង្ហាញ ${getTodayYMDLocal()}`
  );
  const [creatingDeck, setCreatingDeck] = useState(false);

  // Active Presentation & Slide State
  const [activeDeck, setActiveDeck] = useState<PresentationDetail | null>(null);
  const [selectedSlideId, setSelectedSlideId] = useState<string>('');
  const [loadingDeck, setLoadingDeck] = useState(false);
  const [savingSlide, setSavingSlide] = useState(false);

  // Selected Slide Thumbnail & Text Edits
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
  const [loadingThumb, setLoadingThumb] = useState(false);
  const [draftTexts, setDraftTexts] = useState<Record<string, string>>({});

  // Add New Slide Form
  const [showAddSlide, setShowAddSlide] = useState(false);
  const [newSlideTitle, setNewSlideTitle] = useState('');
  const [newSlideBody, setNewSlideBody] = useState('');

  // School Report Deck Generator State
  const [template, setTemplate] = useState<DeckTemplate>('overview');
  const [academicYear, setAcademicYear] = useState('2025-2026');
  const [selectedMonth, setSelectedMonth] = useState(String(new Date().getMonth() + 1));
  const [generatingDeck, setGeneratingDeck] = useState(false);

  const officialDtFmt = useMemo(
    () => getKhmerFormattedDates(undefined, orgInfo.placeShort),
    [orgInfo.placeShort]
  );

  const activeSlide = useMemo(() => {
    if (!activeDeck) return null;
    return (
      activeDeck.slides.find((s) => s.objectId === selectedSlideId) ||
      activeDeck.slides[0] ||
      null
    );
  }, [activeDeck, selectedSlideId]);

  const hasUnsavedText = useMemo(() => {
    if (!activeSlide) return false;
    return activeSlide.textElements.some((el) => {
      const draft = draftTexts[el.objectId];
      return draft !== undefined && draft !== el.text;
    });
  }, [activeSlide, draftTexts]);

  const handleAuthExpired = useCallback(
    (customMsg?: string) => {
      clearGoogleAccessToken();
      setNeedsAuth(true);
      setGoogleUser(null);
      notify(
        customMsg ||
          'សម័យចូលប្រើប្រាស់ Google បានផុតកំណត់ សូមចុច Sign in with Google ម្ដងទៀត!',
        'warning'
      );
    },
    [notify]
  );

  const loadDrivePresentations = useCallback(
    async (query = '') => {
      const token = await getGoogleAccessToken();
      if (!token) {
        setNeedsAuth(true);
        return;
      }
      setLoadingFiles(true);
      try {
        const list = await listGooglePresentations(token, query);
        setFiles(list);
      } catch (err: any) {
        if (err instanceof GoogleApiAuthError) {
          handleAuthExpired(err.message);
        } else {
          notify(err?.message || 'មិនអាចទាញបញ្ជី Google Slides បានទេ!', 'error');
        }
      } finally {
        setLoadingFiles(false);
      }
    },
    [handleAuthExpired, notify]
  );

  useEffect(() => {
    const unsub = initGoogleAuth(
      (gUser) => {
        setGoogleUser(gUser);
        setNeedsAuth(false);
        loadDrivePresentations('');
      },
      () => {
        setGoogleUser(null);
        setNeedsAuth(true);
      }
    );
    return () => unsub();
  }, [loadDrivePresentations]);

  // Sync draft text inputs when switching selected slide
  useEffect(() => {
    if (!activeSlide) {
      setDraftTexts({});
      setThumbnailUrl(null);
      return;
    }
    const nextDrafts: Record<string, string> = {};
    activeSlide.textElements.forEach((el) => {
      nextDrafts[el.objectId] = el.text;
    });
    setDraftTexts(nextDrafts);
  }, [activeSlide]);

  // Fetch thumbnail preview for the active slide
  useEffect(() => {
    let cancelled = false;
    const fetchThumb = async () => {
      if (!activeDeck || !activeSlide) {
        setThumbnailUrl(null);
        return;
      }
      const token = await getGoogleAccessToken();
      if (!token) return;
      setLoadingThumb(true);
      try {
        const url = await getSlideThumbnailUrl(
          token,
          activeDeck.presentationId,
          activeSlide.objectId
        );
        if (!cancelled) setThumbnailUrl(url);
      } catch (err: any) {
        if (!cancelled && err instanceof GoogleApiAuthError) {
          handleAuthExpired(err.message);
        }
      } finally {
        if (!cancelled) setLoadingThumb(false);
      }
    };
    fetchThumb();
    return () => {
      cancelled = true;
    };
  }, [activeDeck?.presentationId, activeSlide?.objectId, handleAuthExpired]);

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    try {
      const res = await googleSignIn();
      if (res) {
        setGoogleUser(res.user);
        setNeedsAuth(false);
        notify(
          `ភ្ជាប់គណនី Google ជោគជ័យ (${res.user.email || res.user.displayName || 'Google'})!`,
          'success'
        );
        await loadDrivePresentations('');
      }
    } catch (err: any) {
      if (err?.code === 'auth/popup-closed-by-user') {
        notify('បានបោះបង់ការចូលគណនី Google។', 'info');
      } else {
        notify(err?.message || 'មិនអាចភ្ជាប់គណនី Google បានទេ!', 'error');
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    await googleSignOut();
    setGoogleUser(null);
    setNeedsAuth(true);
    setFiles([]);
    setActiveDeck(null);
    setSelectedSlideId('');
    setThumbnailUrl(null);
    setDraftTexts({});
    notify('បានផ្តាច់ការភ្ជាប់គណនី Google រួចរាល់!', 'info');
  };

  const openPresentation = useCallback(
    async (presentationId: string) => {
      const token = await getGoogleAccessToken();
      if (!token) {
        setNeedsAuth(true);
        return;
      }
      setLoadingDeck(true);
      try {
        const detail = await getPresentation(token, presentationId);
        setActiveDeck(detail);
        setSelectedSlideId(detail.slides[0]?.objectId || '');
        setShowAddSlide(false);
      } catch (err: any) {
        if (err instanceof GoogleApiAuthError) {
          handleAuthExpired(err.message);
        } else {
          notify(err?.message || 'មិនអាចបើកបទបង្ហាញ Google Slides នេះបានទេ!', 'error');
        }
      } finally {
        setLoadingDeck(false);
      }
    },
    [handleAuthExpired, notify]
  );

  const handleOpenByUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = extractPresentationId(urlInput);
    if (!id) {
      notify('សូមបញ្ចូលតំណភ្ជាប់ (URL) ឬ Presentation ID នៃ Google Slides!', 'warning');
      return;
    }
    await openPresentation(id);
  };

  const handleCreateBlankDeck = async () => {
    const token = await getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    const title = newDeckTitle.trim() || `${orgInfo.orgName} — បទបង្ហាញ`;
    const ok = await confirmAction(
      `តើអ្នកចង់បង្កើតឯកសារ Google Slides ថ្មីឈ្មោះ «${title}» នៅក្នុង Google Drive របស់អ្នកមែនទេ?`,
      'បង្កើត Google Slides ថ្មី',
      false
    );
    if (!ok) return;

    setCreatingDeck(true);
    try {
      const created = await createBlankPresentation(token, title);
      notify(`បានបង្កើត Google Slides «${created.title}» ជោគជ័យ!`, 'success');
      await loadDrivePresentations(fileSearch);
      setActiveDeck(created);
      setSelectedSlideId(created.slides[0]?.objectId || '');
      setPanel('browser');
    } catch (err: any) {
      if (err instanceof GoogleApiAuthError) {
        handleAuthExpired(err.message);
      } else {
        notify(err?.message || 'មិនអាចបង្កើត Google Slides ថ្មីបានទេ!', 'error');
      }
    } finally {
      setCreatingDeck(false);
    }
  };

  const handleSaveSlideText = async () => {
    if (!activeDeck || !activeSlide) return;
    const token = await getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    const updates = activeSlide.textElements
      .map((el) => ({
        objectId: el.objectId,
        previousText: el.text,
        nextText: draftTexts[el.objectId] ?? el.text,
      }))
      .filter((u) => u.previousText !== u.nextText);

    if (updates.length === 0) {
      notify('មិនមានការកែប្រែអក្សរនៅលើស្លាយនេះទេ។', 'info');
      return;
    }

    const ok = await confirmAction(
      `តើអ្នកពិតជាចង់រក្សាទុកការកែប្រែអក្សរចំនួន ${toKhmerNum(updates.length)} ប្រអប់ នៅលើស្លាយទី ${toKhmerNum(activeSlide.index + 1)} ក្នុងឯកសារ «${activeDeck.title}» មែនទេ?`,
      'បញ្ជាក់ការកែប្រែ Google Slides',
      false
    );
    if (!ok) return;

    setSavingSlide(true);
    try {
      const updated = await updateSlideTexts(token, activeDeck.presentationId, updates);
      setActiveDeck(updated);
      notify('បានរក្សាទុកការកែប្រែទៅ Google Slides ជោគជ័យ!', 'success');
    } catch (err: any) {
      if (err instanceof GoogleApiAuthError) {
        handleAuthExpired(err.message);
      } else {
        notify(err?.message || 'មិនអាចរក្សាទុកការកែប្រែស្លាយបានទេ!', 'error');
      }
    } finally {
      setSavingSlide(false);
    }
  };

  const handleAddSlide = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDeck) return;
    const token = await getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    const slideTitle = newSlideTitle.trim() || 'ចំណងជើងស្លាយថ្មី';
    const ok = await confirmAction(
      `តើអ្នកចង់បន្ថែមស្លាយថ្មី «${slideTitle}» ទៅក្នុងបទបង្ហាញ «${activeDeck.title}» មែនទេ?`,
      'បន្ថែមស្លាយថ្មី',
      false
    );
    if (!ok) return;

    setSavingSlide(true);
    try {
      const updated = await addTextSlide(
        token,
        activeDeck.presentationId,
        slideTitle,
        newSlideBody.trim()
      );
      setActiveDeck(updated);
      const lastSlide = updated.slides[updated.slides.length - 1];
      if (lastSlide) setSelectedSlideId(lastSlide.objectId);
      setNewSlideTitle('');
      setNewSlideBody('');
      setShowAddSlide(false);
      notify('បានបន្ថែមស្លាយថ្មីជោគជ័យ!', 'success');
    } catch (err: any) {
      if (err instanceof GoogleApiAuthError) {
        handleAuthExpired(err.message);
      } else {
        notify(err?.message || 'មិនអាចបន្ថែមស្លាយថ្មីបានទេ!', 'error');
      }
    } finally {
      setSavingSlide(false);
    }
  };

  const handleDuplicateSlide = async () => {
    if (!activeDeck || !activeSlide) return;
    const token = await getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    const ok = await confirmAction(
      `តើអ្នកចង់ចម្លង (Duplicate) ស្លាយទី ${toKhmerNum(activeSlide.index + 1)} «${activeSlide.title}» ក្នុងបទបង្ហាញ «${activeDeck.title}» មែនទេ?`,
      'ចម្លងស្លាយ',
      false
    );
    if (!ok) return;

    setSavingSlide(true);
    try {
      const updated = await duplicateSlide(token, activeDeck.presentationId, activeSlide.objectId);
      setActiveDeck(updated);
      const nextSlide = updated.slides[activeSlide.index + 1] || updated.slides[0];
      if (nextSlide) setSelectedSlideId(nextSlide.objectId);
      notify('បានចម្លងស្លាយជោគជ័យ!', 'success');
    } catch (err: any) {
      if (err instanceof GoogleApiAuthError) {
        handleAuthExpired(err.message);
      } else {
        notify(err?.message || 'មិនអាចចម្លងស្លាយបានទេ!', 'error');
      }
    } finally {
      setSavingSlide(false);
    }
  };

  const handleDeleteSlide = async () => {
    if (!activeDeck || !activeSlide) return;
    if (activeDeck.slides.length <= 1) {
      notify('មិនអាចលុបស្លាយចុងក្រោយបំផុតនៃបទបង្ហាញបានទេ!', 'warning');
      return;
    }
    const token = await getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    const ok = await confirmAction(
      `តើអ្នកពិតជាចង់លុបស្លាយទី ${toKhmerNum(activeSlide.index + 1)} «${activeSlide.title}» ចេញពីបទបង្ហាញ «${activeDeck.title}» មែនទេ? សកម្មភាពនេះមិនអាចត្រឡប់វិញបានទេ។`,
      'លុបស្លាយ Google Slides',
      true
    );
    if (!ok) return;

    setSavingSlide(true);
    try {
      const updated = await deleteSlide(token, activeDeck.presentationId, activeSlide.objectId);
      setActiveDeck(updated);
      const fallback =
        updated.slides[Math.min(activeSlide.index, updated.slides.length - 1)] ||
        updated.slides[0];
      setSelectedSlideId(fallback?.objectId || '');
      notify('បានលុបស្លាយជោគជ័យ!', 'success');
    } catch (err: any) {
      if (err instanceof GoogleApiAuthError) {
        handleAuthExpired(err.message);
      } else {
        notify(err?.message || 'មិនអាចលុបស្លាយបានទេ!', 'error');
      }
    } finally {
      setSavingSlide(false);
    }
  };

  const buildReportDeckContent = async (
    tpl: DeckTemplate
  ): Promise<{ title: string; subtitle: string; slides: SlideDraftInput[] }> => {
    const today = getTodayYMDLocal();
    const orgHeader = `${orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'} — ${orgInfo.district || 'ស្រុកវ៉ារិន'} ${orgInfo.province || 'ខេត្តសៀមរាប'}`;
    const subtitle = `${orgHeader}\n${officialDtFmt.lunarLine}\n${officialDtFmt.solarLine}\nរៀបចំដោយ៖ ${user.nameKh}`;

    const femaleStaff = staffList.filter((s) => s.gender === 'ស្រី').length;
    const todayAtt = attendance.filter((a) => a.date === today);
    const onTimeCount = attendance.filter((a) => a.status.includes('ទាន់ពេល')).length;
    const lateCount = attendance.filter((a) => a.status.includes('យឺត')).length;
    const pendingLeaves = leaves.filter((l) => l.status === 'PENDING');
    const approvedLeaves = leaves.filter((l) => l.status === 'APPROVED');

    if (tpl === 'overview') {
      const slides: SlideDraftInput[] = [
        {
          title: '១. ទិន្នន័យបុគ្គលិក និងសិស្សានុសិស្ស',
          body: [
            `• បុគ្គលិកសរុប៖ ${toKhmerNum(staffList.length)} នាក់ (ស្រី ${toKhmerNum(femaleStaff)} នាក់)`,
            studentStats
              ? `• សិស្សានុសិស្សសរុប៖ ${toKhmerNum(studentStats.total)} នាក់ (ស្រី ${toKhmerNum(studentStats.female)} នាក់ · ${toKhmerNum(studentStats.classCount)} ថ្នាក់)`
              : '• ទិន្នន័យសិស្ស៖ កំពុងធ្វើបច្ចុប្បន្នភាព',
            `• គ្រូបន្ទុកថ្នាក់៖ ${toKhmerNum(staffList.filter((s) => Boolean(s.homeroomClass)).length)} នាក់`,
            `• ប្រជុំថ្ងៃនេះ៖ ${toKhmerNum(todayMeetings.length)} កម្មវិធី`,
          ].join('\n'),
        },
        {
          title: '២. ស្ថានភាពវត្តមានបុគ្គលិក',
          body: [
            `• កំណត់ត្រាវត្តមានសរុបក្នុងប្រព័ន្ធ៖ ${toKhmerNum(attendance.length)} ដង`,
            `• វត្តមានថ្ងៃនេះ (${today})៖ ${toKhmerNum(todayAtt.length)} ដង`,
            `• ទាន់ពេល៖ ${toKhmerNum(onTimeCount)} ដង | មកយឺត៖ ${toKhmerNum(lateCount)} ដង`,
            todayAtt.length > 0
              ? `• កំណត់ត្រាចុងក្រោយ៖ ${todayAtt
                  .slice(0, 4)
                  .map((a) => `${a.employee} (${a.type} ${a.time})`)
                  .join(', ')}`
              : '• មិនទាន់មានកំណត់ត្រាវត្តមានថ្ងៃនេះទេ',
          ].join('\n'),
        },
        {
          title: '៣. ច្បាប់ឈប់សម្រាក និងបេសកកម្ម',
          body: [
            `• ច្បាប់ឈប់សម្រាកសរុប៖ ${toKhmerNum(leaves.length)} ករណី`,
            `  - រង់ចាំអនុម័ត៖ ${toKhmerNum(pendingLeaves.length)} ករណី`,
            `  - អនុម័តរួច៖ ${toKhmerNum(approvedLeaves.length)} ករណី`,
            `• បេសកកម្មសរុប៖ ${toKhmerNum(missions.length)} លើក`,
            missions.length > 0
              ? `• បេសកកម្មថ្មីៗ៖ ${missions
                  .slice(0, 3)
                  .map((m) => `${m.employee} — ${m.missionName}`)
                  .join('; ')}`
              : '• មិនមានបេសកកម្មកំពុងដំណើរការ',
          ].join('\n'),
        },
      ];

      if (todayMeetings.length > 0) {
        slides.push({
          title: '៤. កាលវិភាគប្រជុំ និងសកម្មភាពថ្ងៃនេះ',
          body: todayMeetings
            .slice(0, 6)
            .map(
              (m, i) =>
                `${toKhmerNum(i + 1)}. ${m.title} (${m.shift}${m.timeIn ? ` · ${m.timeIn}` : ''}${m.locName ? ` · ${m.locName}` : ''})`
            )
            .join('\n'),
        });
      }

      return {
        title: `របាយការណ៍សង្ខេប ${orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'} (${today})`,
        subtitle,
        slides,
      };
    }

    if (tpl === 'attendance') {
      const bySession = attendance.reduce<Record<string, number>>((acc, rec) => {
        const key = rec.session || 'ផ្សេងៗ';
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {});
      const recentList = attendance.slice(0, 8);

      return {
        title: `របាយការណ៍វត្តមានបុគ្គលិក — ${orgInfo.orgName} (${today})`,
        subtitle,
        slides: [
          {
            title: '១. សង្ខេបវត្តមានរួម',
            body: [
              `• បុគ្គលិកសរុប៖ ${toKhmerNum(staffList.length)} នាក់`,
              `• កំណត់ត្រាវត្តមានសរុប៖ ${toKhmerNum(attendance.length)} ដង`,
              `• វត្តមានថ្ងៃនេះ (${today})៖ ${toKhmerNum(todayAtt.length)} ដង`,
              `• ទាន់ពេល៖ ${toKhmerNum(onTimeCount)} ដង | យឺត៖ ${toKhmerNum(lateCount)} ដង`,
            ].join('\n'),
          },
          {
            title: '២. បែងចែកតាមវេនការងារ',
            body:
              Object.entries(bySession)
                .map(([k, v]) => `• ${k}៖ ${toKhmerNum(v)} ដង`)
                .join('\n') || '• មិនទាន់មានទិន្នន័យវេនការងារ',
          },
          {
            title: '៣. កំណត់ត្រាវត្តមានថ្មីៗបំផុត',
            body:
              recentList
                .map(
                  (a, i) =>
                    `${toKhmerNum(i + 1)}. ${a.date} ${a.time} — ${a.employee} (${a.session} · ${a.type} · ${a.status})`
                )
                .join('\n') || '• មិនទាន់មានកំណត់ត្រាវត្តមាន',
          },
        ],
      };
    }

    if (tpl === 'homeroom') {
      const monthLabel = KH_MONTHS[Number(selectedMonth) - 1] || `ខែ ${selectedMonth}`;
      const [hrRes, moRes] = await Promise.all([
        apiGet<{ success: boolean; records: StudentRecord[] }>(
          `/api/homeroom?isAdmin=${user.isAdmin}&assignedClasses=${encodeURIComponent(
            (user.assignedClasses || []).join(',')
          )}`
        ),
        apiGet<{ success: boolean; entries: StudentMonthlyEntry[] }>(
          `/api/homeroom/monthly?academicYear=${encodeURIComponent(academicYear)}`
        ),
      ]);

      const students = hrRes.records || [];
      const monthEntries = (moRes.entries || []).filter(
        (e) => String(e.month) === String(selectedMonth)
      );

      const grades = ['A', 'B', 'C', 'D', 'E', 'F', 'X'];
      const gradeCounts: Record<string, number> = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0, X: 0 };
      let totalAbsent = 0;
      monthEntries.forEach((e) => {
        const g = (e.grade || '').toUpperCase();
        if (gradeCounts[g] !== undefined) gradeCounts[g] += 1;
        totalAbsent += Number(e.absent || 0);
      });

      const classMap = new Map<string, { total: number; female: number; graded: number }>();
      students.forEach((s) => {
        const cls = s.className || 'មិនមានថ្នាក់';
        const cur = classMap.get(cls) || { total: 0, female: 0, graded: 0 };
        cur.total += 1;
        if (s.gender === 'ស្រី') cur.female += 1;
        classMap.set(cls, cur);
      });
      monthEntries.forEach((e) => {
        if (!e.grade) return;
        const cur = classMap.get(e.className);
        if (cur) cur.graded += 1;
      });

      const classLines = Array.from(classMap.entries())
        .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
        .slice(0, 12)
        .map(
          ([cls, st]) =>
            `• ថ្នាក់ ${cls}៖ សិស្ស ${toKhmerNum(st.total)} នាក់ (ស្រី ${toKhmerNum(st.female)}) · មាននិទ្ទេស ${toKhmerNum(st.graded)}`
        );

      return {
        title: `សរុបចំនួនសិស្សតាមនិទ្ទេស (${monthLabel}) — ${orgInfo.orgName}`,
        subtitle: `ឆ្នាំសិក្សា ${academicYear}\n${subtitle}`,
        slides: [
          {
            title: `១. ទិន្នន័យសិស្សរួម (ឆ្នាំសិក្សា ${academicYear})`,
            body: [
              `• ចំនួនថ្នាក់សរុប៖ ${toKhmerNum(classMap.size)} ថ្នាក់`,
              `• សិស្សសរុប៖ ${toKhmerNum(students.length)} នាក់ (ស្រី ${toKhmerNum(students.filter((s) => s.gender === 'ស្រី').length)} នាក់)`,
              `• សិស្សដែលបានបញ្ចូលនិទ្ទេសខែ${monthLabel}៖ ${toKhmerNum(monthEntries.filter((e) => e.grade).length)} នាក់`,
              `• អវត្តមានសរុបក្នុងខែ${monthLabel}៖ ${toKhmerNum(totalAbsent)} ដង`,
            ].join('\n'),
          },
          {
            title: `២. បែងចែកតាមនិទ្ទេស — ខែ${monthLabel}`,
            body: grades
              .map(
                (g) =>
                  `• និទ្ទេស ${g}៖ ${toKhmerNum(gradeCounts[g])} នាក់`
              )
              .join('\n'),
          },
          {
            title: '៣. សង្ខេបតាមថ្នាក់រៀន',
            body: classLines.join('\n') || '• មិនទាន់មានទិន្នន័យថ្នាក់រៀន',
          },
        ],
      };
    }

    // operations: Leaves & Missions
    return {
      title: `របាយការណ៍ច្បាប់ឈប់សម្រាក និងបេសកកម្ម — ${orgInfo.orgName} (${today})`,
      subtitle,
      slides: [
        {
          title: '១. ស្ថានភាពច្បាប់ឈប់សម្រាក',
          body: [
            `• ពាក្យសុំច្បាប់សរុប៖ ${toKhmerNum(leaves.length)} ករណី`,
            `• កំពុងរង់ចាំអនុម័ត៖ ${toKhmerNum(pendingLeaves.length)} ករណី`,
            `• អនុម័តរួច៖ ${toKhmerNum(approvedLeaves.length)} ករណី`,
            `• បដិសេធ៖ ${toKhmerNum(leaves.filter((l) => l.status === 'REJECTED').length)} ករណី`,
          ].join('\n'),
        },
        {
          title: '២. បញ្ជីច្បាប់ឈប់សម្រាកថ្មីៗ',
          body:
            leaves
              .slice(0, 8)
              .map(
                (l, i) =>
                  `${toKhmerNum(i + 1)}. ${l.employee} — ${l.leaveType} (${l.startDate} ដល់ ${l.returnDate}, ${toKhmerNum(l.days)} ថ្ងៃ · ${l.status})`
              )
              .join('\n') || '• មិនទាន់មានទិន្នន័យច្បាប់ឈប់សម្រាក',
        },
        {
          title: '៣. បញ្ជីបេសកកម្មបុគ្គលិក',
          body:
            missions
              .slice(0, 8)
              .map(
                (m, i) =>
                  `${toKhmerNum(i + 1)}. ${m.employee} — ${m.missionName} (${m.location || '-'}, ${m.fromDate} ដល់ ${m.toDate})`
              )
              .join('\n') || '• មិនទាន់មានទិន្នន័យបេសកកម្ម',
        },
      ],
    };
  };

  const handleGenerateReportDeck = async () => {
    const token = await getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }

    setGeneratingDeck(true);
    try {
      const { title, subtitle, slides } = await buildReportDeckContent(template);
      const totalSlides = slides.length + 1; // cover + content slides

      const ok = await confirmAction(
        `តើអ្នកពិតជាចង់បង្កើតបទបង្ហាញ Google Slides ថ្មីឈ្មោះ «${title}» ដែលមាន ${toKhmerNum(totalSlides)} ស្លាយ នៅក្នុង Google Drive របស់អ្នកមែនទេ?`,
        'បង្កើតបទបង្ហាញ Google Slides',
        false
      );
      if (!ok) return;

      const created = await createPresentationWithSlides(token, title, subtitle, slides);
      notify(
        `បានបង្កើត Google Slides «${created.title}» (${toKhmerNum(created.slides.length)} ស្លាយ) ជោគជ័យ!`,
        'success'
      );
      await loadDrivePresentations(fileSearch);
      setActiveDeck(created);
      setSelectedSlideId(created.slides[0]?.objectId || '');
      setPanel('browser');
    } catch (err: any) {
      if (err instanceof GoogleApiAuthError) {
        handleAuthExpired(err.message);
      } else {
        notify(err?.message || 'មិនអាចបង្កើតបទបង្ហាញ Google Slides បានទេ!', 'error');
      }
    } finally {
      setGeneratingDeck(false);
    }
  };

  const launcherItems: LauncherItem[] = [
    {
      id: 'browser',
      label: 'បើក & កែប្រែ Slides',
      desc: 'បើកបញ្ជីបទបង្ហាញពី Drive មើលរូបភាពស្លាយ កែប្រែអក្សរ និងបន្ថែមស្លាយថ្មី',
      icon: Layers,
      colorKey: 'amber',
    },
    {
      id: 'generator',
      label: 'បង្កើតស្លាយរបាយការណ៍សាលា',
      desc: 'បង្កើតបទបង្ហាញស្វ័យប្រវត្តិពីទិន្នន័យបុគ្គលិក វត្តមាន សិស្ស ច្បាប់ និងបេសកកម្ម',
      icon: Sparkles,
      colorKey: 'violet',
    },
  ];

  const activeLauncherLabel =
    launcherItems.find((item) => item.id === panel)?.label || launcherItems[0].label;

  const googleSessionControls =
    !needsAuth && googleUser ? (
      <>
        <button
          type="button"
          onClick={() => loadDrivePresentations(fileSearch)}
          disabled={loadingFiles}
          className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
          <span>ផ្ទុកបញ្ជីឡើងវិញ</span>
        </button>
        <button
          type="button"
          onClick={handleGoogleLogout}
          className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>ផ្តាច់ Google</span>
        </button>
      </>
    ) : null;

  return (
    <div className="space-y-4">
      {showLauncher ? (
        <ModuleLauncherGrid
          title="តភ្ជាប់ និងគ្រប់គ្រង Google Slides"
          subtitle={
            googleUser
              ? `ភ្ជាប់ជាមួយ ${googleUser.email || googleUser.displayName} · មើល កែប្រែ និងបង្កើតស្លាយរបាយការណ៍`
              : 'មើល កែប្រែ បន្ថែមស្លាយ និងបង្កើតបទបង្ហាញរបាយការណ៍សាលាដោយផ្ទាល់លើ Google Slides'
          }
          headerIcon={<Presentation className="w-6 h-6" />}
          headerColorKey="amber"
          columns={2}
          items={launcherItems}
          onSelect={(id) => {
            setPanel(id === 'generator' ? 'generator' : 'browser');
            setShowLauncher(false);
          }}
          topRightExtra={googleSessionControls}
        />
      ) : (
        <>
          <ModuleBackBar
            onBack={() => setShowLauncher(true)}
            activeLabel={activeLauncherLabel}
            moduleTitle="Google Slides"
            rightExtra={
              <>
                {!needsAuth && activeDeck?.presentationUrl && (
                  <a
                    href={activeDeck.presentationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>បើកក្នុង Google Slides</span>
                  </a>
                )}
                {googleSessionControls}
              </>
            }
          />

      <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 space-y-4">

        {/* Auth Gate: Official Sign in with Google Button */}
        {needsAuth ? (
          <div className="border border-slate-200 bg-slate-50/70 rounded-xl p-6 md:p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-white border border-slate-200 flex items-center justify-center mx-auto text-amber-600">
              <Presentation className="w-6 h-6" />
            </div>
            <div className="max-w-lg mx-auto space-y-1.5">
              <h3 className="text-sm md:text-base font-bold text-slate-900">
                ភ្ជាប់គណនី Google ដើម្បីប្រើប្រាស់ Google Slides
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                អនុញ្ញាតឱ្យកម្មវិធីបើកបញ្ជីបទបង្ហាញ Google Slides ពី Google Drive របស់អ្នក មើលរូបភាពស្លាយ
                កែប្រែខ្លឹមសារ បន្ថែម ឬលុបស្លាយ និងបង្កើតស្លាយរបាយការណ៍សាលាដោយស្វ័យប្រវត្តិ។
              </p>
            </div>

            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={isLoggingIn}
                className="gsi-material-button inline-flex items-center gap-3 px-5 py-2.5 min-h-[44px] rounded-full bg-white hover:bg-slate-50 active:bg-slate-100 border border-slate-300 shadow-xs text-slate-800 text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
              >
                <span className="w-5 h-5 shrink-0 flex items-center justify-center">
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    className="w-5 h-5 block"
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                    <path fill="none" d="M0 0h48v48H0z" />
                  </svg>
                </span>
                <span className="whitespace-nowrap">
                  {isLoggingIn ? 'កំពុងភ្ជាប់គណនី Google...' : 'Sign in with Google'}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Active Panel Content */}

            {/* ================= PANEL 1: BROWSE, PREVIEW & EDIT GOOGLE SLIDES ================= */}
            {panel === 'browser' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Left Column: Open by URL + Create New + Drive List */}
                <div className="lg:col-span-4 space-y-3">
                  <form
                    onSubmit={handleOpenByUrl}
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 text-xs"
                  >
                    <label className="block font-bold text-slate-800">
                      បើកតាមតំណភ្ជាប់ (URL) ឬ Presentation ID
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={urlInput}
                        onChange={(e) => setUrlInput(e.target.value)}
                        placeholder="https://docs.google.com/presentation/d/..."
                        className="flex-1 min-w-0 px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white text-xs"
                      />
                      <button
                        type="submit"
                        className="px-3 py-2 min-h-[38px] rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold whitespace-nowrap shrink-0"
                      >
                        បើក
                      </button>
                    </div>
                  </form>

                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 text-xs">
                    <label className="block font-bold text-slate-800">បង្កើត Google Slides ថ្មី</label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={newDeckTitle}
                        onChange={(e) => setNewDeckTitle(e.target.value)}
                        placeholder="ឈ្មោះបទបង្ហាញ Google Slides..."
                        className="flex-1 min-w-0 px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white text-xs"
                      />
                      <button
                        type="button"
                        disabled={creatingDeck}
                        onClick={handleCreateBlankDeck}
                        className="inline-flex items-center gap-1 px-3 py-2 min-h-[38px] rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold whitespace-nowrap shrink-0"
                      >
                        <FilePlus2 className="w-3.5 h-3.5" />
                        <span>{creatingDeck ? '...' : 'បង្កើត'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Drive Presentation List */}
                  <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                    <div className="p-2.5 border-b border-slate-200 bg-slate-50 flex items-center gap-1.5">
                      <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <input
                        type="text"
                        value={fileSearch}
                        onChange={(e) => setFileSearch(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            loadDrivePresentations(fileSearch);
                          }
                        }}
                        placeholder="ស្វែងរក Google Slides ក្នុង Drive..."
                        className="flex-1 bg-transparent text-xs outline-none text-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => loadDrivePresentations(fileSearch)}
                        className="px-2 py-1 rounded-md bg-white border border-slate-300 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        រក
                      </button>
                    </div>

                    <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
                      {loadingFiles ? (
                        <div className="p-4 space-y-2">
                          {[1, 2, 3, 4].map((n) => (
                            <div key={n} className="h-10 rounded-lg bg-slate-100 animate-pulse" />
                          ))}
                        </div>
                      ) : files.length === 0 ? (
                        <div className="p-6 text-center text-xs text-slate-500">
                          មិនទាន់រកឃើញឯកសារ Google Slides ក្នុង Drive ទេ
                        </div>
                      ) : (
                        files.map((f) => {
                          const isSelected = activeDeck?.presentationId === f.id;
                          return (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => openPresentation(f.id)}
                              className={`w-full text-left px-3 py-2.5 transition-colors flex items-start justify-between gap-2 ${
                                isSelected
                                  ? 'bg-amber-50 text-amber-950'
                                  : 'hover:bg-slate-50 text-slate-900'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-bold truncate">{f.name}</div>
                                <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
                                  {f.modifiedTime ? f.modifiedTime.slice(0, 10) : f.id.slice(0, 14)}
                                </div>
                              </div>
                              <FolderOpen className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>

                {/* Right Column: Slide Strip, Preview & Text Editor */}
                <div className="lg:col-span-8 space-y-3">
                  {loadingDeck ? (
                    <div className="border border-slate-200 rounded-xl p-10 text-center space-y-3 bg-slate-50/60">
                      <RefreshCw className="w-6 h-6 text-amber-600 animate-spin mx-auto" />
                      <div className="text-xs font-semibold text-slate-600">
                        កំពុងទាញទិន្នន័យបទបង្ហាញ Google Slides...
                      </div>
                    </div>
                  ) : !activeDeck ? (
                    <div className="border border-slate-200 bg-slate-50/60 rounded-xl p-10 text-center space-y-2">
                      <Presentation className="w-8 h-8 text-slate-400 mx-auto" />
                      <div className="text-sm font-bold text-slate-800">
                        សូមជ្រើសរើសបទបង្ហាញ Google Slides ពីបញ្ជីខាងឆ្វេង
                      </div>
                      <p className="text-xs text-slate-500">
                        ឬបិទភ្ជាប់តំណភ្ជាប់ Google Slides ដើម្បីមើល កែប្រែ និងបន្ថែមស្លាយ
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Deck Header & Slide Strip */}
                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-slate-900 truncate">
                              {activeDeck.title}
                            </div>
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              ស្លាយសរុប៖ {toKhmerNum(activeDeck.slides.length)} ទំព័រ
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openPresentation(activeDeck.presentationId)}
                              disabled={loadingDeck || savingSlide}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>ធ្វើថ្មី</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowAddSlide((v) => !v)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>បន្ថែមស្លាយ</span>
                            </button>
                          </div>
                        </div>

                        {/* Horizontal Slide Picker */}
                        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                          {activeDeck.slides.map((s) => {
                            const selected = activeSlide?.objectId === s.objectId;
                            return (
                              <button
                                key={s.objectId}
                                type="button"
                                onClick={() => setSelectedSlideId(s.objectId)}
                                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                                  selected
                                    ? 'bg-amber-600 text-white border-amber-600'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                <span className="font-mono-num mr-1">{toKhmerNum(s.index + 1)}.</span>
                                <span className="max-w-[140px] inline-block truncate align-bottom">
                                  {s.title}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Optional Add Slide Form */}
                      {showAddSlide && (
                        <form
                          onSubmit={handleAddSlide}
                          className="border border-amber-200 bg-amber-50/50 rounded-xl p-3.5 space-y-2.5 text-xs"
                        >
                          <div className="font-bold text-amber-950">បន្ថែមស្លាយថ្មី (Title & Body)</div>
                          <input
                            type="text"
                            value={newSlideTitle}
                            onChange={(e) => setNewSlideTitle(e.target.value)}
                            placeholder="ចំណងជើងស្លាយ..."
                            className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                            required
                          />
                          <textarea
                            rows={4}
                            value={newSlideBody}
                            onChange={(e) => setNewSlideBody(e.target.value)}
                            placeholder="ខ្លឹមសារស្លាយ (មួយជួរមួយចំណុច)..."
                            className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setShowAddSlide(false)}
                              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold"
                            >
                              បោះបង់
                            </button>
                            <button
                              type="submit"
                              disabled={savingSlide}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold disabled:opacity-60"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>{savingSlide ? 'កំពុងបន្ថែម...' : 'បញ្ជាក់បន្ថែមស្លាយ'}</span>
                            </button>
                          </div>
                        </form>
                      )}

                      {/* Active Slide Preview & Editor */}
                      {activeSlide && (
                        <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
                          {/* Slide Toolbar */}
                          <div className="px-3.5 py-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                            <div className="text-xs font-bold text-slate-800">
                              ស្លាយទី {toKhmerNum(activeSlide.index + 1)} — {activeSlide.title}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={handleDuplicateSlide}
                                disabled={savingSlide}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold"
                              >
                                <Copy className="w-3.5 h-3.5" />
                                <span>ចម្លង</span>
                              </button>
                              <button
                                type="button"
                                onClick={handleDeleteSlide}
                                disabled={savingSlide || activeDeck.slides.length <= 1}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold disabled:opacity-40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>លុបស្លាយ</span>
                              </button>
                            </div>
                          </div>

                          <div className="p-4 space-y-4">
                            {/* Visual Slide Thumbnail Preview */}
                            <div className="bg-slate-100 border border-slate-200 rounded-xl overflow-hidden flex items-center justify-center min-h-[210px]">
                              {loadingThumb ? (
                                <div className="text-xs text-slate-500 flex items-center gap-2 py-12">
                                  <RefreshCw className="w-4 h-4 animate-spin text-amber-600" />
                                  <span>កំពុងផ្ទុករូបភាពស្លាយ...</span>
                                </div>
                              ) : thumbnailUrl ? (
                                <img
                                  src={thumbnailUrl}
                                  alt={`Slide ${activeSlide.index + 1}`}
                                  className="w-full max-h-[340px] object-contain bg-white"
                                />
                              ) : (
                                <div className="text-xs text-slate-500 py-12">
                                  មិនមានរូបភាពស្លាយបង្ហាញទេ
                                </div>
                              )}
                            </div>

                            {/* Editable Text Boxes on Selected Slide */}
                            <div className="space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <h3 className="text-xs font-bold text-slate-800">
                                  ខ្លឹមសារអក្សរលើស្លាយ ({toKhmerNum(activeSlide.textElements.length)} ប្រអប់)
                                </h3>
                                {activeSlide.textElements.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={handleSaveSlideText}
                                    disabled={savingSlide || !hasUnsavedText}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold disabled:opacity-40"
                                  >
                                    <Save className="w-3.5 h-3.5" />
                                    <span>
                                      {savingSlide ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកការកែប្រែ'}
                                    </span>
                                  </button>
                                )}
                              </div>

                              {activeSlide.textElements.length === 0 ? (
                                <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-4 text-center">
                                  ស្លាយនេះមិនមានប្រអប់អក្សរដែលអាចកែប្រែបានទេ (អាចជារូបភាព ឬតារាង)។
                                </div>
                              ) : (
                                <div className="space-y-2.5">
                                  {activeSlide.textElements.map((el) => {
                                    const val = draftTexts[el.objectId] ?? el.text;
                                    const isMultiline =
                                      el.placeholderType === 'BODY' || val.includes('\n') || val.length > 60;
                                    return (
                                      <div key={el.objectId} className="space-y-1">
                                        <label className="block text-[11px] font-semibold text-slate-600">
                                          {el.label}
                                        </label>
                                        {isMultiline ? (
                                          <textarea
                                            rows={Math.min(8, Math.max(3, val.split('\n').length + 1))}
                                            value={val}
                                            onChange={(e) =>
                                              setDraftTexts((prev) => ({
                                                ...prev,
                                                [el.objectId]: e.target.value,
                                              }))
                                            }
                                            className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-amber-500"
                                          />
                                        ) : (
                                          <input
                                            type="text"
                                            value={val}
                                            onChange={(e) =>
                                              setDraftTexts((prev) => ({
                                                ...prev,
                                                [el.objectId]: e.target.value,
                                              }))
                                            }
                                            className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-amber-500"
                                          />
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              {activeSlide.speakerNotes && (
                                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs space-y-1">
                                  <div className="font-bold text-slate-700">កំណត់ចំណាំអ្នកធ្វើបទបង្ហាញ (Speaker Notes)</div>
                                  <div className="text-slate-600 whitespace-pre-wrap">
                                    {activeSlide.speakerNotes}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}

            {/* ================= PANEL 2: GENERATE SCHOOL REPORT DECK TO GOOGLE SLIDES ================= */}
            {panel === 'generator' && (
              <div className="max-w-3xl space-y-4">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-slate-900">
                      ជ្រើសរើសប្រភេទបទបង្ហាញពីទិន្នន័យសាលា
                    </h3>
                    <p className="text-slate-600">
                      កម្មវិធីនឹងទាញទិន្នន័យបច្ចុប្បន្នក្នុងប្រព័ន្ធ ហើយបង្កើតជាឯកសារ Google Slides ថ្មីមួយនៅក្នុង Google Drive របស់អ្នក។
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(
                      [
                        {
                          id: 'overview',
                          title: 'របាយការណ៍សង្ខេបសាលា (ទូទៅ)',
                          desc: `បុគ្គលិក ${toKhmerNum(staffList.length)} នាក់ · វត្តមាន · ច្បាប់ · បេសកកម្ម · ប្រជុំ`,
                        },
                        {
                          id: 'attendance',
                          title: 'របាយការណ៍វត្តមានបុគ្គលិក',
                          desc: `សរុប ${toKhmerNum(attendance.length)} កំណត់ត្រា បែងចែកតាមវេន និងស្ថានភាព`,
                        },
                        {
                          id: 'homeroom',
                          title: 'សរុបនិទ្ទេសសិស្សប្រចាំខែ (គ្រូបន្ទុកថ្នាក់)',
                          desc: 'តារាងសង្ខេបសិស្សតាមនិទ្ទេស A–F, X និងតាមថ្នាក់រៀន',
                        },
                        {
                          id: 'operations',
                          title: 'របាយការណ៍ច្បាប់ឈប់សម្រាក និងបេសកកម្ម',
                          desc: `ច្បាប់ ${toKhmerNum(leaves.length)} ករណី · បេសកកម្ម ${toKhmerNum(missions.length)} លើក`,
                        },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTemplate(opt.id)}
                        className={`text-left p-3 rounded-xl border transition-colors ${
                          template === opt.id
                            ? 'bg-amber-50 border-amber-400 text-amber-950'
                            : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <div className="font-bold text-xs">{opt.title}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{opt.desc}</div>
                      </button>
                    ))}
                  </div>

                  {template === 'homeroom' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      <label className="space-y-1 block">
                        <span className="font-semibold text-slate-700">ឆ្នាំសិក្សា</span>
                        <input
                          type="text"
                          value={academicYear}
                          onChange={(e) => setAcademicYear(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                        />
                      </label>
                      <label className="space-y-1 block">
                        <span className="font-semibold text-slate-700">ខែសិក្សា</span>
                        <select
                          value={selectedMonth}
                          onChange={(e) => setSelectedMonth(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                        >
                          {KH_MONTHS.map((m, idx) => (
                            <option key={m} value={String(idx + 1)}>
                              ខែ{m}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  )}

                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={handleGenerateReportDeck}
                      disabled={generatingDeck}
                      className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold disabled:opacity-60"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>
                        {generatingDeck
                          ? 'កំពុងបង្កើត Google Slides...'
                          : 'បង្កើតបទបង្ហាញ Google Slides ឥឡូវនេះ'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </section>
        </>
      )}
    </div>
  );
}
