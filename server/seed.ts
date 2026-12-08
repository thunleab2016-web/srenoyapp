import type { DatabaseSchema, InforRecord, Employee, StudentRecord } from '../src/types.ts';

export const INFOR_HEADERS: string[] = [
  'អត្តលេខ (A)',
  'គោត្តនាម-នាម (B)',
  'អក្សរឡាតាំង (C)',
  'ភេទ (D)',
  'ថ្ងៃខែឆ្នាំកំណើត (E)',
  'កម្រិតវប្បធម៌/ក្របខណ្ឌ (F)',
  'មុខវិជ្ជាឯកទេស (G)',
  'តួនាទី/ភារកិច្ច (H)',
  'លេខទូរសព្ទ (I)',
  'ថ្ងៃចូលបម្រើការងារ (J)',
  'លេខអត្តសញ្ញាណប័ណ្ណ (K)',
  'ស្ថានភាពគ្រួសារ (L)',
  'អាសយដ្ឋានបច្ចុប្បន្ន (M)',
  'លេខសម្ងាត់គណនី (N)',
  'អ៊ីមែល (O)',
  'បន្ទុកថ្នាក់ (P)',
  'ក្រុមបច្ចេកទេស (Q)',
  'កាំប្រាក់ (R)',
  'កម្រិតសញ្ញាបត្រ (S)',
  'ឆ្នាំឡើងកាំ (T)',
  'លេខគណនីធនាគារ (U)',
  'ឈ្មោះធនាគារ (V)',
  'សញ្ញាបត្របន្ថែម (W)',
  'វគ្គបណ្តុះបណ្តាល (X)',
  'ស្ថានភាពការងារ (Y)',
  'កំណត់សម្គាល់ (Z)',
  'ហត្ថលេខា (AA)',
];

export const STUDENT_HEADERS: string[] = [
  'អត្តលេខ (A)',
  'គោត្តនាម និងនាម (B)',
  'ភេទ (C)',
  'ថ្ងៃខែឆ្នាំកំណើត (D)',
  'ថ្នាក់ទី (E)',
  'លេខទូរសព្ទអាណាព្យាបាល (F)',
  'អាសយដ្ឋាន (G)',
  'ឈ្មោះឪពុក (H)',
  'មុខរបរឪពុក (I)',
  'ឈ្មោះម្ដាយ (J)',
  'មុខរបរម្ដាយ (K)',
  'ស្ថានភាពកំព្រា (L)',
  'បណ្ណក្រីក្រ (M)',
  'ពិការភាព (N)',
  'បញ្ហាសុខភាព (O)',
  'គ្រួសារជួបការលំបាក (P)',
];

const DEFAULT_STAMP_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">
      <circle cx="80" cy="80" r="72" fill="none" stroke="#dc2626" stroke-width="3.5" stroke-dasharray="4 2"/>
      <circle cx="80" cy="80" r="52" fill="none" stroke="#dc2626" stroke-width="2"/>
      <text x="80" y="34" text-anchor="middle" fill="#dc2626" font-size="11" font-family="serif" font-weight="bold">ក្រសួងអប់រំ យុវជន និងកីឡា</text>
      <text x="80" y="82" text-anchor="middle" fill="#dc2626" font-size="13" font-family="serif" font-weight="bold">វិទ្យាល័យ ស្រែណូយ</text>
      <text x="80" y="102" text-anchor="middle" fill="#dc2626" font-size="10" font-family="sans-serif">ស្រុកវ៉ារិន ខេត្តសៀមរាប</text>
    </svg>`
  );

function buildInforValues(emp: Employee): string[] {
  const arr = new Array(27).fill('');
  arr[0] = emp.id;
  arr[1] = emp.nameKh;
  arr[2] = emp.nameLatin;
  arr[3] = emp.gender;
  arr[4] = emp.dob;
  arr[5] = emp.level;
  arr[6] = emp.subject;
  arr[7] = emp.duty;
  arr[8] = emp.phone;
  arr[9] = '2016-10-01';
  arr[11] = 'រៀបការរួច';
  arr[12] = 'ឃុំស្រែណូយ ស្រុកវ៉ារិន ខេត្តសៀមរាប';
  arr[13] = emp.password;
  arr[15] = emp.homeroomClass;
  arr[16] = emp.subject ? `ក្រុម${emp.subject}` : 'រដ្ឋបាល';
  arr[24] = 'កំពុងបម្រើការងារ';
  arr[26] = emp.signatureUrl || '';
  return arr;
}

function makeStudent(
  id: string,
  studentId: string,
  studentName: string,
  gender: string,
  dob: string,
  className: string,
  parentPhone: string,
  address: string,
  orphan: string,
  poverty: string,
  disability: string,
  health: string,
  familyDiff: string
): StudentRecord {
  const values = new Array(16).fill('');
  values[0] = studentId;
  values[1] = studentName;
  values[2] = gender;
  values[3] = dob;
  values[4] = className;
  values[5] = parentPhone;
  values[6] = address;
  values[7] = 'ឪពុកសិស្ស';
  values[8] = 'កសិករ';
  values[9] = 'ម្ដាយសិស្ស';
  values[10] = 'កសិករ';
  values[11] = orphan;
  values[12] = poverty;
  values[13] = disability;
  values[14] = health;
  values[15] = familyDiff; // Column P!
  return {
    id,
    studentId,
    studentName,
    gender,
    dob,
    className,
    parentPhone,
    address,
    values,
    profile: {
      orphan,
      poverty,
      familyDiff,
      disability,
      health,
    },
  };
}

function todayYMD(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function createSeedDatabase(): DatabaseSchema {
  const today = todayYMD();
  const nowYear = new Date().getFullYear();
  const nowMonth = new Date().getMonth() + 1;

  const employees: Employee[] = [
    {
      id: 'EMP-001',
      nameKh: 'យឹម សាអួន',
      nameLatin: 'YIM SAOUN',
      gender: 'ប្រុស',
      dob: '1982-05-12',
      level: 'គ្រូបង្រៀនកម្រិតឧត្តម',
      subject: 'គណិតវិទ្យា',
      duty: 'នាយក',
      phone: '012 889 101',
      password: '171406',
      homeroomClass: '',
      morningIn: '07:00',
      morningOut: '11:30',
      afternoonIn: '13:30',
      afternoonOut: '17:00',
    },
    {
      id: 'EMP-002',
      nameKh: 'ណៃ ទៀន',
      nameLatin: 'NAY TIEN',
      gender: 'ប្រុស',
      dob: '1985-08-20',
      level: 'គ្រូបង្រៀនកម្រិតឧត្តម',
      subject: 'រូបវិទ្យា',
      duty: 'នាយករង',
      phone: '012 774 202',
      password: '171406',
      homeroomClass: '',
      morningIn: '07:00',
      morningOut: '11:30',
      afternoonIn: '13:30',
      afternoonOut: '17:00',
    },
    {
      id: 'EMP-003',
      nameKh: 'សុខ បូរី',
      nameLatin: 'SOK BOREY',
      gender: 'ប្រុស',
      dob: '1988-03-14',
      level: 'គ្រូបង្រៀនកម្រិតឧត្តម',
      subject: 'ព័ត៌មានវិទ្យា',
      duty: 'លេខា',
      phone: '097 554 303',
      password: '171406',
      homeroomClass: '12A',
      morningIn: '07:00',
      morningOut: '11:30',
      afternoonIn: '13:30',
      afternoonOut: '17:00',
    },
    {
      id: 'EMP-004',
      nameKh: 'សុខ ដារ៉ា',
      nameLatin: 'SOK DARA',
      gender: 'ប្រុស',
      dob: '1990-11-05',
      level: 'គ្រូបង្រៀនកម្រិតឧត្តម',
      subject: 'អក្សរសាស្ត្រខ្មែរ',
      duty: 'ប្រធានក្រុមបច្ចេកទេស',
      phone: '088 441 504',
      password: '1234',
      homeroomClass: '10A',
      morningIn: '07:00',
      morningOut: '11:30',
      afternoonIn: '13:30',
      afternoonOut: '17:00',
    },
    {
      id: 'EMP-005',
      nameKh: 'ចាន់ សុភា',
      nameLatin: 'CHAN SOPHEA',
      gender: 'ស្រី',
      dob: '1992-02-18',
      level: 'គ្រូបង្រៀនកម្រិតមូលដ្ឋាន',
      subject: 'ជីវវិទ្យា',
      duty: 'ហេរញ្ញិក',
      phone: '096 332 605',
      password: '1234',
      homeroomClass: '9A',
      morningIn: '07:00',
      morningOut: '11:30',
      afternoonIn: '13:30',
      afternoonOut: '17:00',
    },
    {
      id: 'EMP-006',
      nameKh: 'កែវ មករា',
      nameLatin: 'KEO MAKARA',
      gender: 'ប្រុស',
      dob: '1993-01-10',
      level: 'គ្រូបង្រៀនកម្រិតមូលដ្ឋាន',
      subject: 'គីមីវិទ្យា',
      duty: 'គ្រូបង្រៀន',
      phone: '077 221 706',
      password: '1234',
      homeroomClass: '8A',
      morningIn: '07:00',
      morningOut: '11:30',
      afternoonIn: '13:30',
      afternoonOut: '17:00',
    },
    {
      id: 'EMP-007',
      nameKh: 'លី សុវណ្ណា',
      nameLatin: 'LY SOVANNA',
      gender: 'ស្រី',
      dob: '1994-07-22',
      level: 'គ្រូបង្រៀនកម្រិតមូលដ្ឋាន',
      subject: 'ភាសាអង់គ្លេស',
      duty: 'គ្រូបង្រៀន',
      phone: '092 665 807',
      password: '1234',
      homeroomClass: '7A',
      morningIn: '07:00',
      morningOut: '11:30',
      afternoonIn: '13:30',
      afternoonOut: '17:00',
    },
    {
      id: 'EMP-008',
      nameKh: 'ហេង វិបុល',
      nameLatin: 'HENG VIBOL',
      gender: 'ប្រុស',
      dob: '1991-09-30',
      level: 'គ្រូបង្រៀនកម្រិតឧត្តម',
      subject: 'ប្រវត្តិវិទ្យា',
      duty: 'គ្រូបង្រៀន',
      phone: '015 998 908',
      password: '1234',
      homeroomClass: '',
      morningIn: '07:00',
      morningOut: '11:30',
      afternoonIn: '13:30',
      afternoonOut: '17:00',
    },
  ];

  const inforRecords: InforRecord[] = employees.map((e, i) => ({
    rowNum: i + 7,
    id: e.id,
    nameKh: e.nameKh,
    values: buildInforValues(e),
  }));

  const daysList = ['ចន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍'];
  const timetable: DatabaseSchema['timetable'] = [];
  const slots = ['7-8', '8-9', '9-10', '10-11', '13-14', '14-15', '15-16', '16-17'];
  let ttIdx = 1;
  for (const d of daysList) {
    for (const s of slots) {
      const emp = employees[(ttIdx + daysList.indexOf(d)) % employees.length];
      const emp2 = employees[(ttIdx + 2) % employees.length];
      timetable.push({
        id: `TT-${ttIdx++}`,
        employee: emp.nameKh,
        day: d,
        hourSlot: s,
        subject: emp.subject || 'រដ្ឋបាល',
        gradeClass: emp.homeroomClass || '11A',
        room: `បន្ទប់ ${((ttIdx % 6) + 1)}`,
        note: 'កាលវិភាគបង្រៀនប្រចាំសប្តាហ៍',
      });
      timetable.push({
        id: `TT-${ttIdx++}`,
        employee: emp2.nameKh,
        day: d,
        hourSlot: s,
        subject: emp2.subject || 'ប្រចាំការ',
        gradeClass: emp2.homeroomClass || '9B',
        room: `បន្ទប់ ${((ttIdx % 6) + 2)}`,
        note: 'បង្រៀនតាមកាលវិភាគ',
      });
    }
  }

  const studentsInfor: StudentRecord[] = [
    makeStudent('STU-1', 'S2026-001', 'ចាន់ មករា', 'ប្រុស', '2013-02-14', '7A', '088 112 334', 'ភូមិស្រែណូយ', '', '', '', '', ''),
    makeStudent('STU-2', 'S2026-002', 'សុខ ស្រីនាង', 'ស្រី', '2013-06-21', '7A', '097 223 445', 'ភូមិស្រែណូយ', 'ឪពុក', 'ក្រីក្រកម្រិត១', '', '', 'គ្រួសារលែងលះ នៅជាមួយម្ដាយ'),
    makeStudent('STU-3', 'S2026-003', 'រស់ បញ្ញា', 'ប្រុស', '2012-11-10', '7A', '096 334 556', 'ភូមិវត្ត', '', '', '', '', 'ឪពុកម្ដាយចំណាកស្រុក'),
    makeStudent('STU-4', 'S2026-004', 'គង់ ស្រីពេជ្រ', 'ស្រី', '2012-03-08', '8A', '088 445 667', 'ភូមិប្រាសាទ', '', 'ក្រីក្រកម្រិត២', '', '', 'គ្រួសារទើបផ្លាស់ទីលំនៅ'),
    makeStudent('STU-5', 'S2026-005', 'ពេជ្រ វាសនា', 'ប្រុស', '2011-09-19', '8A', '077 556 778', 'ភូមិត្រពាំង', '', '', '', '', 'ឪពុកធ្វើចំណាកស្រុក'),
    makeStudent('STU-6', 'S2026-006', 'នួន កញ្ញា', 'ស្រី', '2011-04-11', '9A', '012 667 889', 'ភូមិស្រែណូយ', 'ទាំងពីរ', 'ក្រីក្រកម្រិត១', '', '', 'គ្រួសារលែងលះ នៅជាមួយសាច់ញាតិ'),
    makeStudent('STU-7', 'S2026-007', 'លឹម សុខជាតិ', 'ប្រុស', '2010-12-01', '9A', '097 778 990', 'ភូមិកណ្តាល', '', '', 'ពិការដៃ', '', ''),
    makeStudent('STU-8', 'S2026-008', 'អ៊ុន ចរិយា', 'ស្រី', '2009-07-17', '10A', '088 889 112', 'ភូមិស្រែណូយ', '', '', '', 'ខ្សោយបេះដូង', 'ម្ដាយធ្វើចំណាកស្រុក'),
    makeStudent('STU-9', 'S2026-009', 'ធី សុវណ្ណ', 'ប្រុស', '2009-01-25', '10A', '096 990 223', 'ភូមិស្ពាន', '', '', '', '', ''),
    makeStudent('STU-10', 'S2026-010', 'ម៉ៅ រស្មី', 'ស្រី', '2008-05-03', '12A', '015 101 334', 'ភូមិស្រែណូយ', '', 'ក្រីក្រកម្រិត២', '', '', 'គ្រួសារមានអំពើហឹង្សារញឹកញាប់'),
    makeStudent('STU-11', 'S2026-011', 'ហ៊ុន ដារ៉ូ', 'ប្រុស', '2008-08-14', '12A', '092 202 445', 'ភូមិវត្ត', '', '', '', '', ''),
    makeStudent('STU-12', 'S2026-012', 'សែម ស្រីលក្ខណ៍', 'ស្រី', '2008-10-09', '12A', '012 303 556', 'ភូមិប្រាសាទ', 'ម្ដាយ', '', '', '', 'គ្រួសារលែងលះ នៅជាមួយឪពុក'),
  ];

  const gradesSample = ['A', 'B', 'C', 'B', 'D', 'A', 'C', 'B', 'E', 'A', 'B', 'C'];
  const studentMonthly: DatabaseSchema['studentMonthly'] = studentsInfor.map((s, idx) => ({
    academicYear: `${nowYear - 1}-${nowYear}`,
    month: String(nowMonth),
    className: s.className,
    studentId: s.studentId,
    studentName: s.studentName,
    grade: gradesSample[idx % gradesSample.length],
    absent: idx % 3 === 0 ? 1 : 0,
  }));

  return {
    settings: {
      latIn: 13.6815,
      lonIn: 104.0412,
      maxDistIn: 150,
      latOut: 13.6815,
      lonOut: 104.0412,
      maxDistOut: 150,
      allowedStart: '06:30',
      morningInEnd: '11:30',
      afternoonAllowedStart: '12:30',
      afternoonInEnd: '17:00',
      allowedEnd: '17:30',
      requireQr: true,
      qrToken: 'SRAENOY-OFFICE-QR-V6',
      adminNames: 'យឹម សាអួន, ណៃ ទៀន, ធន់ លាប, សុខ បូរី',
      masterPass: '171406',
      telegramToken: '',
      telegramChatId: '',
      stampUrl: DEFAULT_STAMP_SVG,
      allowEmpScheduleEdit: true,
      effectiveStartDate: '2026-11-16',
      enforceTimeWindow: true,
      lateGraceMinutes: 5,
      earlyOutGraceMinutes: 5,
      requireLiveGps: true,
      preventDuplicateShift: true,
      blockOnLeaveOrMission: true,
      minShiftDurationMinutes: 30,
      maxLateCheckInMinutes: 120,
      maxEarlyCheckOutMinutes: 15,
      globalDailySchedules: {
        '0': { isOff: true, morningOff: false, morningIn: '07:00', morningOut: '11:30', afternoonOff: false, afternoonIn: '13:30', afternoonOut: '17:00' },
        '1': { isOff: false, morningOff: false, morningIn: '07:00', morningOut: '11:30', afternoonOff: false, afternoonIn: '13:30', afternoonOut: '17:00' },
        '2': { isOff: false, morningOff: false, morningIn: '07:00', morningOut: '11:30', afternoonOff: false, afternoonIn: '13:30', afternoonOut: '17:00' },
        '3': { isOff: false, morningOff: false, morningIn: '07:00', morningOut: '11:30', afternoonOff: false, afternoonIn: '13:30', afternoonOut: '17:00' },
        '4': { isOff: false, morningOff: false, morningIn: '07:00', morningOut: '11:30', afternoonOff: false, afternoonIn: '13:30', afternoonOut: '17:00' },
        '5': { isOff: false, morningOff: false, morningIn: '07:00', morningOut: '11:30', afternoonOff: false, afternoonIn: '13:30', afternoonOut: '17:00' },
        '6': { isOff: false, morningOff: false, morningIn: '07:00', morningOut: '11:30', afternoonOff: false, afternoonIn: '13:30', afternoonOut: '17:00' },
      },
      orgInfo: {
        province: 'ខេត្តសៀមរាប',
        parentOrg: 'ការិយាល័យអប់រំ យុវជន និងកីឡា',
        district: 'ស្រុកវ៉ារិន',
        orgName: 'វិទ្យាល័យ ស្រែណូយ',
        placeShort: 'ស្រែណូយ',
      },
    },
    employees,
    inforHeaders: INFOR_HEADERS,
    inforRecords,
    holidays: [],
    timetable,
    attendance: [
      {
        id: 'ATT-1',
        date: today,
        time: '06:54:12',
        employee: 'យឹម សាអួន',
        session: 'វេនព្រឹក',
        type: 'ចូល',
        status: 'ទាន់ពេល',
        distance: '12 m',
        method: 'ប៊ូតុងផ្ទាល់',
        lat: 13.6815,
        lon: 104.0412,
      },
      {
        id: 'ATT-2',
        date: today,
        time: '06:58:40',
        employee: 'សុខ ដារ៉ា',
        session: 'វេនព្រឹក',
        type: 'ចូល',
        status: 'ទាន់ពេល',
        distance: '28 m',
        method: 'ស្កែន QR ការិយាល័យ',
        lat: 13.6816,
        lon: 104.0413,
      },
      {
        id: 'ATT-3',
        date: today,
        time: '07:12:05',
        employee: 'កែវ មករា',
        session: 'វេនព្រឹក',
        type: 'ចូល',
        status: 'យឺត (១២ នាទី)',
        distance: '45 m',
        method: 'ប៊ូតុងផ្ទាល់',
        lat: 13.6817,
        lon: 104.0414,
      },
    ],
    leaveSettings: {
      maxAnnualDays: 18,
      approver1: 'យឹម សាអួន',
      approver2: 'ណៃ ទៀន',
      approver3: 'សុខ បូរី',
    },
    leaveHistory: [
      {
        id: 'LV-1',
        createdAt: `${today} 07:15`,
        employee: 'លី សុវណ្ណា',
        leaveType: 'ច្បាប់សម្រាកផ្ទាល់ខ្លួន',
        startDate: today,
        returnDate: today,
        sessionPeriod: 'ពេលព្រឹក',
        days: 1,
        reason: 'ធុរៈគ្រួសារពេលព្រឹក',
        status: 'APPROVED',
        approver: 'យឹម សាអួន',
        actionTime: `${today} 07:20`,
      },
    ],
    missions: [
      {
        id: 'MS-1',
        createdAt: `${today} 08:00`,
        employee: 'ណៃ ទៀន',
        missionName: 'ប្រជុំផ្សព្វផ្សាយផែនការអប់រំស្រុក',
        location: 'ការិយាល័យអប់រំស្រុកវ៉ារិន',
        fromDate: today,
        toDate: today,
        sessionPeriod: 'ពេញមួយថ្ងៃ',
        days: 1,
        assignedBy: 'យឹម សាអួន',
        note: 'នាំយករបាយការណ៍ប្រចាំខែ',
      },
    ],
    studentHeaders: STUDENT_HEADERS,
    studentsInfor,
    studentMonthly,
    meetings: [
      {
        meetingId: 'MTG-1',
        date: today,
        title: 'ប្រជុំក្រុមប្រឹក្សាគរុកោសល្យប្រចាំខែ',
        shift: 'វេនរសៀល',
        purpose: 'ពិនិត្យលទ្ធផលសិក្សាសិស្ស និងត្រៀមអធិការកិច្ចថ្នាក់រៀន',
        participantSummary: 'គណៈគ្រប់គ្រង និងលោកគ្រូអ្នកគ្រូទាំងអស់',
        chairPerson: 'យឹម សាអួន',
        facilitator: 'ណៃ ទៀន',
        recorder: 'សុខ បូរី',
        agendaItems: [
          'ពិនិត្យវត្តមានបុគ្គលិក និងសិស្សប្រចាំខែ',
          'ផែនការចុះអធិការកិច្ចតាមមុខវិជ្ជា',
          'បញ្ហាប្រឈម និងដំណោះស្រាយ',
        ],
        participantsMode: 'ALL',
        participants: [],
        timeIn: '14:00',
        timeOut: '16:30',
        locRequired: false,
        locName: 'សាលប្រជុំ វិទ្យាល័យ ស្រែណូយ',
        lat: 13.6815,
        lon: 104.0412,
        maxDist: 150,
        createdBy: 'យឹម សាអួន',
      },
    ],
    meetingMinutes: {},
    standaloneAttendanceDocs: [],
    standaloneMinutesDocs: [],
    directives: [
      {
        id: 'DIR-1',
        type: 'INSPECT',
        docNumber: '០១២/២៦ អយក.សណន',
        academicYear: `${nowYear - 1}-${nowYear}`,
        title: 'លិខិតបង្គាប់ការស្តីពីការបង្កើតក្រុមការងារបច្ចេកទេស និងអធិការកិច្ចផ្ទៃក្នុង',
        refLines: 'លិខិតលេខ ៤៦ អយក.សណន\nលិខិតលេខ ២៦ អយក.សណន',
        intro: 'គណៈគ្រប់គ្រងនៃវិទ្យាល័យ ស្រែណូយ ស្រុកវ៉ារិន ខេត្តសៀមរាប សម្រេចបង្កើតក្រុមការងារអធិការកិច្ចផ្ទៃក្នុង ដែលមានសមាសភាពដូចខាងក្រោម៖',
        sections: [
          {
            sectionTitle: 'សមាសភាពក្រុមការងារអធិការកិច្ច',
            members: [
              { title: 'លោក', name: 'យឹម សាអួន', position: 'នាយក', subject1: 'គណិតវិទ្យា', subject2: '', role: 'ប្រធាន', classCharge: '' },
              { title: 'លោក', name: 'ណៃ ទៀន', position: 'នាយករង', subject1: 'រូបវិទ្យា', subject2: '', role: 'អនុប្រធាន', classCharge: '' },
              { title: 'លោក', name: 'សុខ ដារ៉ា', position: 'ប្រធានក្រុមបច្ចេកទេស', subject1: 'អក្សរសាស្ត្រខ្មែរ', subject2: '', role: 'សមាជិក', classCharge: '10A' },
              { title: 'លោកស្រី', name: 'ចាន់ សុភា', position: 'ហេរញ្ញិក', subject1: 'ជីវវិទ្យា', subject2: '', role: 'សមាជិក', classCharge: '9A' },
            ],
          },
        ],
        duties: '- រៀបចំផែនការអធិការកិច្ចថ្នាក់រៀនប្រចាំខែ\n- ត្រួតពិនិត្យរដ្ឋបាលគ្រូ រដ្ឋបាលថ្នាក់ និងផ្តល់មតិត្រឡប់ស្ថាបនា',
        closing: 'ក្រុមការងារអធិការកិច្ច ត្រូវអនុវត្តភារកិច្ចឱ្យបានខ្ជាប់ខ្ជួនចាប់ពីថ្ងៃចុះហត្ថលេខានេះតទៅ ។',
        copyToLines: '-ការិ-អយក ស្រុកវ៉ារិន\n-សាមីខ្លួនទុកជាឯកសារ\n-ឯកសារកាលប្បវត្តិ',
        signLunar: 'ថ្ងៃពុធ ៨កើត ខែពិសាខ ឆ្នាំម្សាញ់ សប្តស័ក ព.ស.២៥៦៩',
        signSolar: 'ស្រែណូយ, ថ្ងៃទី១៨ ខែវិច្ឆិកា ឆ្នាំ២០២៦',
        signTitle: 'នាយកសាលា',
        signName: 'យឹម សាអួន',
        createdAt: today,
      },
    ],
    inspectionPlans: [
      {
        id: 'PLAN-1',
        month: nowMonth,
        year: nowYear,
        weekNum: 1,
        date: today,
        teacherName: 'កែវ មករា',
        gender: 'ប្រុស',
        gradeClass: '8A',
        subject: 'គីមីវិទ្យា',
        inspectGroup: 'ក្រុមទី ១',
        inspectors: ['ណៃ ទៀន', 'សុខ ដារ៉ា'],
        timeSlot: '08:00 - 09:00',
        note: 'អធិការកិច្ចជុំទី១',
      },
      {
        id: 'PLAN-2',
        month: nowMonth,
        year: nowYear,
        weekNum: 2,
        date: today,
        teacherName: 'ហេង វិបុល',
        gender: 'ប្រុស',
        gradeClass: '10A',
        subject: 'ប្រវត្តិវិទ្យា',
        inspectGroup: 'ក្រុមទី ២',
        inspectors: ['យឹម សាអួន'],
        timeSlot: '14:00 - 15:00',
        note: 'តាមដានសកម្មភាពបង្រៀន',
      },
    ],
    inspections: [
      {
        id: 'INSP-1',
        date: today,
        duration: '៥០ នាទី',
        startTime: '08:00',
        endTime: '08:50',
        gradeClass: '8A',
        totalStudents: 38,
        femaleStudents: 20,
        absentStudents: 1,
        absentFemale: 0,
        subject: 'គីមីវិទ្យា',
        chapter: '២',
        lessonNum: '៤',
        lessonTitle: 'ប្រតិកម្មគីមី',
        teacherName: 'កែវ មករា',
        gender: 'ប្រុស',
        phone: '077 221 706',
        inspectorName: 'សុខ ដារ៉ា',
        inspectGroup: 'ក្រុមទី ១',
        indicators: [
          { section: 1, index: 0, label: 'ការតុបតែង', score: 'GOOD', comment: 'ស្អាតបាត' },
          { section: 2, index: 6, label: 'កិច្ចតែងការបង្រៀនរៀបចំដោយខ្លួនឯង', score: 'GOOD', comment: 'គ្រប់ជ្រុងជ្រោយ' },
          { section: 3, index: 5, label: 'សកម្មភាពអន្តរកម្មរវាងគ្រូ និងសិស្ស', score: 'IMPROVE', comment: 'បង្កើនសំណួរផុសគំនិតបន្ថែម' },
        ],
        totalScore: 41,
        recommendations: 'បន្តជំរុញសកម្មភាពពិសោធន៍ជាក្រុមសម្រាប់សិស្ស។',
      },
    ],
    inspectionReports: [],
    managementSelfEvaluations: [],
    inspectionRequests: [],
    staffMonthlySelfInspections: [],
    resourceRequests: [
      {
        id: 'REQ-1',
        createdAt: `${today} 08:30`,
        reqType: 'សម្ភារៈ',
        requesterName: 'កែវ មករា',
        itemName: 'ហ្វឺតសរសេរក្ដារខៀន',
        amountQty: '៤ ប្រអប់',
        purpose: 'សម្រាប់ប្រើប្រាស់បង្រៀនមុខវិជ្ជាគីមីវិទ្យា',
        recipientName: 'ចាន់ សុភា (ហេរញ្ញិក)',
        status: 'PENDING',
      },
    ],
    staffReports: [
      {
        id: 'REP-1',
        createdAt: `${today} 09:00`,
        mode: 'MONTHLY',
        reporterName: 'សុខ ដារ៉ា',
        monthYear: `${nowYear}-${String(nowMonth).padStart(2, '0')}`,
        duty: 'ប្រធានក្រុមបច្ចេកទេស',
        completedWork: 'បានរៀបចំប្រជុំក្រុមបច្ចេកទេស និងពិនិត្យកិច្ចតែងការគ្រូប្រចាំខែ',
        challenges: 'សៀវភៅគោលមួយចំនួននៅខ្វះខាតសម្រាប់ថ្នាក់ទី១០',
        solutions: 'ផ្ដល់សន្លឹកកិច្ចការបន្ថែមជូនសិស្ស',
        nextPlan: 'បន្តចុះអធិការកិច្ចថ្នាក់រៀនតាមផែនការ',
        images: [],
      },
    ],
    suggestions: [
      {
        id: 'SUG-1',
        createdAt: `${today} 09:15`,
        senderName: 'ហេង វិបុល',
        category: 'សម្ភារៈបង្រៀន',
        title: 'សំណើបន្ថែមម៉ាស៊ីនបញ្ចាំងស្លាយក្នុងបន្ទប់ពិសោធន៍',
        content: 'សូមគណៈគ្រប់គ្រងពិចារណាបំពាក់ម៉ាស៊ីនបញ្ចាំងស្លាយបន្ថែម ១ គ្រឿង សម្រាប់បង្រៀនមុខវិជ្ជាវិទ្យាសាស្ត្រ និងសង្គម។',
        isAnonymous: false,
        readBy: ['យឹម សាអួន'],
        replies: [
          {
            id: 'SREP-1',
            author: 'យឹម សាអួន',
            authorRole: 'នាយក (Admin)',
            message: 'ទទួលជ្រាប និងដាក់បញ្ចូលក្នុងផែនការថវិកាត្រីមាសបន្ទាប់។',
            createdAt: `${today} 09:40`,
          },
        ],
      },
    ],
    notifications: [
      {
        id: 'NOTIF-1',
        createdAt: `${today} 07:20`,
        targetUser: 'ALL',
        title: 'កំណែអាប់ដែត v6 វិទ្យាល័យ ស្រែណូយ',
        message: 'ប្រព័ន្ធថ្មីបានដាក់ឱ្យប្រើប្រាស់មុខងារ ៥វិនាទីធ្វើបច្ចុប្បន្នភាពស្វ័យប្រវត្តិ និងវេនពេលព្រឹក/រសៀលរួចរាល់។',
        type: 'INFO',
        readBy: [],
      },
    ],
    usageLogs: [
      {
        id: 'LOG-1',
        timestamp: `${today} 07:05:10`,
        userName: 'យឹម សាអួន',
        userRole: 'Admin',
        feature: 'ចុះវត្តមាន',
        action: 'ចូលប្រព័ន្ធ និងពិនិត្យវត្តមានប្រចាំថ្ងៃ',
        durationSec: 120,
        locationText: '13.6815, 104.0412 (12m)',
        lat: 13.6815,
        lon: 104.0412,
        deviceInfo: 'Desktop Chrome / Windows',
        screenSize: '1440x900',
      },
    ],
  };
}
