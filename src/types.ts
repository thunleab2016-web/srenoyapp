export type SessionPeriod = 'ពេលព្រឹក' | 'ពេលរសៀល' | 'ពេញមួយថ្ងៃ' | '';

export interface OrgInfo {
  province: string;
  parentOrg: string;
  district: string;
  orgName: string;
  placeShort: string;
}

export interface DailyScheduleRule {
  isOff?: boolean;
  morningOff?: boolean;
  morningIn: string;
  morningOut: string;
  afternoonOff?: boolean;
  afternoonIn: string;
  afternoonOut: string;
}

export interface AppSettings {
  latIn: number;
  lonIn: number;
  maxDistIn: number;
  latOut: number;
  lonOut: number;
  maxDistOut: number;
  allowedStart: string;
  morningInEnd?: string;
  afternoonAllowedStart: string;
  afternoonInEnd?: string;
  allowedEnd: string;
  requireQr: boolean;
  qrToken: string;
  adminNames: string;
  masterPass: string;
  telegramToken?: string;
  telegramChatId?: string;
  telegramEnabled?: boolean;
  telegramWebhookUrl?: string;
  telegramNotifyLate?: boolean;
  telegramNotifyLeave?: boolean;
  telegramLastSentAt?: string;
  telegramLastStatus?: string;
  stampUrl?: string;
  allowEmpScheduleEdit?: boolean;
  effectiveStartDate?: string;
  enforceTimeWindow?: boolean;
  lateGraceMinutes?: number;
  earlyOutGraceMinutes?: number;
  requireLiveGps?: boolean;
  preventDuplicateShift?: boolean;
  blockOnLeaveOrMission?: boolean;
  minShiftDurationMinutes?: number;
  maxLateCheckInMinutes?: number;
  maxEarlyCheckOutMinutes?: number;
  isSystemDenied?: boolean;
  ownerName?: string;
  ownerPhone?: string;
  ownerOther?: string;
  techInspectRule?: string;
  globalDailySchedules?: Record<string, DailyScheduleRule>;
  masterSheetId?: string;
  masterSheetName?: string;
  masterSheetUrl?: string;
  masterSheetLastSync?: string;
  masterSheetAttendanceTab?: string;
  masterSheetWebhookUrl?: string;
  masterSheetAutoSync?: boolean;
  masterSheetLastAutoError?: string;
  studentLiveSheet?: StudentLiveSheetConfig;
  staffLiveSheet?: StudentLiveSheetConfig;
  examLiveSheet?: ExamLiveSheetConfig;
  customAdditionalRoles?: string[];
  additionalRolePermissions?: Record<string, string[]>;
  orgInfo: OrgInfo;
}

export interface LinkFieldEntry {
  label: string;
  value: string;
}

export interface StudentLiveSheetConfig {
  enabled: boolean;
  url: string;
  resolvedCsvUrl?: string;
  sheetName?: string;
  gid?: string;
  syncMode: 'replace' | 'merge';
  pollIntervalMinutes: number;
  lastCheckedAt?: string;
  lastCheckedMs?: number;
  lastSyncedAt?: string;
  lastContentHash?: string;
  lastRowCount?: number;
  lastClassCount?: number;
  lastStatus?: 'idle' | 'synced' | 'unchanged' | 'error';
  lastMessage?: string;
  lastError?: string;
}

export interface ExamLiveSheetTabMapping {
  periodKey: string; // 'DIAGNOSTIC' | 'STANDARD_TEST' | 'M11'..'M10' | 'SEM1_EXAM' | 'SEM2_EXAM' | 'ANNUAL_EXAM'
  gid: string;
  sheetName: string;
}

export interface ExamLiveSheetConfig {
  url: string;
  discoveredTabs?: Array<{ gid: string; name: string }>;
  tabMappings: ExamLiveSheetTabMapping[];
  classScope?: string; // 'ALL' or specific class
  lastSyncedAt?: string;
  lastStatus?: 'idle' | 'synced' | 'error';
  lastMessage?: string;
  lastImportedSheetsCount?: number;
  lastImportedScoresCount?: number;
}

export interface Employee {
  id: string;
  nameKh: string;
  nameLatin: string;
  gender: string;
  dob: string;
  level: string;
  subject: string;
  duty: string;
  phone: string;
  password: string;
  homeroomClass: string;
  signatureUrl?: string;
  photoUrl?: string;
  morningIn: string;
  morningOut: string;
  afternoonIn: string;
  afternoonOut: string;
  dailySchedules?: Record<string, DailyScheduleRule>;
  offDates?: string;
  isDenied?: boolean;
}

export interface StaffInforProfile {
  birthPlace?: StructuredAddress;
  currentAddress?: StructuredAddress;
  teacherFramework?: string; // ក្របខ័ណ្ឌ | កិច្ចព្រមព្រៀង
  teacherTier?: string; // កម្រិតបឋម | មូលដ្ឋាន | ឧត្តមសិក្សា
  eduLevel?: string;
  eduOther?: string;
  eduExamDate?: string; // ថ្ងៃខែឆ្នាំទទួលបានសម័យប្រឡង / ជំនាញសញ្ញាបត្រ
  eduGradDate?: string; // ថ្ងៃប្រឡងបញ្ចប់
  salaryGroup?: string; // មិនមាន | ក | ខ | គ
  salarySubTier?: string; // ថ្នាក់ទី ១..៣ (optional)
  salaryStep?: string; // កាំ ១..១០
  salaryGradeDate?: string; // ថ្ងៃខែឆ្នាំទទួលបានកាំប្រាក់
  additionalRoles?: string[]; // តួនាទីបន្ថែម
  additionalRoleOther?: string;
  homeroomGrade?: string; // '' | '7'..'12'
  homeroomSection?: string; // '' | 'A'..'H'
  nssfCardNo?: string; // លេខប័ណ្ណបសស
  csNssfCardNo?: string; // លេខប័ណ្ណសបសខ
  workStatus?: string; // ស្ថានភាពការងារ
  workStatusDetail?: string; // កន្លែងផ្សេង / ទៅរៀនបន្ដនៅ...
  otherNote?: string; // ផ្សេងៗ
  honorific?: string; // នាមសព្ទ (លោក / លោកស្រី / កញ្ញា)
  geipId?: string; // GEIP-ID
  civilServiceId?: string; // អត្តលេខមន្ត្រីរាជការ / កូដមន្ត្រី
  nationality?: string; // សញ្ជាតិ
  ethnicity?: string; // ជនជាតិ
  prakasNo?: string; // លេខប្រកាស
  prakasDate?: string; // ថ្ងៃខែឆ្នាំប្រកាស
  currentSchoolStartDate?: string; // ថ្ងៃខែឆ្នាំចូលបម្រើការងារនៅសាលាបច្ចុប្បន្ន
  teachingSubject1?: string; // មុខវិជ្ជាបង្រៀនទី១
  teachingSubject2?: string; // មុខវិជ្ជាបង្រៀនទី២
  teachingClasses?: string; // ថ្នាក់បង្រៀន
  teachingHoursPerWeek?: string; // ម៉ោងបង្រៀន/សប្ដាហ៍
  pedagogyLevel?: string; // កម្រិតគរុកោសល្យ
  pedagogySchool?: string; // សាលាគរុកោសល្យ / វិទ្យាស្ថានបណ្ដុះបណ្ដាល
  graduatedSchool?: string; // គ្រឹះស្ថានសិក្សាបញ្ចប់
  familyStatus?: string; // ស្ថានភាពគ្រួសារ
  spouseName?: string; // ឈ្មោះប្ដី/ប្រពន្ធ
  spouseJob?: string; // មុខរបរប្ដី/ប្រពន្ធ
  childrenCount?: string; // ចំនួនកូន
  foreignLanguages?: string; // ភាសាបរទេស
  trainingCourses?: string; // វគ្គបណ្ដុះបណ្ដាល
  honorsAwards?: string; // ប័ណ្ណសរសើរ / មេដាយ
  telegramPhone?: string; // លេខ Telegram / ទូរស័ព្ទទី២
  linkFields?: LinkFieldEntry[]; // ទិន្នន័យគ្រប់ជួរឈរពី Link
}

export interface InforRecord {
  rowNum: number;
  id: string;
  nameKh: string;
  values: string[]; // indices 0..26 (A..AA)
  photoUrl?: string;
  profile?: StaffInforProfile;
}

export interface UserSession {
  nameKh: string;
  id: string;
  duty: string;
  level: string;
  gender: string;
  phone: string;
  homeroomClass: string;
  assignedClasses: string[];
  teachingClasses?: string[];
  additionalRoles?: string[];
  allowedTabs?: string[];
  signatureUrl?: string;
  photoUrl?: string;
  isAdmin: boolean;
  isSuperAdmin?: boolean;
  isApprover: boolean;
  isResourceApprover: boolean;
  canTechInspect: boolean;
  canInspect: boolean;
  canMeetings: boolean;
}

export interface AttendanceRecord {
  id: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm:ss
  employee: string;
  session: string; // វេនព្រឹក | វេនរសៀល | កម្មវិធី/ប្រជុំ (...)
  type: 'ចូល' | 'ចេញ' | string;
  status: string;
  distance: string; // e.g., "24 m"
  method: string;
  reason?: string;
  lat?: number;
  lon?: number;
  sessionPeriod?: SessionPeriod;
}

export interface TimetableEntry {
  id: string;
  employee: string;
  day: string; // ចន្ទ .. អាទិត្យ
  hourSlot: string; // 7-8 .. 16-17
  subject: string;
  gradeClass: string;
  room?: string;
  note?: string;
}

export interface LeaveRecord {
  id: string;
  createdAt: string;
  employee: string;
  leaveType: string;
  startDate: string;
  returnDate: string;
  sessionPeriod?: SessionPeriod; // v6: when startDate === returnDate
  days: number; // v6: 1 session = 1 day
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  approver?: string;
  actionTime?: string;
  rejectReason?: string;
}

export interface LeaveSettings {
  maxAnnualDays: number;
  approver1: string;
  approver2: string;
  approver3: string;
}

export interface MissionRecord {
  id: string;
  createdAt: string;
  employee: string;
  missionName: string;
  location: string;
  refLetter?: string;
  fromDate: string;
  toDate: string;
  sessionPeriod?: SessionPeriod; // v6: when fromDate === toDate
  days: number; // v6: 1 session = 1 day
  assignedBy: string;
  note?: string;
}

export interface StructuredAddress {
  village: string; // ភូមិ
  commune: string; // ឃុំ / សង្កាត់
  district: string; // ស្រុក / ក្រុង / ខណ្ឌ
  province: string; // ខេត្ត / រាជធានី
}

export interface StudentHealthCheckupEntry {
  id: string;
  checkDate: string;
  roundLabel: string;
  heightCm?: number | '';
  weightKg?: number | '';
  bmi?: string;
  nutritionStatus?: string;
  visionLeft?: string;
  visionRight?: string;
  hearingStatus?: string;
  dentalStatus?: string;
  dewormingGiven?: boolean;
  ironFolicGiven?: boolean;
  vaccinationNote?: string;
  illnessSymptoms?: string;
  treatmentAdvice?: string;
  examinerName?: string;
}

export interface StudentHealthProfile {
  bloodType?: string;
  heightCm?: number | '';
  weightKg?: number | '';
  visionLeft?: string;
  visionRight?: string;
  hearingStatus?: string;
  dentalStatus?: string;
  nutritionStatus?: string;
  vaccinationStatus?: string;
  dewormingDate?: string;
  ironFolicStatus?: string;
  allergies?: string;
  chronicConditions?: string;
  emergencyContact?: string;
  doctorNotes?: string;
  lastCheckDate?: string;
  checkups?: StudentHealthCheckupEntry[];
}

export interface StudentProfile {
  orphan?: string;
  poverty?: string;
  familyDiff?: string; // Synced with Column P (index 15)
  disability?: string;
  health?: string;
  healthProfile?: StudentHealthProfile;
  studentStatus?: string; // សិស្សថ្មី | សិស្សឡើងថ្នាក់ | សិស្សផ្ទេរចូល | សិស្សផ្ទេរចេញ | សិស្សចូលរៀនឡើងវិញ | សិស្សត្រួតថ្នាក់ | សិស្សបោះបង់
  classTrack?: string; // មិនមាន | ថ្នាក់សង្គម | ថ្នាក់វិទ្យាសាស្ត្រ | ថ្នាក់វិជ្ជាជីវៈ (សម្រាប់ថ្នាក់ទី ១០–១២)
  note?: string; // ផ្សេងៗ / សម្គាល់
  scholarshipType?: string; // '' | 'មជជ' | 'PB' | 'Peach Foundation' | 'ផ្សេងៗ'
  scholarshipCustom?: string; // ឈ្មោះអាហារូបករណ៍ផ្សេងៗ (when scholarshipType === 'ផ្សេងៗ')
  birthPlace?: StructuredAddress; // ទីកន្លែងកំណើត (ភូមិ, ឃុំ, ស្រុក, ខេត្ត)
  currentAddress?: StructuredAddress; // អាសយដ្ឋានបច្ចុប្បន្ន (ភូមិ, ឃុំ, ស្រុក, ខេត្ត)
  photo?: string;
  geipId?: string;
  nameLatin?: string;
  nationality?: string;
  ethnicity?: string;
  religion?: string;
  studentPhone?: string;
  fatherPhone?: string;
  motherPhone?: string;
  guardianName?: string;
  guardianJob?: string;
  guardianPhone?: string;
  guardianRelation?: string;
  poorCardNo?: string;
  previousSchool?: string;
  previousClass?: string;
  residenceType?: string;
  distanceToSchool?: string;
  shift?: string;
  enrollmentDate?: string;
  slowLearnerSupport?: string;
  pisaEligibleNote?: string;
  linkFields?: LinkFieldEntry[];
}

export interface StudentRecord {
  id: string;
  studentId: string;
  studentName: string;
  gender: string;
  dob: string;
  className: string;
  parentPhone: string;
  address: string;
  values: string[]; // Columns A..P (0..15), col 15 is P (familyDiff)
  profile: StudentProfile;
}

export interface StudentMonthlyEntry {
  academicYear: string;
  month: string; // '1'..'12'
  className: string;
  studentId: string;
  studentName: string;
  grade: string; // A, B, C, D, E, F, X, ''
  absent: number;
}

export interface MeetingAgendaMinutes {
  item: string;
  discussion: string;
  resolution: string;
}

export interface MeetingRecord {
  meetingId: string;
  date: string;
  title: string;
  shift: 'វេនព្រឹក' | 'វេនរសៀល' | 'ពេញមួយថ្ងៃ';
  purpose?: string;
  participantSummary?: string;
  chairPerson?: string;
  facilitator?: string;
  recorder?: string;
  agendaItems: string[];
  participantsMode: 'ALL' | 'CUSTOM';
  participants: string[];
  timeIn?: string;
  timeOut?: string;
  locRequired: boolean;
  locName?: string;
  lat?: number | null;
  lon?: number | null;
  maxDist: number;
  createdBy: string;
}

export interface MeetingMinutesRecord {
  meetingId: string;
  openingTime?: string;
  closingTime?: string;
  attendeeSummary?: string;
  agendaNotes: MeetingAgendaMinutes[];
  conclusion?: string;
  chairTitle?: string;
  recorderTitle?: string;
  lunarDate?: string;
  signDate?: string;
  updatedAt: string;
  updatedBy: string;
}

export interface StandaloneAttendanceDoc {
  id: string;
  title: string;
  date: string;
  shift: 'វេនព្រឹក' | 'វេនរសៀល' | 'ពេញមួយថ្ងៃ';
  locName?: string;
  chairPerson?: string;
  recorder?: string;
  participantsMode: 'ALL' | 'CUSTOM' | 'BLANK';
  participants: string[];
  showName?: boolean;
  showGender?: boolean;
  showDuty?: boolean;
  showPhone?: boolean;
  showTime?: boolean;
  showSignCol?: boolean;
  tableOnly?: boolean;
  padTo50?: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface StandaloneMinutesDoc {
  id: string;
  title: string;
  date: string;
  locName?: string;
  chairPerson?: string;
  recorder?: string;
  openingTime?: string;
  closingTime?: string;
  attendeeSummary?: string;
  agendaNotes: MeetingAgendaMinutes[];
  conclusion?: string;
  chairTitle?: string;
  recorderTitle?: string;
  lunarDate?: string;
  signDate?: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface DirectiveMember {
  title: string;
  name: string;
  position: string;
  subject1: string;
  subject2: string;
  role: string;
  classCharge: string;
}

export interface DirectiveSection {
  sectionTitle: string;
  members: DirectiveMember[];
}

export interface DirectiveRecord {
  id: string;
  type?: 'TECH' | 'INSPECT';
  docNumber: string;
  academicYear: string;
  title: string;
  refLines: string;
  intro: string;
  sections: DirectiveSection[];
  duties: string;
  closing: string;
  copyToLines?: string;
  signLunar: string;
  signSolar: string;
  signTitle: string;
  signName: string;
  createdAt: string;
}

export interface InspectionPlan {
  id: string;
  month: number;
  year: number;
  weekNum?: number;
  date: string;
  teacherName: string;
  gender: string;
  gradeClass: string;
  subject: string;
  inspectGroup: string;
  inspectors: string[];
  timeSlot: string;
  note?: string;
  sourceRequestId?: string;
}

export type InspectionRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface InspectionRequest {
  id: string;
  academicYear?: string;
  requesterName: string;
  requesterGender?: string;
  requesterRole?: string;
  inspectType?: string;
  subject: string;
  gradeClass: string;
  lessonTopic?: string;
  preferredDate: string; // YYYY-MM-DD
  timeSlot: string;
  inspectGroup?: string;
  reason: string;
  status: InspectionRequestStatus;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
  linkedPlanId?: string;
  pulledIntoPlanAt?: string;
  pulledIntoPlanBy?: string;
  createdAt: string;
  updatedAt?: string;
}

export type StaffSelfInspectionLevel = 'GOOD' | 'FAIR' | 'IMPROVE';

export interface StaffSelfInspectionCriterionScore {
  index: number; // 1..89 (or 1..10 legacy)
  level: StaffSelfInspectionLevel;
  note?: string;
}

export interface StaffMonthlySelfInspection {
  id: string;
  academicYear?: string;
  month: number; // 1..12
  year: number;
  date: string; // YYYY-MM-DD
  staffId?: string;
  staffName: string;
  staffGender?: string;
  staffDuty?: string;
  staffSubject?: string;
  isHomeroomTeacher?: boolean;
  evaluationMode?: '89' | '10';
  scores: StaffSelfInspectionCriterionScore[];
  sectionComments?: Record<string, string>;
  totalScore: number;
  maxScore: number;
  ratingLabel: string;
  completedHighlights: string;
  challenges: string;
  selfImprovementPlan: string;
  needsInspectionSupport?: boolean;
  supportTopic?: string;
  reviewerAcknowledgeNote?: string;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  submittedAt: string;
  updatedAt: string;
}

export interface InspectionMonthlyReport {
  id: string;
  month: string;
  year: string;
  sec1Improve: string;
  sec1Good: string;
  sec2Improve: string;
  sec2Good: string;
  sec3Improve: string;
  sec3Good: string;
  priorityRecs: string;
  lunarDate: string;
  signDate: string;
  chairTitle: string;
  updatedAt?: string;
}

export interface InspectionIndicatorScore {
  section: number;
  step?: number;
  index: number;
  label: string;
  score: 'GOOD' | 'IMPROVE';
  comment: string;
}

export interface InspectionEvaluation {
  id: string;
  date: string;
  duration: string;
  startTime: string;
  endTime: string;
  gradeClass: string;
  totalStudents: number;
  femaleStudents: number;
  absentStudents: number;
  absentFemale: number;
  subject: string;
  chapter: string;
  lessonNum: string;
  lessonTitle: string;
  teacherName: string;
  gender: string;
  phone: string;
  teachingExperience?: string;
  inspectorName: string;
  inspectGroup: string;
  isHomeroomTeacher?: boolean;
  indicators: InspectionIndicatorScore[];
  sectionComments?: Record<string, string>;
  totalScore: number;
  maxScore?: number;
  recommendations: string;
  teacherComment?: string;
}

export interface ManagementSelfEvalScore {
  index: number; // 1..13
  score: 'GOOD' | 'IMPROVE' | 'UNSET';
  evidenceNote?: string;
}

export interface ManagementSelfEvaluation {
  id: string;
  date: string;
  periodLabel: string;
  evaluatorName: string;
  roleTitle: string;
  lunarDate: string;
  solarDate: string;
  scores: ManagementSelfEvalScore[];
  totalScore: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface ResourceRequest {
  id: string;
  createdAt: string;
  reqType: 'ថវិកា' | 'សម្ភារៈ';
  requesterName: string;
  itemName: string;
  amountQty: string;
  purpose: string;
  recipientName: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  approver?: string;
  rejectReason?: string;
  actionTime?: string;
}

export interface StaffReportSolutionItem {
  challengeIndex?: number;
  status: 'បានដោះស្រាយ' | 'គ្មានដំណោះស្រាយ';
  solution: string;
  solver?: string;
}

export interface StaffReport {
  id: string;
  createdAt: string;
  mode: 'MONTHLY' | 'REALTIME';
  reporterName: string;
  monthYear: string;
  reportDate?: string;
  reportTime?: string;
  duty: string;
  completedWork: string;
  challenges: string;
  solutions: string;
  challengeItems?: string[];
  solutionItems?: StaffReportSolutionItem[];
  nextPlan: string;
  targetMode?: 'ALL' | 'CUSTOM';
  targets?: string[];
  images: string[]; // v6: up to 3 images (data URLs or uploaded paths)
}

export interface SuggestionReply {
  id: string;
  author: string;
  authorRole: string;
  message: string;
  createdAt: string;
}

export interface SuggestionRecord {
  id: string;
  createdAt: string;
  senderName: string;
  category: string;
  title: string;
  content: string;
  isAnonymous: boolean;
  targetMode?: 'ALL' | 'CUSTOM';
  targets?: string[];
  readBy: string[]; // v6: track who read
  replies: SuggestionReply[]; // v6: reply thread
}

export interface NotificationItem {
  id: string;
  createdAt: string;
  targetUser: string; // 'ALL' | 'ADMIN' | 'LEADERSHIP' | 'LIBRARIANS' | exact nameKh
  title: string;
  message: string;
  type:
    | 'INFO'
    | 'LEAVE'
    | 'REQUEST'
    | 'SUGGESTION'
    | 'MEETING'
    | 'ALERT'
    | 'MISSION'
    | 'ATTENDANCE'
    | 'LIBRARY';
  refId?: string;
  isAnnouncement?: boolean;
  senderName?: string;
  readBy: string[];
}

export interface UsageLogRecord {
  id: string;
  timestamp: string; // ISO or YYYY-MM-DD HH:mm:ss
  userName: string;
  userRole: string;
  feature: string; // មុខងារដែលប្រើប្រាស់
  action: string;
  durationSec?: number;
  locationText: string; // GPS / distance
  lat?: number | null;
  lon?: number | null;
  deviceInfo: string; // Device & Browser summary
  screenSize?: string;
}

export interface MonthlyPersonalSummary {
  monthLabel: string;
  totalCheckIns: number;
  onTimeCount: number;
  lateCount: number;
  leaveDays: number;
  missionDays: number;
  meetingCount: number;
}

export interface DailyAdminSummary {
  totalStaff: number;
  expectedToday: number;
  presentToday: number;
  onTimeToday: number;
  lateToday: number;
  earlyToday: number;
  onLeaveToday: number;
  onMissionToday: number;
  absentOrPending: number;
}

export interface StudentScopeStats {
  total: number;
  female: number;
  male: number;
  classCount: number;
  scopeLabel: string;
}

export interface ScholarshipStudentRecord {
  id: string;
  sourceStudentId?: string;
  studentId?: string;
  studentName: string;
  gender: string;
  dobDay: string;
  dobMonth: string;
  dobYear: string;
  pobVillage: string;
  pobCommune: string;
  pobDistrict: string;
  pobProvince: string;
  fatherName: string;
  fatherJob: string;
  motherName: string;
  motherJob: string;
  curVillage: string;
  curCommune: string;
  curDistrict: string;
  curProvince: string;
  guardianName: string;
  guardianJob: string;
  guardianRelation: string;
  grade: string;
  gradeSection: string;
  className?: string;
  schoolName: string;
  hasPoorCard: boolean;
  poorCardType?: string;
  poorCardCode?: string;
  poorCardRaw?: string;
  scholarshipPrograms?: string[]; // e.g. ['សិស្សក្រីក្រ', 'មជជ', 'PB', 'Peach Foundation', ...]
  scholarshipType?: string; // Primary scholarship label
  mjjFundReceived?: boolean; // អាហារូបករណ៍ មជជ៖ ទទួលបានថវិកា
  mjjFundAmount?: string; // ទឹកប្រាក់ទទួលបាន
  mjjFundRound?: string; // ដំណាក់កាល / លើកទី
  mjjFundDate?: string; // ថ្ងៃខែឆ្នាំទទួលថវិកា
  mjjNote?: string; // កំណត់សម្គាល់ មជជ
  importSource?: 'STUDENT_INFO' | 'EXCEL_MJJ_ROSTER' | 'EXCEL_MJJ_FUND' | 'MANUAL';
  academicYear?: string;
  lunarDate?: string;
  solarDate?: string;
  photo?: string;
  savedAt?: string;
}

export type HomeroomStudentStatus = 'រៀនជាក់ស្ដែង' | 'បោះបង់';
export type HomeroomPassFail = 'ជាប់' | 'ធ្លាក់';
export type HomeroomGradeScale = 'ABCDEF' | 'KHMER' | 'BOTH';

export interface HomeroomSubjectConfig {
  name: string;
  maxScore: number;
}

export interface HomeroomStudentExamRow {
  studentId: string;
  studentName: string;
  scores: Record<string, number | ''>;
  studentStatus?: HomeroomStudentStatus;
  passOverride?: '' | HomeroomPassFail;
}

export interface HomeroomExamSheet {
  id: string;
  academicYear: string;
  className: string;
  periodKey: string; // 'DIAGNOSTIC' | 'STANDARD_TEST' | 'M11'..'M10' | 'SEM1_EXAM' | 'SEM2_EXAM' | 'ANNUAL_EXAM'
  subjects: HomeroomSubjectConfig[];
  divisor: number;
  passThreshold?: number;
  gradeScale?: HomeroomGradeScale;
  rows: Record<string, HomeroomStudentExamRow>;
  updatedAt: string;
  updatedBy?: string;
}

export interface HomeroomSemesterConfig {
  id: string;
  academicYear: string;
  className: string;
  sem1Months: string[]; // e.g. ['M11', 'M12', 'M1']
  sem2Months: string[]; // e.g. ['M4', 'M5', 'M6']
  sem1PassThreshold?: number;
  sem2PassThreshold?: number;
  annualPassThreshold?: number;
  sem1Statuses?: Record<string, HomeroomStudentStatus>;
  sem2Statuses?: Record<string, HomeroomStudentStatus>;
  annualStatuses?: Record<string, HomeroomStudentStatus>;
  sem1PassOverrides?: Record<string, '' | HomeroomPassFail>;
  sem2PassOverrides?: Record<string, '' | HomeroomPassFail>;
  annualPassOverrides?: Record<string, '' | HomeroomPassFail>;
  updatedAt: string;
}

export type StudentAttendanceStatus = 'PRESENT' | 'EXCUSED' | 'UNEXCUSED' | 'LATE';

export interface StudentDailyAttendanceRecord {
  id: string;
  academicYear: string;
  date: string; // YYYY-MM-DD
  className: string;
  studentId: string;
  studentName: string;
  status: StudentAttendanceStatus;
  session?: 'ពេញមួយថ្ងៃ' | 'ពេលព្រឹក' | 'ពេលរសៀល';
  note?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface HomeroomGradeCountPair {
  t: number;
  f: number;
}

export interface HomeroomManualGradeCounts {
  A: HomeroomGradeCountPair;
  B: HomeroomGradeCountPair;
  C: HomeroomGradeCountPair;
  D: HomeroomGradeCountPair;
  E: HomeroomGradeCountPair;
  F: HomeroomGradeCountPair;
}

export interface HomeroomManualPeriodGradeEntry {
  totalStudents: number;
  femaleStudents: number;
  activeStudents: number;
  activeFemale: number;
  passTotal: number;
  passFemale: number;
  failTotal: number;
  failFemale: number;
  dropoutTotal: number;
  dropoutFemale: number;
  counts: HomeroomManualGradeCounts;
}

export interface HomeroomManualSubjectRow {
  subject: string;
  totalStudents: number;
  femaleStudents: number;
  counts: HomeroomManualGradeCounts;
}

export interface HomeroomReportDropoutEntry {
  id: string;
  studentId?: string;
  studentName: string;
  gender: string;
  dob: string;
  className: string;
  reason: string;
  reasonDetail?: string;
  village: string;
  semester: 'ឆមាសទី១' | 'ឆមាសទី២' | '';
  month: string;
  contactedGuardian?: '' | 'បានទាក់ទងរួច' | 'មិនទាន់បានទាក់ទង' | 'ទាក់ទងមិនបាន';
  guardianNote?: string;
}

export interface HomeroomReportTransferEntry {
  id: string;
  studentId?: string;
  studentName: string;
  gender: string;
  dob: string;
  className: string;
  transferType: 'ផ្ទេរចូល' | 'ផ្ទេរចេញ';
  semester: 'ឆមាសទី១' | 'ឆមាសទី២' | '';
  fromToPlace?: string;
  reason?: string;
  note?: string;
}

export type HomeroomPromotionStatus = 'ឡើងថ្នាក់' | 'ប្រឡងឡើងថ្នាក់' | 'ត្រួតថ្នាក់';
export type HomeroomPromotionReason =
  | ''
  | 'ធ្លាក់មធ្យមភាគ'
  | 'អវត្តមានច្រើន'
  | 'ធ្លាក់មធ្យមភាគ និងអវត្តមានច្រើន'
  | 'ផ្សេងៗ';

export interface HomeroomReportPromotionEntry {
  id: string;
  studentId?: string;
  studentName: string;
  gender: string;
  dob: string;
  className: string;
  annualAverage: string;
  annualAbsences: string;
  annualStatus: HomeroomPromotionStatus;
  reason?: HomeroomPromotionReason;
  reasonDetail?: string;
  note?: string;
}

export interface HomeroomReportMovementRow {
  className: string;
  startTotal: number;
  startFemale: number;
  dropSem1Total: number;
  dropSem1Female: number;
  inSem1Total: number;
  inSem1Female: number;
  outSem1Total: number;
  outSem1Female: number;
  dropSem2Total: number;
  dropSem2Female: number;
  inSem2Total: number;
  inSem2Female: number;
  outSem2Total: number;
  outSem2Female: number;
}

export interface HomeroomClassReportEntry {
  className: string;
  academicYear: string;
  autoDropoutMeta?: Record<string, Partial<HomeroomReportDropoutEntry>>;
  autoTransferMeta?: Record<string, Partial<HomeroomReportTransferEntry>>;
  autoPromotionMeta?: Record<string, Partial<HomeroomReportPromotionEntry>>;
  autoMovementStart?: { startTotal: number; startFemale: number };
  manualOverallGrades?: Record<string, HomeroomManualPeriodGradeEntry>;
  manualSubjectGrades?: Record<string, HomeroomManualSubjectRow[]>;
  manualDropouts?: HomeroomReportDropoutEntry[];
  manualTransfers?: HomeroomReportTransferEntry[];
  manualPromotions?: HomeroomReportPromotionEntry[];
  manualMovement?: HomeroomReportMovementRow;
  updatedAt?: string;
  updatedBy?: string;
}

export type MjjRegRow = [
  number, // 0: ល.រ
  string, // 1: លេខបណ្ណសមធម៌
  string, // 2: កោត្តនាម-នាម
  string, // 3: ភេទ
  string, // 4: ថ្ងៃ-កំណើត
  string, // 5: ឈ្មោះសាលា (ចាស់)
  string, // 6: ថ្នាក់ទី (ចាស់)
  string, // 7: ឈ្មោះសាលា (ថ្មី)
  string, // 8: ថ្នាក់ទី (ថ្មី)
  string, // 9: បច្ចុប្បន្នភាព
  string, // 10: ថ្ងៃខែ-បច្ចុប្បន្នភាព
  string, // 11: រាជធានី/ខេត្ត
  string, // 12: ក្រុង/ស្រុក/ខណ្ឌ
  string, // 13: ឃុំ/សង្កាត់
  string, // 14: ភូមិ
];

export type MjjCondRow = [
  number, // 0: ល.រ
  string, // 1: លេខបណ្ណសមធម៌
  string, // 2: កោត្តនាម-នាម
  string, // 3: ភេទ
  string, // 4: ថ្ងៃ-កំណើត
  string, // 5: ថ្នាក់ទី
  string, // 6: ស្ថានភាព
  string, // 7: ទឹកលុយ
  string, // 8: កំណត់សម្គាល់
];

export interface MjjPortalMeta {
  meta1Date: string;
  meta1From: string;
  meta1To: string;
  meta2Month: string;
}

export interface MjjPortalData {
  sheet1: MjjRegRow[];
  sheet2: MjjCondRow[];
  meta: MjjPortalMeta;
  updatedAt?: string;
}

export interface LibraryBook {
  id: string;
  code: string;
  title: string;
  author: string;
  category?: string;
  isbn?: string;
  publishYear?: string;
  source?: string;
  bookKind?: 'textbook' | 'general';
  cabinetId?: string;
  shelfCode?: string;
  status: 'available' | 'borrowed' | 'damaged' | 'lost';
  borrower: string;
  borrowerId?: string;
  borrowerStudentId?: string;
  borrowerClass?: string;
  borrowedAt?: string;
  dueDate?: string;
  createdAt?: string;
  qrLabeled?: boolean;
  qrGeneratedAt?: string;
  qrPrintedCount?: number;
  damageNote?: string;
  incidentDate?: string;
  responsiblePerson?: string;
  compensationStatus?: 'pending' | 'compensated' | 'replaced' | 'waived';
  compensationAmount?: number;
  compensationNote?: string;
}

export interface LibraryCabinet {
  id: string;
  code: string;
  name: string;
  zone: string;
  categories: string[];
  shelfCount: number;
  row?: number;
  col?: number;
  color?: string;
  note?: string;
}

export interface LibraryMember {
  id: string;
  memberCode: string;
  name: string;
  role: 'សិស្ស' | 'គ្រូបង្រៀន' | 'បុគ្គលិក';
  className?: string;
  phone?: string;
  createdAt?: string;
}

export interface LibraryDigitalItem {
  id: string;
  title: string;
  author: string;
  category: string;
  format: 'PDF' | 'E-Book' | 'Video' | 'Link';
  url: string;
  sourceId?: string;
  sourceName?: string;
  description?: string;
  addedAt?: string;
}

export interface LibraryTransaction {
  id: string;
  bookCode: string;
  bookTitle: string;
  memberName: string;
  memberCode?: string;
  className?: string;
  action: 'BORROW' | 'RETURN' | 'RENEW';
  date: string;
  dueDate?: string;
  handledBy?: string;
}

export interface LibraryRequestBookItem {
  bookId: string;
  code: string;
  title: string;
  author?: string;
  quantity?: number;
  subject?: string;
}

export interface LibraryRequest {
  id: string;
  type: 'BORROW' | 'RETURN' | 'RENEW' | 'TEACHING_BORROW' | 'HOMEROOM_TEXTBOOK';
  requesterRole?: 'STUDENT' | 'STAFF' | 'GUEST';
  studentId: string;
  studentCode: string;
  studentName: string;
  className: string;
  visitorRole?: string;
  visitorOrganization?: string;
  books: LibraryRequestBookItem[];
  totalTypes?: number;
  totalCopies?: number;
  requestedBorrowDate?: string;
  requestedDueDate?: string;
  returnMonth?: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  rejectionReason?: string;
  createdAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
}

export interface LibraryClassLoan {
  id: string;
  requestId?: string;
  loanKind: 'TEACHING' | 'HOMEROOM_TEXTBOOK';
  staffName: string;
  className: string;
  items: Array<{ title: string; code?: string; quantity: number }>;
  totalTypes: number;
  totalCopies: number;
  borrowedAt: string;
  dueDate?: string;
  returnMonth?: string;
  status: 'active' | 'returned';
  returnedAt?: string;
  approvedBy?: string;
  returnedBy?: string;
}

export interface LibraryReaderLog {
  id: string;
  date: string;
  time: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  className: string;
  visitorType?: 'STUDENT' | 'STAFF' | 'GUEST';
  visitorRole?: string;
  visitorOrganization?: string;
  method:
    | 'QR_SELF'
    | 'LIBRARIAN_BADGE_QR'
    | 'LIBRARIAN_MANUAL'
    | 'STAFF_QR'
    | 'STAFF_BUTTON'
    | 'GUEST_QR';
  distanceMeters?: number | null;
  recordedBy?: string;
}

export interface LibraryDigitalVisit {
  id: string;
  date: string;
  time: string;
  kind: 'portal_open' | 'portal_link' | 'digital_item';
  targetId: string;
  targetName: string;
  targetUrl?: string;
  visitorName?: string;
  visitorType?: 'STUDENT' | 'STAFF' | 'GUEST' | 'PUBLIC_QR';
  className?: string;
  source?: 'QR_STEP1' | 'STUDENT_WORKSPACE' | 'STAFF_VIEW' | 'LIBRARIAN_VIEW';
}

export interface LibraryData {
  books: LibraryBook[];
  members: LibraryMember[];
  digitalItems: LibraryDigitalItem[];
  digitalVisits?: LibraryDigitalVisit[];
  transactions: LibraryTransaction[];
  requests?: LibraryRequest[];
  classLoans?: LibraryClassLoan[];
  readerLogs?: LibraryReaderLog[];
  librarians?: string[];
  cabinets?: LibraryCabinet[];
  internalRules?: string[];
  lastOverdueReminderDate?: string;
  geofenceRadiusMeters?: number;
  requireGeofence?: boolean;
  qrToken?: string;
  updatedAt?: string;
}

export interface StudentDisciplineRecord {
  id: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  className: string;
  academicYear?: string;
  date: string;
  type: 'MERIT' | 'DISCIPLINE';
  category: string;
  points: number;
  description: string;
  recordedBy: string;
  notifiedParent?: boolean;
  createdAt?: string;
}

export interface SchoolCalendarEvent {
  id: string;
  title: string;
  type: 'EXAM' | 'HOLIDAY' | 'MEETING' | 'ANNOUNCEMENT' | 'EVENT';
  startDate: string;
  endDate?: string;
  description: string;
  pinned?: boolean;
  audience: 'ALL' | 'STAFF' | 'STUDENTS';
  createdBy: string;
  createdAt: string;
  telegramSent?: boolean;
}

export interface WeeklyActivityItem {
  id: string;
  date: string;
  endDate?: string;
  timeLabel?: string;
  category: 'MISSION' | 'MEETING' | 'INSPECTION' | 'HOLIDAY' | 'EVENT' | 'ANNOUNCEMENT';
  title: string;
  subtitle?: string;
  participants?: string;
  location?: string;
}

export interface StatePropertyItem {
  id: string;
  assetTag: string;
  sheetType?: '5' | '6' | '7' | '8' | '9'; // សន្លឹកកិច្ចការ 5, 6, 7, 8, 9
  sheetExtra?: Record<string, string | boolean>; // ព័ត៌មានលម្អិតបន្ថែមតាមសន្លឹកនីមួយៗ
  category: string; // តាមប្រភេទ (៤)(ក)
  description: string; // បរិយាយ (៥)
  useDate: string; // ថ្ងៃខែឆ្នាំ ប្រើប្រាស់ (៦)
  manufacturer: string; // អត្តសញ្ញាណកម្ម (៧) -> ឈ្មោះអ្នកផលិត
  modelName: string; // អត្តសញ្ញាណកម្ម (៧) -> ឈ្មោះសំគាល់
  serialNumber: string; // អត្តសញ្ញាណកម្ម (៧) -> លេខតាមធុន
  quantity: number; // បរិមាណ (៨)
  valueRiels: number; // តម្លៃ (រៀល) (៩)
  condition: 'ល្អ' | 'មធ្យម' | 'ខូច' | 'ជម្រះបញ្ជី'; // ស្ថានភាព (១០)(ខ)
  source: string; // ប្រភព
  assignedUser: string; // អ្នកប្រើប្រាស់
  roomLocation?: string;
  note?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface StatePropertyBookData {
  fields: Record<string, string | boolean>;
  buildingSheets?: Array<Record<string, string | boolean>>;
  tables: {
    s2: Array<Record<string, string>>;
    s3: Array<Record<string, string>>;
    s6: Array<Record<string, string>>;
    s7: Array<Record<string, string>>;
    s8: Array<Record<string, string>>;
    s_inc_land?: Array<Record<string, string>>;
    s_inc_bldg?: Array<Record<string, string>>;
    s_inc_tech?: Array<Record<string, string>>;
    s_inc_veh?: Array<Record<string, string>>;
    s_inc_furn?: Array<Record<string, string>>;
    s_short?: Array<Record<string, string>>;
    s_val_summary?: Array<Record<string, string>>;
    s_dec_land?: Array<Record<string, string>>;
    s_dec_bldg?: Array<Record<string, string>>;
    s_dec_tech?: Array<Record<string, string>>;
    s_dec_veh?: Array<Record<string, string>>;
    s_dec_furn?: Array<Record<string, string>>;
    dmsp_land?: Array<Record<string, string>>;
    dmsp_bldg?: Array<Record<string, string>>;
    dmsp_tech?: Array<Record<string, string>>;
    dmsp_veh?: Array<Record<string, string>>;
    dmsp_furn?: Array<Record<string, string>>;
  };
  formQrToken?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export type HomeroomInventoryCategory = '' | 'សការិ' | 'សភការិ' | 'សភពវ' | 'សភបទ';
export type HomeroomInventoryCondition = '' | 'ល្អ' | 'មធ្យម' | 'អន់' | 'ខូច';

export interface HomeroomInventoryRow {
  id: string;
  category: HomeroomInventoryCategory;
  description: string;
  useDate: string;
  manufacturer: string;
  modelName: string;
  serialNumber: string;
  quantity: string;
  valueRiels: string;
  condition: HomeroomInventoryCondition;
  source: string;
  assignedUser: string;
  assetTag: string;
}

export interface HomeroomInventorySheet {
  className: string;
  sheetNo1: string;
  sheetNo2: string;
  orgType: string;
  principalName: string;
  signDay: string;
  signMonth: string;
  signYear: string;
  preparerName: string;
  rows: HomeroomInventoryRow[];
  updatedAt?: string;
  updatedBy?: string;
}

export type HomeroomTextbookCondition = '' | 'ល្អ' | 'មធ្យម' | 'រហែក/ចាស់' | 'បាត់';
export type HomeroomTextbookStatus =
  | 'កំពុងខ្ចី'
  | 'បានសងគ្រប់'
  | 'សងមិនទាន់គ្រប់'
  | 'ខូចខាត/បាត់';

export interface HomeroomTextbookRow {
  id: string;
  studentId: string;
  studentName: string;
  gender: string;
  borrowDate: string;
  subjectCounts: Record<string, number>;
  bookCodes: string;
  borrowedQty: string;
  conditionBorrow: HomeroomTextbookCondition;
  returnDate: string;
  returnedQty: string;
  conditionReturn: HomeroomTextbookCondition;
  status: HomeroomTextbookStatus;
  borrowerSign: string;
  note: string;
}

export interface HomeroomTextbookSheet {
  className: string;
  docNumber: string;
  subjectColumns: string[];
  defaultBorrowDate: string;
  defaultReturnDueDate: string;
  principalName: string;
  librarianName: string;
  teacherName: string;
  signDay: string;
  signMonth: string;
  signYear: string;
  rows: HomeroomTextbookRow[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface SubjectLessonProgressRecord {
  id: string;
  academicYear: string;
  subject: string;
  teacherName?: string;
  scheduledClasses: string[];
  totalLessons: number;
  classTaughtCounts: Record<string, number>;
  note?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface StudentQrAttendanceConfig {
  className: string;
  enabled: boolean;
  allowSelfCheckin: boolean;
  requireClassPin: boolean;
  classPin: string;
  morningStart: string;
  morningLateAfter: string;
  morningEnd: string;
  afternoonStart: string;
  afternoonLateAfter: string;
  afternoonEnd: string;
  defaultSession: 'ពេញមួយថ្ងៃ' | 'ពេលព្រឹក' | 'ពេលរសៀល';
  updatedAt?: string;
  updatedBy?: string;
}

export type YouthCouncilBranch = 'CHILDREN' | 'YOUTH' | 'ADVISORY';
export type YouthCouncilRoleTier = 'ADVISORY' | 'PRESIDENT' | 'VICE_PRESIDENT' | 'MEMBER';
export type YouthCouncilPlanPeriod = 'annual' | 'semester' | 'quarterly' | 'weekly' | 'daily';

export interface YouthCouncilMember {
  id: string;
  memberCode: string; // e.g., CYC-2026-001
  sourceType: 'STUDENT' | 'STAFF' | 'MANUAL';
  sourceId?: string;
  fullName: string;
  gender: string;
  className: string; // ថ្នាក់ ឬ តួនាទីបុគ្គលិក
  branch: YouthCouncilBranch;
  roleTier?: YouthCouncilRoleTier; // ថ្នាក់តួនាទី: ទីប្រឹក្សា | ប្រធាន | អនុប្រធាន | សមាជិក
  role: string; // ប្រធាន, អនុប្រធានទី ១, សមាជិក, ...
  sectorId: number; // 0 = គណៈកម្មាធិការប្រតិបត្តិ/ទីប្រឹក្សា, 1..8 = ៨ ផ្នែកជំនាញ
  includeInDirective?: boolean; // ភ្ជាប់ឈ្មោះចូលលិខិតបង្គាប់ការ PDF ដោយស្វ័យប្រវត្តិ
  linkedDirectiveId?: string; // លេខសម្គាល់លិខិតបង្គាប់ការដែលបានភ្ជាប់ (ទទេ = ភ្ជាប់តាមសាខា)
  phone?: string;
  photo?: string;
  academicYear?: string;
  status?: 'សកម្ម' | 'ផ្អាក' | 'បញ្ចប់អាណត្តិ';
  note?: string;
}

export interface YouthCouncilDirective {
  id: string;
  docNumber: string;
  academicYear: string;
  title: string;
  branchScope: 'ALL' | 'CHILDREN' | 'YOUTH';
  refLines: string;
  article1Intro: string;
  article2Duties: string;
  article3Effect: string;
  copyToLines: string;
  lunarDate: string;
  solarDate: string;
  signTitle: string;
  signName: string;
  createdAt: string;
  updatedAt?: string;
}

export interface YouthCouncilPlanItem {
  id: string;
  periodType: YouthCouncilPlanPeriod;
  subPeriod: string; // e.g. 'ឆមាសទី ១', 'ត្រីមាសទី ១', 'សប្ដាហ៍ទី ១', 'ថ្ងៃចន្ទ'
  dateRange?: string; // e.g. 'វិច្ឆិកា - មករា' or '2026-11-23'
  title: string;
  sectorId: number; // 0 = រួមទាំងអស់, 1..8 = ផ្នែកជំនាញ
  branch: 'ALL' | 'CHILDREN' | 'YOUTH';
  responsible: string;
  expectedOutput: string;
  resources: string;
  status: 'មិនទាន់អនុវត្ត' | 'កំពុងអនុវត្ត' | 'សម្រេចបាន';
  note?: string;
}

export interface YouthCouncilData {
  academicYear: string;
  councilTitle?: string;
  members: YouthCouncilMember[];
  directives: YouthCouncilDirective[];
  plans: YouthCouncilPlanItem[];
  updatedAt?: string;
  updatedBy?: string;
}

// ---------------- SCHOOL ACCOUNTING & FINANCE (MEF & MoEYS SOB/SOF) ----------------

export type FinanceSchoolLevel = 'HIGH_SCHOOL' | 'LOWER_SECONDARY' | 'COMBINED';
export type FinanceQuarter = 'Q1' | 'Q2' | 'Q3' | 'Q4';
export type FinanceBudgetSource = 'SOB_STATE' | 'SIG_SUPPORT' | 'COMMUNITY_DONOR' | 'OTHER';

export interface FinanceSchoolConfig {
  fiscalYear: string;
  bankName: string;
  highSchoolAccountNo: string;
  lowerSecondaryAccountNo: string;
  highSchoolAnnualBudget: number;
  lowerSecondaryAnnualBudget: number;
  highSchoolStudents: number;
  lowerSecondaryStudents: number;
  principalName: string;
  accountantName: string;
  cashierName: string;
  committeeChairName: string;
  committeeViceChairName?: string;
  stockkeeperName?: string;
  districtOfficeName: string;
  provincialDeptName: string;
}

export interface FinanceCashScheduleRow {
  id: string;
  code: number;
  stageName: string; // e.g. 'ថវិកាលើកទី១', 'ត្រីមាសទី១'
  fundType: string; // e.g. 'ថវិកាដំណើរការសាលារៀន SOF ឆមាសទី១'
  depositDate: string; // YYYY-MM-DD or ''
  withdrawDate: string; // YYYY-MM-DD or ''
  withdrawerName: string;
  withdrawerRole: string;
  refNo: string;
  amountRiels: number;
  quarter?: FinanceQuarter;
  schoolLevel?: FinanceSchoolLevel;
}

export interface FinanceBudgetLine {
  id: string;
  schoolLevel: 'HIGH_SCHOOL' | 'LOWER_SECONDARY';
  activityCode?: string; // e.g. '1.1', '1.2', '2.1', '2.2', '2.3', '2.4'
  chapterCode: string; // e.g. '60', '61', '62', '64', '65'
  accountCode: string; // e.g. '60028', '61058', '61108', '60058', '6001'
  accountName: string;
  activityDesc: string;
  source: FinanceBudgetSource;
  q1Amount: number;
  q2Amount: number;
  q3Amount: number;
  q4Amount: number;
  note?: string;
}

export interface FinanceBudgetNotice {
  id: string;
  docNumber: string;
  noticeDate: string; // YYYY-MM-DD
  lunarDate: string;
  solarDate: string;
  schoolLevel: FinanceSchoolLevel;
  quarter: FinanceQuarter;
  fiscalYear: string;
  source: FinanceBudgetSource;
  transferDate: string;
  transferRef: string;
  bankName: string;
  accountNo: string;
  amountRiels: number;
  amountInWords?: string;
  highSchoolShareRiels?: number;
  lowerSecondaryShareRiels?: number;
  purposeSummary: string;
  signerRole?: string;
  signerName?: string;
  placeName?: string;
  note?: string;
  syncedToLedger?: boolean;
  createdBy: string;
  createdAt: string;
}

export interface FinanceBankWithdrawalItem {
  accountCode: string;
  description: string;
  amountRiels: number;
}

export interface FinanceBankWithdrawal {
  id: string;
  docNumber: string;
  requestDate: string;
  lunarDate: string;
  solarDate: string;
  schoolLevel: 'HIGH_SCHOOL' | 'LOWER_SECONDARY';
  quarter: FinanceQuarter;
  bankName: string;
  bankBranch: string;
  accountNo: string;
  chequeOrSlipNo: string;
  withdrawerPrimary: string;
  withdrawerPrimaryRole: string;
  withdrawerPrimaryIdCard?: string;
  withdrawerSecondary: string;
  withdrawerSecondaryRole: string;
  withdrawerSecondaryIdCard?: string;
  purpose: string;
  items: FinanceBankWithdrawalItem[];
  totalAmountRiels: number;
  amountInWords?: string;
  recipientTitle?: string;
  approverRole?: string;
  placeName?: string;
  status: 'PENDING' | 'APPROVED' | 'WITHDRAWN' | 'REJECTED';
  syncedToLedger?: boolean;
  approvedBy?: string;
  approvedAt?: string;
  createdBy: string;
  createdAt: string;
}

export interface FinanceLineItem {
  description: string;
  unit: string;
  quantity: number;
  unitPriceRiels: number;
  totalRiels: number;
  note?: string;
}

export interface FinanceTeacherRequest {
  id: string;
  docNumber: string;
  requestDate: string;
  lunarDate: string;
  solarDate: string;
  requesterName: string;
  requesterRole: string;
  departmentOrClass: string;
  schoolLevel: 'HIGH_SCHOOL' | 'LOWER_SECONDARY';
  quarter: FinanceQuarter;
  accountCode: string;
  activityCode?: string; // e.g. '1'
  subActivityCode?: string; // e.g. '1.1'
  activityTitle?: string; // e.g. 'កិច្ចដំណើរការរដ្ឋបាល'
  purpose: string;
  items: FinanceLineItem[];
  totalAmountRiels: number;
  amountInWords?: string;
  recipientTitle?: string;
  approverRole?: string;
  treasurerName?: string;
  treasurerRole?: string;
  status: 'PENDING' | 'APPROVED' | 'DISBURSED' | 'REJECTED';
  reviewNote?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  voucherNo?: string;
  createdAt: string;
}

export interface FinanceCashDenominationRow {
  denomination: number; // 100000, 50000, 30000, 20000, 15000, 10000, 5000, 2000, 1000, 500, 100
  count: number;
}

export interface FinanceCashCount {
  id: string;
  docNumber: string;
  countDate: string;
  countTime: string;
  lunarDate: string;
  solarDate: string;
  schoolLevel: FinanceSchoolLevel;
  quarter: FinanceQuarter;
  denominations: FinanceCashDenominationRow[];
  physicalCashTotal: number;
  bookCashBalance: number;
  varianceRiels: number;
  varianceReason: string;
  cashierName: string;
  accountantName: string;
  verifierName: string;
  amountInWords?: string;
  viceChairRole?: string;
  treasurerRole?: string;
  approverRole?: string;
  createdAt: string;
}

export interface FinanceProcurementItem {
  id: string;
  schoolLevel: 'HIGH_SCHOOL' | 'LOWER_SECONDARY';
  quarter: FinanceQuarter;
  accountCode: string;
  activityCode?: string;
  subActivityCode?: string;
  activityTitle?: string;
  requesterName?: string;
  requesterRole?: string;
  itemName: string;
  specification: string;
  unit: string;
  quantity: number;
  unitPriceRiels: number;
  totalRiels: number;
  supplierName: string;
  plannedMonth: string;
  status: 'PLANNED' | 'QUOTED' | 'APPROVED' | 'PURCHASED';
  note?: string;
  sourceTeacherRequestId?: string;
  sourceTeacherRequestItemIndex?: number;
}

export interface FinanceMaterialRequest {
  id: string;
  docNumber: string;
  requestDate: string;
  lunarDate: string;
  solarDate: string;
  requesterName: string;
  requesterRole: string;
  departmentOrClass: string;
  schoolLevel: 'HIGH_SCHOOL' | 'LOWER_SECONDARY';
  quarter: FinanceQuarter;
  purpose: string;
  items: Array<{
    itemName: string;
    unit: string;
    quantityRequested: number;
    quantityApproved: number;
    note?: string;
    sourceProcurementItemId?: string;
  }>;
  status: 'PENDING' | 'APPROVED' | 'ISSUED' | 'REJECTED';
  approvedBy?: string;
  recipientTitle?: string;
  stockkeeperName?: string;
  approverRole?: string;
  createdAt: string;
}

export interface FinanceMaterialDistributionRow {
  recipientName: string;
  departmentOrClass: string;
  itemName: string;
  unit: string;
  quantity: number;
  unitPriceRiels?: number;
  receivedDate: string;
  note?: string;
  sourceMaterialRequestId?: string;
  sourceProcurementItemId?: string;
}

export interface FinanceMaterialDistribution {
  id: string;
  docNumber: string;
  distributionDate: string;
  lunarDate: string;
  solarDate: string;
  schoolLevel: FinanceSchoolLevel;
  quarter: FinanceQuarter;
  title: string;
  rows: FinanceMaterialDistributionRow[];
  preparedBy: string;
  approvedBy: string;
  createdAt: string;
}

export interface FinanceLedgerEntry {
  id: string;
  bookType: 'CASH' | 'BANK';
  entryDate: string;
  voucherNo: string;
  schoolLevel: 'HIGH_SCHOOL' | 'LOWER_SECONDARY';
  quarter: FinanceQuarter;
  accountCode: string;
  description: string;
  counterparty: string; // Payer or Payee / Supplier / Teacher
  incomeRiels: number;
  expenseRiels: number;
  invoiceRef?: string;
  note?: string;
  createdBy?: string;
}

export interface FinanceQuotationItem {
  itemName: string;
  unit: string;
  quantity: number;
  vendor1Price: number;
  vendor2Price: number;
  vendor3Price: number;
}

export interface FinanceQuotationComparison {
  id: string;
  docNumber: string;
  date: string;
  lunarDate: string;
  solarDate: string;
  schoolLevel: FinanceSchoolLevel;
  quarter: FinanceQuarter;
  title: string;
  vendor1Name: string;
  vendor2Name: string;
  vendor3Name: string;
  selectedVendorIndex: 1 | 2 | 3;
  selectionReason: string;
  items: FinanceQuotationItem[];
}

export interface FinanceCommitteeMinute {
  id: string;
  docNumber: string;
  meetingDate: string;
  meetingTime: string;
  location: string;
  lunarDate: string;
  solarDate: string;
  schoolLevel: FinanceSchoolLevel;
  quarter: FinanceQuarter;
  agendaTitle: string;
  chairperson: string;
  secretary: string;
  attendeesText: string;
  discussionSummary: string;
  resolutions: string[];
}

export interface FinanceProcurementPlanDoc {
  id: string;
  docNumber: string;
  title: string;
  schoolLevel: FinanceSchoolLevel;
  quarter: FinanceQuarter | 'ALL';
  fiscalYear: string;
  requesterName: string;
  requesterRole: string;
  activityCode: string;
  subActivityCode: string;
  activityTitle: string;
  lunarDate?: string;
  solarDate?: string;
  items: FinanceProcurementItem[];
  totalRiels: number;
  createdAt: string;
}

export interface SchoolFinanceData {
  fiscalYear: string;
  config: FinanceSchoolConfig;
  cashScheduleRows?: FinanceCashScheduleRow[];
  budgetLines: FinanceBudgetLine[];
  budgetNotices: FinanceBudgetNotice[];
  bankWithdrawals: FinanceBankWithdrawal[];
  teacherRequests: FinanceTeacherRequest[];
  cashCounts: FinanceCashCount[];
  procurementItems: FinanceProcurementItem[];
  procurementPlans?: FinanceProcurementPlanDoc[];
  materialRequests: FinanceMaterialRequest[];
  materialDistributions: FinanceMaterialDistribution[];
  ledgerEntries: FinanceLedgerEntry[];
  quotations: FinanceQuotationComparison[];
  committeeMinutes: FinanceCommitteeMinute[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface DatabaseSchema {
  settings: AppSettings;
  employees: Employee[];
  inforHeaders: string[];
  inforRecords: InforRecord[];
  holidays: string[];
  timetable: TimetableEntry[];
  attendance: AttendanceRecord[];
  leaveSettings: LeaveSettings;
  leaveHistory: LeaveRecord[];
  missions: MissionRecord[];
  studentHeaders: string[];
  studentsInfor: StudentRecord[];
  studentMonthly: StudentMonthlyEntry[];
  homeroomExams?: HomeroomExamSheet[];
  homeroomSemesterConfigs?: HomeroomSemesterConfig[];
  studentDailyAttendance?: StudentDailyAttendanceRecord[];
  meetings: MeetingRecord[];
  meetingMinutes: Record<string, MeetingMinutesRecord>;
  standaloneAttendanceDocs?: StandaloneAttendanceDoc[];
  standaloneMinutesDocs?: StandaloneMinutesDoc[];
  directives: DirectiveRecord[];
  inspectionPlans: InspectionPlan[];
  inspections: InspectionEvaluation[];
  inspectionReports?: InspectionMonthlyReport[];
  managementSelfEvaluations?: ManagementSelfEvaluation[];
  inspectionRequests?: InspectionRequest[];
  staffMonthlySelfInspections?: StaffMonthlySelfInspection[];
  resourceRequests: ResourceRequest[];
  staffReports: StaffReport[];
  suggestions: SuggestionRecord[];
  notifications: NotificationItem[];
  usageLogs: UsageLogRecord[];
  secSchoolForm?: Record<string, string | boolean>;
  secSchoolUpdatedAt?: string;
  scholarshipStudents?: ScholarshipStudentRecord[];
  mjjPortal?: MjjPortalData;
  library?: LibraryData;
  studentDiscipline?: StudentDisciplineRecord[];
  schoolEvents?: SchoolCalendarEvent[];
  stateProperties?: StatePropertyItem[];
  statePropertyBook?: StatePropertyBookData;
  homeroomInventories?: Record<string, HomeroomInventorySheet>;
  homeroomTextbooks?: Record<string, HomeroomTextbookSheet>;
  homeroomClassTracks?: Record<string, string>;
  homeroomReports?: Record<string, HomeroomClassReportEntry>;
  lessonProgressRecords?: SubjectLessonProgressRecord[];
  studentQrAttendanceConfigs?: Record<string, StudentQrAttendanceConfig>;
  studentCouncilData?: Record<string, unknown>;
  youthCouncilData?: YouthCouncilData;
  schoolFinanceData?: SchoolFinanceData;
  classTelegramChats?: Record<string, string>;
  operationLogs?: OperationAuditEntry[];
  lastSavedAtMs?: number;
  migrations?: {
    v52CsvImported?: boolean;
    v52ImportedAt?: string;
    infor42Imported?: boolean;
    infor42ImportedAt?: string;
    students1638Imported?: boolean;
    students1638ImportedAt?: string;
    strictAttendanceV2Applied?: boolean;
    strictAttendanceV2At?: string;
    structuredAddressesMigrated?: boolean;
    structuredAddressesMigratedAt?: string;
  };
}

export interface MasterImportRowInput {
  date: string;
  time: string;
  employee: string;
  session: string;
  type: string;
  distance: string;
  status: string;
  method: string;
  reason?: string;
}

export interface OperationAuditEntry {
  id: string;
  timestamp: string;
  module: string;
  method: string;
  path: string;
  actor: string;
  summary: string;
}

export interface MasterImportSummary {
  totalParsed: number;
  attendanceAdded: number;
  attendanceSkipped: number;
  employeesCreated: string[];
  missionsSynced: number;
  leavesSynced: number;
}

export type BiometricKind = 'fingerprint' | 'face';

export interface BiometricCredentialSummary {
  id: string;
  biometricKind: BiometricKind;
  deviceLabel: string;
  deviceType?: string;
  backedUp?: boolean;
  createdAt: string;
  lastUsedAt?: string;
}

export interface UserBiometricStatus {
  passkeys: BiometricCredentialSummary[];
  faceEnrolled: boolean;
  faceEnrolledAt?: string;
  hasActiveSessionToken?: boolean;
}

