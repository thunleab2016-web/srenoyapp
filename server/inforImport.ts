import type { DatabaseSchema, Employee, InforRecord, LinkFieldEntry, StaffInforProfile, StructuredAddress } from '../src/types.ts';
import { cleanKhmerText, normalizeName } from './masterImport.ts';
import { formatCambodiaAddress, hasAnyAddressPart, parseCambodiaAddress } from '../src/utils/cambodiaAddress.ts';
import { normalizeGenderValue } from '../src/utils/khmer.ts';
import { buildForwardFilledGroupHeaders, parseDelimitedMatrix } from './studentImport.ts';

const SEED_PLACEHOLDER_NAMES = new Set([
  'សុខ ដារ៉ា',
  'ចាន់ សុភា',
  'កែវ មករា',
  'លី សុវណ្ណា',
  'ហេង វិបុល',
]);

// Canonical 42-staff INFOR dataset provided by admin (EMP-001 .. EMP-042)
export const RAW_INFOR_42_TSV = `EMP-001\tយឹម សាអួន\tYEOM SAOUN\tប្រុស\t11.06.1987\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tពលរដ្ឋ\tនាយក\t01.10.2009\tបរិញ្ញាបត្រ\tគ្រប់គ្រងអប់រំ\t23/06/2026\tច្រនៀង.ស្លែងស្ពាន.ស្រីស្នំ.សៀមរាប\t0979991609\t\t\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\t\t\t\t\t\t\t\t\thttps://lh3.googleusercontent.com/d/1_AQmZD9WOhzr3L9So41JZp0ipC6vEt6t
EMP-002\tណៃ ទៀន\tNAI TIEN\tប្រុស\t05.12.1991\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tគណិតវិទ្យា\tនាយករង\t01.10.2012\tបរិញ្ញាបត្រ\tគ្រប់គ្រងអប់រំ\t23/06/2026\tកាប់ដៃ.ប្រាសាទ.វ៉ារិន.សៀមរាប\t098950011\t\t\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tក3.1\t\t\t\t\t\t\t\thttps://lh3.googleusercontent.com/d/1MuK2FtjB3dGSmhITSEktH_yRbgAqZ875
EMP-003\tធន់ លាប\tTHUN LEAB\tប្រុស\t23.11.1994\tគ្រូបង្រៀនកម្រិតបឋមសិក្សា\tបឋមសិក្សា\tហេរញ្ញិក\t01.10.2013\tបរិញ្ញាបត្រ\tគ្រប់គ្រងអប់រំ\t23/06/2026\tវៀន.ប្រាសាទ.វ៉ារិន.សៀមរាប\t0889844711\t\tមិនមាន\t\tស្រែពោធិ៍.ស្រែណូយ.វ៉ារិន.សៀមរាប\tគ៣\t13/04/2025\t180575532\t\t\t\t\t\thttps://lh3.googleusercontent.com/d/1sYnvlu5jVGvZHIjn4lCouLStSWzlZWAc
EMP-004\tសុខ បូរី\tSOK BOREI\tស្រី\t07 02 1990\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tប្រវត្តិវិទ្យា\tលេខាធិការ\t01.10.2015\tបរិញ្ញាបត្រ\tប្រវត្តិវិទ្យា\t09 មិថុនា 2014\tឬស្សីជួរ បឹងព្រះ បាភ្នំ ព្រៃវែង\t0967257733\t\t\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\t\t13 មេសា 2025\t51117682\t3813-02252995-10\t2901018-1833464-8\t9492/សរ\tsok borey544@ gmail.com\t\thttps://lh3.googleusercontent.com/d/1opyHS0Gqk8u6NSKvNeu7WSaAcKSIecqS
EMP-005\tកា ស៊ីន\tKA SIN\tប្រុស\t04.11.2000\tគ្រូបង្រៀនកម្រិតមូលដ្ឋាន\tអង់គ្លេស-ខ្មែរ\tគ្រូបង្រៀន\t01.10.2021\tបរិញ្ញាបត្រ\tអក្សរសាស្ត្រអង់គ្លេស\t15 មករា 2025\tប្រាសាទ.ប្រាសាទ.វ៉ារិន.សៀមរាប\t070307388\t\t8B\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tខ.3.3\t13.មេសា.2025\t180885252\t3813-04319928-19\t1001023-3247391-8\t11285/សរ\tka.sin.hs@moeys.com\t\thttps://lh3.googleusercontent.com/d/1bLFPGBEHuT2cKysVkDgxODRYL5YNxMjg
EMP-006\tកែវ កល្យាណ\tKEOV KALYAN\tស្រី\t17.01.2000\tគ្រូបង្រៀនកម្រិតមូលដ្ឋាន\tរូប-គីមី\tគ្រូបង្រៀន\t01.10.2020\tបរិញ្ញាបត្រ\tគីមីវិទ្យា\t17/05/2026\tតាប៉ោង.កំពង់ស្វាយ.កំពង់ស្វាយ.កំពង់ធំ\t0977629452\t\t8C\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tខ.3.2\t13 មេសា 2026\t150771627 (1)\t38130397467514\t2000618-1430705-8\tមិនមាន\tkeo.kalyan.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/13z0RKqxRU8_gJ6lvDRRcCZBe1te4_mdC
EMP-007\tក្រួន សុភី\tKROUN SOPHY\tស្រី\t06.04.1996\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tគណិតវិទ្យា\tគ្រូបង្រៀន\t01.10.2020\tបរិញ្ញាបត្រ\tគណិតវិទ្យា\t17/05/ 2026\tអារក្សស្វាយ.នគរធំ.សៀមរាប.សៀមរាប\t011640527\t\t\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tក.3.2\t13 មេសា 2026\t180561328(01)\t38130383615810\t2960823-3165156-8\t11-215/សរ\tkroun.sophy.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/1sAlnwzyhNsGeyR319n8tFrGDjhlaH7Zc
EMP-008\tខុន សុនិតា\tKHON SONITA\tស្រី\t25.09.2000\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tពលរដ្ឋ\tគ្រូបង្រៀន\t01.10.2022\tបរិញ្ញាបត្រ\tសីលធម៌ពលរដ្ឋវិជ្ជា\t\tពាមក្នុង.ពាមកោះស្នា.ស្ទឹងត្រង់.កំពង់ចាម\t069521267\t\t9D\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tក.3.3\t13 មេសា 2026\t62049353\t3813-03264274-17\t2001023-3260860-8\tគ្មាន\tkhon.sonita.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/14UaQFqqIbEF5aQKrutxOY8bZqVBcopaj
EMP-009\tខឿម ឡុន\tkHOEURM LON\tស្រី\t09.10.1994\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tគីមីវិទ្យា\tគ្រូបង្រៀន\t01.10.2014\tបរិញ្ញាបត្រ\tគីមីវិទ្យា\t17/05/  2026\tកន្សែង.សង្វើយ.ជីក្រែង.សៀមរាប\t010294486\t\t12B\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tក.3.1\t13 មេសា 2026\t180533206\t3813-01966995-10\t2941018-1833593-8\t9010/សរ\tKhoeurm.lon.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/1MHlDNxjRfG1GwYAJ7b45LW2jX_5rLmfJ
EMP-010\tចក់ ម៉ាន់ទីង\tCHOK MANNTING\tប្រុស\t06.11.1999\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tរូបវិទ្យា\tគ្រូបង្រៀន\t01.10.2022\tបរិញ្ញាបត្រ\tរូបវិទ្យា\t17/05/ 2026\tដូនទាវ.រលួស.ប្រាសាទបាគង.សៀមរាប\t0977448172\t\t10C\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tក.3.3\t13 មេសា 2026\t180955794\t3813-04298426-19\t1991023-3260862-8\tគ្មាន\tchok.mannting.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/1xf7vFIRf9BaLKFZRmpNxeDmeUOfy4LGU
EMP-011\tឆក ចាន់ណា\tCHHOK CHANNA\tប្រុស\t22.09.1992\tគ្រូបង្រៀនកម្រិតបឋមសិក្សា\tបឋមសិក្សា\tគ្រូបង្រៀន\t01.10.2014\tបរិញ្ញាបត្រ\tអក្សរសាស្ត្រខ្មែរ\t26 កញ្ញា2020\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\t096835947\t\t7G\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tគ3\t13 មេសា2026\t180497983\t3813 01968360 16\t1921018-1833546-8\t9043/សរ\tchhok.channa.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/1qXMi5GQ3D1G6LZooKjC5mwu2830F711_
EMP-012\tឆុង ឈាត់\tCHHONG CHHAT\tប្រុស\t28.02.1984\tគ្រូបង្រៀនកម្រិតមូលដ្ឋាន\tប្ដូរក្របខណ្ធ\tគ្រូបង្រៀន\t01.10.2004\tបរិញ្ញាបត្រ\t\t\tតាប៉ោង.កំពង់ស្វាយ.កំពង់ស្វាយ.កំពង់ធំ\t0975367673\t\t\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\t\t\t\t\t\t\t\t\thttps://lh3.googleusercontent.com/d/1Hkr9HBzN6aSfyiR2W1lYVNOoFcia_gJQ
EMP-013\tឈឿង ហ្វុង\tCHHOEURNG FONG\tប្រុស\t05.05.1995\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tពលរដ្ឋ\tគ្រូបង្រៀន\t01.10.2018\tបរិញ្ញាបត្រ\t\t\tខ្ជាយត្បូង.ដងទង់.ដងទង់.កំពត\t0963712497\t\t10D\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\t\t\t110447536(01)\t3813-03228732-17\t\t\tchhoeurng.fong.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/1TOxxOTRcovmebC7eS-kTQsRqV9ANaGci
EMP-014\tណុច រ៉ានូ\tNOCH RANOU\tស្រី\t17.04.1997\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tប្រវត្តិវិទ្យា\tគ្រូបង្រៀន\t01.10.2022\tបរិញ្ញាបត្រ\tប្រវត្តិវិទ្យា\t17 ឧសភា 2026\tស្លាកែត.ក្រវ៉ា.បារាយរណ៍.កំពង់ធំ\t0976643327\t\t8D\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tក.3.3\t13 មេសា 2026\t150693957\t38130419944612\t2971023-3260874-8\t\tnoch.ranou.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/1lOA2ajJFQwI-rdEv3z6iBZ-B5bjD6cPO
EMP-015\tណេង ឬទ្ធី\tNENG RETHY\tប្រុស\t20.03.1990\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tអក្សរសាស្រ្ដ\tអនុប្រធានក្រុមបច្ចេកទេស\t01.10.2020\tបរិញ្ញាបត្រ\tអក្សរសាស្ដ្រខ្មែរ\t17 ឧសភា 2026\tទី៣.រកាខ្នុរ.ក្រូចឆ្មា.កំពង់ចាម\t010748372\t\t10B\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tក.3.2\t13 មេសា 2026\t61399517\t34960177312911\t1901118-1902615-8\t11-213/សរ\tneng.rethy.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/1qJS_Cqbu5ZNsu4PGC52vK2QaVSu-yMz4
EMP-016\tណៅឃន សុនាថតា\tNAOKHORN SONEATA\tស្រី\t22.02.2003\tគ្រូបង្រៀនកម្រិតបឋមសិក្សា\tបារាំង-គណិត\tគ្រូបង្រៀន\t01.10.2021\tបរិញ្ញាបត្រ\tសង្គមសាស្ត្រ មនុស្សសាស្ត្រ\t23 មេសា 2025\tចំបក់ហែ.ពួក.ពួក.សៀមរាប\t011846684\t\t7C\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tខ.3.3\t13 មេសា 2025\t180974631\t3813-04185678-14\t2031023-3247386-8\t11287/សរ\tsoneatarany@gmail.com\t\thttps://lh3.googleusercontent.com/d/18P9QuIkEors3oZTO0Zw-P5JOaKAeBONa
EMP-017\tថា គន្ធា\tTHA KUNTHEA\tស្រី\t01.01.1971\tគ្រូបង្រៀនកម្រិតបឋមសិក្សា\tខ្មែរ-ពលរដ្ឋ\tគ្រូបង្រៀន\t01.10.1992\tស.ទុតិយភូមិ\t\t\tឆ្កែកូន.គោកឃ្មុំ.បាត់ដំបង.បាត់ដំបង\t017733699\t\t\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\t\t\t\t\t\t\t\t\thttps://lh3.googleusercontent.com/d/1lgWexJm74U1HOI4SVHCr2YEcpPu-Xu6-
EMP-018\tទិ សុវណ្ណៈ\tTI SOVANNAK\tប្រុស\t03.02.1992\tគ្រូបង្រៀនកម្រិតបឋមសិក្សា\tកីឡា\tគ្រូបង្រៀន\t01.10.2018\tស.ទុតិយភូមិ\t\t\tអង់ឃ្លាំង.ប្រឡាយ.ស្ទោង.កំពង់ធំ\t090200036\t\t8F\t\tទួលគ្រួស.បន្ទាយស្រី.សៀមរាប\tខ.3.1\t13.មេសា.2026\t180566892\t34980139814419\t190823-3165459-8\t10673/សរ\tsovannakti65@gmail.com\t\thttps://lh3.googleusercontent.com/d/1Z9j-hEyWr_0TL9uPKE83Fpf-1dGaoE-p
EMP-019\tធី សុផារី\tTHY SOPHARY\tស្រី\t08.08.1995\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tជីវវិទ្យា\tគ្រូបង្រៀន\t01.10.2018\tបរិញ្ញាបត្រជាន់ខ្ពស់\tជីវវិទ្យា\t06 កញ្ញា 2026\tមហរ៍.ជ័យ.កំពង់ស្វាយ.កំពង់ធំ\t011894698\t\t9B\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tក.3.1\t13 មេសា 2026\t150521184\t38130322868116\t2950823-3165151-8\t10670/សរ\tthy.sophary.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/1caZ6OY_ChQHZurEC07GGDoGLayogepeG
EMP-020\tនី សាវ៉ាន់\tNY SAVEAN\tស្រី\t15.06.1996\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tអក្សរសាស្រ្ដ\tគ្រូបង្រៀន\t01.10.2025\tបរិញ្ញាបត្រ\tអក្សរសាស្ត្រខ្មែរ\t\tទទា ក្របីរៀល ពួក សៀមរាប\t0964177750\t\t7B\t\tទទា ក្របីរៀល សៀមរាប សៀមរាប\tក.3.4\t\t180559355 (01)\t34830509806917\t2960223-3055608\tគ្មាន\tnysavean516@gmail.com\t\thttps://lh3.googleusercontent.com/d/1g50Cd2-AnVistitVbI3fJmv63Ac89_oZ
EMP-021\tនួន រតនា\tNUON RATHANA\tប្រុស\t20.04.1995\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tពត៌មានវិទ្យា\tគ្រូបង្រៀន\t01.10.2020\tបរិញ្ញាបត្រ\tពត៌មានវិទ្យា\t19 សីហា 2018\tដំដែកលើ.ដំដែក.សូទ្រនិគម.សៀមរាប\t093828027\t\t\t\tស្រែពោធិ៍.ស្រែណូយ.វ៉ារិន.សៀមរាប\tក.3.2\t13 មេសា 2026\t180535858 (01)\t34810383720413\t1950823-3165157-8\t11212/សរ\tnuon.rathana.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/1E3opymPV9yHVBIIt7GPfLL7rHAGfjliH
EMP-022\tនឿន ចំប៉ា\tNOEURN CHAMPA\tស្រី\t18.06.1993\tគ្រូបង្រៀនកម្រិតមូលដ្ឋាន\tខ្មែរ-ពលរដ្ឋ\tគ្រូបង្រៀន\t01.10.2015\tបរិញ្ញាបត្រ\tឣក្សរសាស្រ្តខ្មែរ\t03 ធ្នូ 2019\tកន្ទ្រាំង.កន្ទ្រាំង.ប្រាសាទបាគង.សៀមរាប\t0976864931\t\t8E\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tខ.២.៣\t13 មេសា 2025\t180629038\t38130226079610\t2931018-1833589-8\t10688/សរ\tnoeurn champa.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/1yHXfdsOXpfe1E6Hj6L45fFokqruhtKie
EMP-023\tបុន សាវ័ន\tBON SAVORN\tប្រុស\t11.04.1990\tគ្រូបង្រៀនកម្រិតមូលដ្ឋាន\tខ្មែរ-ពលរដ្ឋ\tគ្រូបង្រៀន\t01.10.2010\tបរិញ្ញាបត្រ\tឣក្សរសាស្រ្តខ្មែរ\t03 ធ្នូ 2019\tពពេល.រហាល.ព្រះនេត្រព្រះ.បន្ទាយមានជ័យ\t0976581184\t\t9A\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tខ.២.៣\t13 មេសា 2025\t190587129\t0200-01707258-18\t1901018-1833534-8\t10765/សរ\tBON.savorn.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/1_xJPi54jpxlV5lOEZFpKZvPEgXRGFLJw
EMP-024\tម ភ័ណ្ឌ\tMOR PHORN\tប្រុស\t04.02.1993\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tជីវវិទ្យា\tគ្រូបង្រៀន\t01.10.2017\tបរិញ្ញាបត្រ\tជីវវិទ្យា\t17/05/2026\tកោះឫស្សី.ត្រពាំងបី.ឈូក.កំពត\t098491198\t\t10A\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tក.3.1\t13 មេសា 2025\t110449900\t38130174475416\t193101818265428\t\tmor.phorn.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/1rBRO18aTHWLytjQkZfSod3ZGAUGuuz3w
EMP-025\tមាស វត្ថា\tMEAS VATTHA\tស្រី\t03.03.1993\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tអង់គ្លេស\tគ្រូបង្រៀន\t01.10.2018\tបរិញ្ញាបត្រ\tអង់គ្លេស\t17/05/2026\tផ្សារឃ្លាំង.ផ្សារឃ្លាំង.សូទ្រនិគម.សៀមរាប\t085531259\t\t9C\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tក.៣.១\t13 មេសា 2026\t180535275(01)\t38130322884910\t2930823-3165150-8\t10671/សរ\tmeas.vattha.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/1Z5pd3PdrMspcGnugPqxsAR78E3rKEq4B
EMP-026\tម៉ុន សេរីវឌ្ឍនា\tMON SEREYVATHANA\tប្រុស\t14.01.2001\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tគណិតវិទ្យា\tគ្រូបង្រៀន\t01.10.2025\tបរិញ្ញាបត្រ\tគណិតវិទ្យា\t\tកន្ទ្រាំង កន្ទ្រាំង ប្រាសាទបាគង សៀមរាប\t078661152\t\t7E\t\tកន្ទ្រាំង.កន្ទ្រាំង.ប្រាសាទបាគង សៀមរាប\tក.3.4\t\t180933164\t34830488123616\t\t\tvathanamon@gmail.com\t\thttps://lh3.googleusercontent.com/d/1y8Qdg7L0goWaYS989p_QLATbXbyy1ZsI
EMP-027\tរិន មករ៉ា\tRIN MAKARA\tប្រុស\t01.01.1995\tគ្រូបង្រៀនកម្រិតបឋមសិក្សា\tបឋមសិក្សា\tគ្រូបង្រៀន\t01.10.2016\tស.ទុតិយភូមិ\t\t\tឯកភាព.ត្រពាំងប្រិយ៍.អន្លង់វែង.ឧត្តមានជ័យ\t0884979482\t\t7F\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tគ.៦\t13 មេសា 2025\t200181913\t34800252485314\t\tគ្មាន\trin.makara.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/1LhInBuSVJWuXF0Rcx0Jz46xG77XyZL_T
EMP-028\tលួន ស្រីនាង\tLUON SREYNEANG\tស្រី\t18.12.2002\tគ្រូបង្រៀនកម្រិតមូលដ្ឋាន\tគីមីវិទ្យា\tគ្រូបង្រៀន\t01.10.2023\tបរិញ្ញាបត្រ\tគីមីវិទ្យា\t17/05/2026\tភ្នំតូច ពេជ្រចិន្ដា ភ្នំព្រឹក បាត់ដំបង\t067779291\t\t7A\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tខ.3.3\t01 តុលា 2024\t180941903\t03000395848817\t2020126-4874135-8\tគ្មាន\tluonsreyneang21@gmail.com\t\thttps://lh3.googleusercontent.com/d/1XeJ5pO6GWlLwTIjHILrv5ysdYR79wl6z
EMP-029\tលឿ ឡា\tLOEUR LA\tប្រុស\t26.07.1989\tគ្រូបង្រៀនកម្រិតបឋមសិក្សា\tបឋមសិក្សា\tគ្រូបង្រៀន\t01.10.2012\tបរិញ្ញាបត្រ\tអក្សរសាស្ត្រអង់គ្លេស\t11 ធ្នូ 2019\tព្រៃយាង.ក្ដីរុន.ពួក.សៀមរាប\t017633882\t\t7D\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tគ2\t13 មេសា 2026\t180831715\t34550159899712\t1891018-1833532-8\t8430/សរ\tLoeur.la.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/1pWcyLOyZ9qty3xSFhLzd7kHoioDHDQEv
EMP-030\tវង់ ម៉ៅ\tVONG MAO\tប្រុស\t15.02.1987\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tអង់គ្លេស\tគ្រូបង្រៀន\t01.10.2017\tបរិញ្ញាបត្រ\tប្រវត្តិវិទ្យា\t17/05/ 2026\tថ្នល់បណ្ដោយ.ព្រះដាក់.បន្ទាយស្រី\t077983835\t\t12C\t\tខ្នារផ្ទោល.ស្រែណូយ.វ៉ារិន.សៀមរាប\tក.3.1\t13 មេសា 2025\t180525622\t38130278522711\t1871018-1826403-8\t10325/សរ\tvong.mao.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/1-CJYVRc-jnPLNiCnOA24_G19HQHHOh1k
EMP-031\tសុខ មុនីធីតា\tSOK MONYTHYDA\tស្រី\t28.04.1999\tគ្រូបង្រៀនកម្រិតមូលដ្ឋាន\tគណិត-រូប\tគ្រូបង្រៀន\t01.10.2018\tបរិញ្ញាបត្រ\tគណិតវិទ្យាអនុវត្ត\t22.សីហា.2020\tឆ្កែកូន.គោកឃ្មុំ.បាត់ដំបង.បាត់ដំបង\t078289933\t\t\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tខ.3.1\t13.មេសា.2026\t170963677\t3813-03-229042-14\t2990823-3165159-8\t10679/សរ\tsok.monythyda.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/16RSBCiW9ABeCJ6AS8i-easWM8h2uUbDV
EMP-032\tសុខ សាខន\tSOK SAKHON\tប្រុស\t09.10.1971\tគ្រូបង្រៀនកម្រិតមូលដ្ឋាន\tខ្មែរ-ពលរដ្ឋ\tគ្រូបង្រៀន\t01.10.1992\tធ្លាក់.ទុតិយភូមិ\t\t\tថ្មគោល.តាម៉ឺន.បាត់ដំបង.បាត់ដំបង\t017733699\t\t\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tខ.2.1\t13.មេសា.2025\t1710200238\t\t\t\t\t\thttps://lh3.googleusercontent.com/d/19MDw2GLIl9QZzGgCiJkUzD1GkUhzLkoz
EMP-033\tស្រី ដានី\tSREY DANY\tស្រី\t03.05.1997\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tផែនដីវិទ្យា\tគ្រូបង្រៀន\t01.10.2020\tបរិញ្ញាបត្រ\tប្រវត្តិវិទ្យា\t17/05/ 2026\tបុស្ស.ដំដែក.សូទ្រនិគម.សៀមរាប\t077949371\t\t8A\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tក.3.2\t13 មេសា 2026\t180496588\t34570383685919\t2970823-3165155-8\t11214/សរ\tsrey.dany.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/19EJ0ieGvkol2heTrQcT9_2O2wiVGKKBY
EMP-034\tហ៊ត់ សុចិន្ដា\t\tស្រី\t01.10.2000\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tភូមិវិទ្យា\tគ្រូបង្រៀន\t01.10.2025\tបរិញ្ញាបត្រ\t\t\tព្រែចង្ក្រាន ស៊ីធរកណ្ដាល ព្រៃវែង\t011875445\t\t\t\tព្រែចង្ក្រាន ស៊ីធរកណ្ដាល ព្រៃវែង\t\t\t\t\t\t\t\t\t#N/A
EMP-035\tហួរ ហ៊ីន\tHUO HIN\tប្រុស\t13.10.1987\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tអក្សរសាស្រ្ដ\tប្រធានក្រុមបច្ចេកទេស\t01.10.2022\tបរិញ្ញាបត្រ\tអក្សរសាស្ដ្រខ្មែរ\t17 ឧសភា 2026\tខ្នារជើង.ក្រូចគរ.ក្រឡាញ់.សៀមរាប\t0962620406\t\t11C\t\tអណ្ដូងចាន់.ស្រែណូយ.វ៉ារិន.សៀមរាប\tក.3.3\t13.មេសា.2026\t180390306\t3813-02247733-16\t1871023-3260865-8\t\thuoh.2013@gmail.com\t\thttps://lh3.googleusercontent.com/d/1dAHvp2weMYdTHr_EFCLugmi70LHZGEOg
EMP-036\tហេង ប្រសិដ្ឋ\tHENG BROSITH\tប្រុស\t16.12.1998\tគ្រូបង្រៀនកម្រិតមូលដ្ឋាន\tអប់រំកាយ\tគ្រូបង្រៀន\t01.10.2021\tស.ទុតិយភូមិ\t\t\tព្រៃគុយ.អំពិល.ប្រាសាទបាគង.សៀមរាប\t017570564\t\t\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\t\t\t\t\t\t\t\t\thttps://lh3.googleusercontent.com/d/1_OAcuUt0KS2nclNxADgntvLgD8YLrLO4
EMP-037\tឡៅ ឡុង\tLAO LONG\tប្រុស\t01.10.1991\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tគណិតវិទ្យា\tអនុប្រធានក្រុមបច្ចេកទេស\t01.10.2017\tបរិញ្ញាបត្រ\tគណិតវិទ្យា\t17/05/2026\tប្រាសាទ.សំរោងយា.ពួក.សៀមរាប\t0868772221\t\t12A\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tក.3.1\t13 មេសា 2025\t180507248\t38130278519119\t1911018-1826491-8\t10324/សរ\tlao.loung.hs@moey.gov.kh\t\thttps://lh3.googleusercontent.com/d/1hAb2h9E0-c89CSNrbEO6Q_mWpqx3xeYu
EMP-038\tអ៊ុច គឹមហួ\tUCH KIMHOUR\tប្រុស\t15.11.1992\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tភូមិវិទ្យា\tគ្រូបង្រៀន\t01.10.2019\tបរិញ្ញាបត្រ\tភូមិវិទ្យា\t17/05/2026\tកំពង់សំបូរក្រោម.ព្រែកថ្មី.កោះធំ.កណ្ដាល\t093757052\t\t11B\t\tស្រែពោធិ៍.ស្រែណូយ.វ៉ារិន.សៀមរាប\tក.3.2\t13.មេសា.2025\t021064165\t38130360784116\t1920823-3165154-8\t11064/សរ\tuch.kimhour.hs@moeys.giv.kh\t\thttps://lh3.googleusercontent.com/d/1f-pIzon2ABuA6zaXQwCvDIxAT_PBkSr7
EMP-039\tឯក តុលា\tEK TOLA\tប្រុស\t01.04.1992\tគ្រូបង្រៀនកម្រិតឧត្តមសិក្សា\tគណិតវិទ្យា\tប្រធានក្រុមបច្ចេកទេស\t01.10.2016\tបរិញ្ញាបត្រ\tគណិតវិទ្យា\t17/05/2026\tស្នួល.ស្រឡៅ.បារាយណ៍.កំពង់ធំ\t0973008096\t\t11A\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tក.2.4\t13.មេសា.2026\t150783457\t38130254030716\t1921018-1826503-8\t10323/សរ\tek.tola.hs@moeys.gov.kh\t\thttps://lh3.googleusercontent.com/d/1UObGB_vguN4d4JcxUhIQjq4ByRD912Ng
EMP-040\tមាស ចំរើន\t#N/A\tស្រី\t03.07.2002\tគ្រូផ្អែលើកិច្ចព្រមព្រៀង ឧត្តមសិក្សា\tរូបវិទ្យា\tគ្រូបង្រៀន\t26.11.2026\tបរិញ្ញាបត្រ\tរូបវិទ្យា\t\tវត្ត.ស្រែណូយ.វ៉ារិន .សៀមរាប\t0972552036\t\t\t\tវត្ត.ស្រែណូយ.វ៉ារិន.សៀមរាប\tគ្មាន\tគ្មាន\t180934917\tគ្មាន\t2021224-4085060-ឃ\tគ្មាន\tmeaschamroeun03@gmail.com\t\t#N/A
EMP-041\tទឹម ម៉ារឌី\t#N/A\tស្រី\t20.11.2001\tគ្រូផ្អែលើកិច្ចព្រមព្រៀង ឧត្តមសិក្សា\tគីមីវិទ្យា\tគ្រូបង្រៀន\t26.11.2026\tបរិញ្ញាបត្រ\tគីមីវិទ្យា\t\tដូនទាវ.រលួស.ប្រាសាទបាគង.សៀមរាប\t011409014\t\t\t\tដំណាក់ធំ.ស្ទឹងមានជ័យ.មានជ័យ.ភ្នំពេញ\t\t\t\t\t\t\t\t\t#N/A
EMP-042\tតូ សោម\t#N/A\tស្រី\t05.12.2001\tគ្រូផ្អែលើកិច្ចព្រមព្រៀង ឧត្តមសិក្សា\tភាសាខ្មែរ\tគ្រូបង្រៀន\t26.11.2026\tបរិញ្ញាបត្រ\tអក្សរសាស្រ្តខ្មែរ\t\tឧទ័យ /ល្វាក្រាំង /វ៉ារិន /សៀមរាប\t0889646158\t\t\t\tឧទ័យ /ល្វាក្រាំង /វ៉ារិន /សៀមរាប\tគ្មាន\t\t180934978\tគ្មាន\tគ្មាន\tគ្មាន\tsoum.ssp2020@gmail.com\t\t#N/A`;

function sanitizeCell(val: unknown): string {
  const s = cleanKhmerText(String(val ?? '')).trim();
  if (!s || s === '#N/A' || s === 'N/A') return '';
  return s;
}

function sanitizeOptional(val: unknown): string {
  const s = sanitizeCell(val);
  if (!s) return '';
  const low = s.toLowerCase();
  if (low === 'គ្មាន' || low === 'មិនមាន' || s === '-' || low === 'n/a' || low === 'none') {
    return '';
  }
  return s;
}

function normStaffHeaderToken(raw: unknown): string {
  return sanitizeCell(raw)
    .toLowerCase()
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\([a-z0-9]+\)/gi, '')
    .replace(/\s+/g, '');
}

const KH_DIGITS_MAP = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'] as const;
function toAsciiDigitsStr(val: string): string {
  return String(val || '').replace(/[០-៩]/g, (c) => {
    const idx = KH_DIGITS_MAP.indexOf(c as (typeof KH_DIGITS_MAP)[number]);
    return idx >= 0 ? String(idx) : c;
  });
}
function toKhmerDigitStr(val: string): string {
  return String(val || '').replace(/\d/g, (d) => KH_DIGITS_MAP[Number(d)] || d);
}

function parseStaffTeacherLevel(rawLevel: string): { framework: string; tier: string } {
  const l = String(rawLevel || '').trim();
  const framework = l.includes('កិច្ចព្រមព្រៀង') ? 'កិច្ចព្រមព្រៀង' : 'ក្របខ័ណ្ឌ';
  let tier = 'ឧត្តមសិក្សា';
  if (l.includes('បឋម')) tier = 'កម្រិតបឋម';
  else if (l.includes('មូលដ្ឋាន')) tier = 'មូលដ្ឋាន';
  else if (l.includes('ឧត្តម')) tier = 'ឧត្តមសិក្សា';
  return { framework, tier };
}

function formatStaffTeacherLevel(framework: string, tier: string): string {
  const fw = framework || 'ក្របខ័ណ្ឌ';
  const t = tier || 'ឧត្តមសិក្សា';
  if (fw === 'កិច្ចព្រមព្រៀង') {
    const tierLabel = t === 'កម្រិតបឋម' ? 'កម្រិតបឋមសិក្សា' : t;
    return `គ្រូផ្អែកលើកិច្ចព្រមព្រៀង ${tierLabel}`;
  }
  if (t === 'កម្រិតបឋម') return 'គ្រូបង្រៀនកម្រិតបឋមសិក្សា';
  if (t === 'មូលដ្ឋាន') return 'គ្រូបង្រៀនកម្រិតមូលដ្ឋាន';
  return 'គ្រូបង្រៀនកម្រិតឧត្តមសិក្សា';
}

function parseStaffSalaryParts(raw: string): { group: string; subTier: string; step: string } {
  const clean = toAsciiDigitsStr(String(raw || '').replace(/\s+/g, '').trim());
  if (!clean || clean === 'មិនមាន') {
    return { group: 'មិនមាន', subTier: '', step: '១' };
  }
  const groupMatch = clean.match(/^[កខគ]/);
  const group = groupMatch ? groupMatch[0] : 'មិនមាន';
  const numMatches = clean.match(/\d+/g) || [];
  let subTier = '';
  let stepNum = 1;
  if (numMatches.length >= 2) {
    subTier = toKhmerDigitStr(numMatches[0] || '');
    stepNum = Math.min(10, Math.max(1, parseInt(numMatches[1] || '1', 10) || 1));
  } else if (numMatches.length === 1) {
    stepNum = Math.min(10, Math.max(1, parseInt(numMatches[0] || '1', 10) || 1));
  }
  return {
    group,
    subTier: ['១', '២', '៣'].includes(subTier) ? subTier : '',
    step: toKhmerDigitStr(String(stepNum)),
  };
}

function parseStaffHomeroomParts(raw: string): { grade: string; section: string } {
  const clean = toAsciiDigitsStr(String(raw || '').trim().toUpperCase());
  if (!clean || clean === 'មិនមាន') return { grade: 'មិនមាន', section: 'A' };
  const m = clean.match(/^(7|8|9|10|11|12)\s*([A-H])/);
  if (m) return { grade: m[1], section: m[2] };
  const gOnly = clean.match(/^(7|8|9|10|11|12)/);
  if (gOnly) return { grade: gOnly[1], section: 'A' };
  return { grade: 'មិនមាន', section: 'A' };
}

function parseStaffEduParts(rawLevel: string, rawExtra: string): { eduLevel: string; eduOther: string; eduExamDate: string; eduGradDate: string } {
  const lvl = String(rawLevel || '').trim();
  let eduLevel = 'សញ្ញាបត្របរិញ្ញាបត្រ';
  let eduOther = '';
  if (!lvl) {
    eduLevel = 'សញ្ញាបត្របរិញ្ញាបត្រ';
  } else if (lvl === 'បរិញ្ញាបត្រ' || lvl === 'សញ្ញាបត្របរិញ្ញាបត្រ') {
    eduLevel = 'សញ្ញាបត្របរិញ្ញាបត្រ';
  } else if (lvl === 'បរិញ្ញាបត្រជាន់ខ្ពស់' || lvl === 'សញ្ញាបត្របរិញ្ញាបត្រជាន់ខ្ពស់') {
    eduLevel = 'សញ្ញាបត្របរិញ្ញាបត្រជាន់ខ្ពស់';
  } else if (lvl === 'ស.ទុតិយភូមិ' || lvl === 'សញ្ញាបត្រមធ្យមសិក្សាទុតិយភូមិ') {
    eduLevel = 'សញ្ញាបត្រមធ្យមសិក្សាទុតិយភូមិ';
  } else if (lvl === 'មធ្យមសិក្សាទុតិយភូមិ') {
    eduLevel = 'មធ្យមសិក្សាទុតិយភូមិ';
  } else if (lvl === 'អនុបណ្ឌិត') {
    eduLevel = 'អនុបណ្ឌិត';
  } else if (lvl === 'បណ្ឌិត') {
    eduLevel = 'បណ្ឌិត';
  } else {
    eduLevel = 'ផ្សេងៗ';
    eduOther = lvl;
  }
  const extra = String(rawExtra || '').trim();
  let eduExamDate = '';
  let eduGradDate = '';
  if (extra) {
    if (extra.includes('•')) {
      const [left, ...rest] = extra.split('•');
      eduExamDate = left.trim();
      eduGradDate = rest.join('•').trim();
    } else if (/\d{2,4}/.test(extra)) {
      eduGradDate = extra;
    } else {
      eduExamDate = extra;
    }
  }
  return { eduLevel, eduOther, eduExamDate, eduGradDate };
}

function normalizeSignatureCellValue(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const formulaMatch = trimmed.match(/^=\s*IMAGE\s*\(\s*["']([^"']+)["']/i);
  const candidate = formulaMatch?.[1]?.trim() || trimmed;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(candidate)) return candidate;
  if (/^https?:\/\//i.test(candidate)) return candidate;
  return '';
}

export interface ParsedInforStaffRow {
  id: string;
  nameKh: string;
  values: string[];
  photoUrl?: string;
  signatureUrl?: string;
  profile: StaffInforProfile;
}

export function parseInforTsvText(rawText: string): string[][] {
  const matrix = parseDelimitedMatrix(rawText);
  const parsedRows: string[][] = [];
  for (const cols of matrix) {
    const id = sanitizeCell(cols[0]);
    const nameKh = sanitizeCell(cols[1]);
    if (!nameKh) continue;
    // Skip accidental header or instruction line
    if (!id.startsWith('EMP-') && /បញ្ជូល|អត្តលេខ|id|គោត្តនាម|នាមត្រកូល/i.test(nameKh + (cols[2] || ''))) continue;
    if (!id && !cols[3]) continue;
    parsedRows.push(cols.map((c) => String(c ?? '')));
  }
  return parsedRows;
}

export function buildInforValuesFromSheetCols(
  cols: string[],
  existingValues?: string[],
  existingEmp?: Employee
): string[] {
  const id = sanitizeCell(cols[0]) || existingEmp?.id || '';
  const nameKh = sanitizeCell(cols[1]) || existingEmp?.nameKh || '';
  const nameLatin = sanitizeCell(cols[2]) || existingEmp?.nameLatin || '';
  const rawGender = sanitizeCell(cols[3]);
  const gender = rawGender ? normalizeGenderValue(rawGender) : existingEmp?.gender ? normalizeGenderValue(existingEmp.gender) : 'ប្រុស';
  const dob = sanitizeCell(cols[4]) || existingEmp?.dob || '';
  const level = sanitizeCell(cols[5]) || existingEmp?.level || '';
  const subject = sanitizeCell(cols[6]) || existingEmp?.subject || '';
  const rawDuty = sanitizeCell(cols[7]).replace(/^\.+/, '').trim();
  const duty = rawDuty || existingEmp?.duty || 'គ្រូបង្រៀន';
  const startDate = sanitizeCell(cols[8]);
  const degreeLevel = sanitizeCell(cols[9]);
  const majorName = sanitizeCell(cols[10]);
  const degreeDate = sanitizeCell(cols[11]);
  const birthPlace = sanitizeCell(cols[12]);
  const phone = sanitizeCell(cols[13]) || existingEmp?.phone || '';
  const homeroomClass = sanitizeOptional(cols[15]);
  const currentAddr = sanitizeCell(cols[17]);
  const salaryGrade = sanitizeOptional(cols[18]);
  const gradeUpDate = sanitizeOptional(cols[19]);
  const nationalId = sanitizeOptional(cols[20]);
  const bankAcc = sanitizeOptional(cols[21]);
  const officerOrNssfId = sanitizeOptional(cols[22]);
  const prakasNum = sanitizeOptional(cols[23]);
  const email = sanitizeCell(cols[24]).replace(/\s+/g, '');
  const driveImgUrl = sanitizeCell(cols[26]);

  const existingPass = existingValues?.[13] || existingEmp?.password || '';
  const defaultPass =
    existingPass ||
    (['យឹម សាអួន', 'ណៃ ទៀន', 'សុខ បូរី'].includes(nameKh) ? '171406' : '1234');

  const existingCustomSig =
    existingValues?.[26] && existingValues[26].startsWith('data:image')
      ? existingValues[26]
      : existingEmp?.signatureUrl && existingEmp.signatureUrl.startsWith('data:image')
      ? existingEmp.signatureUrl
      : '';

  const techGroup =
    /នាយក|លេខា|ហេរញ្ញិក|ហិរញ្ញិក/.test(duty) && !subject
      ? 'រដ្ឋបាល'
      : subject
      ? `ក្រុម${subject}`
      : 'រដ្ឋបាល';

  const extraDegree = [majorName, degreeDate].filter(Boolean).join(' • ');
  const notes = [
    officerOrNssfId ? `ប.ស.ស/មន្ត្រី៖ ${officerOrNssfId}` : '',
    prakasNum ? `ប្រកាស៖ ${prakasNum}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  const values = new Array(27).fill('');
  values[0] = id; // A - អត្តលេខ
  values[1] = nameKh; // B - គោត្តនាម-នាម
  values[2] = nameLatin; // C - អក្សរឡាតាំង
  values[3] = gender; // D - ភេទ
  values[4] = dob; // E - ថ្ងៃខែឆ្នាំកំណើត
  values[5] = level; // F - កម្រិតវប្បធម៌/ក្របខណ្ឌ
  values[6] = subject; // G - មុខវិជ្ជាឯកទេស
  values[7] = duty; // H - តួនាទី/ភារកិច្ច
  values[8] = phone; // I - លេខទូរសព្ទ
  values[9] = startDate; // J - ថ្ងៃចូលបម្រើការងារ
  values[10] = nationalId; // K - លេខអត្តសញ្ញាណប័ណ្ណ
  values[11] = existingValues?.[11] || ''; // L - ស្ថានភាពគ្រួសារ
  values[12] = currentAddr; // M - អាសយដ្ឋានបច្ចុប្បន្ន
  values[13] = defaultPass; // N - លេខសម្ងាត់គណនី
  values[14] = email; // O - អ៊ីមែល
  values[15] = homeroomClass; // P - បន្ទុកថ្នាក់
  values[16] = techGroup; // Q - ក្រុមបច្ចេកទេស
  values[17] = salaryGrade; // R - កាំប្រាក់
  values[18] = degreeLevel; // S - កម្រិតសញ្ញាបត្រ
  values[19] = gradeUpDate; // T - ឆ្នាំឡើងកាំ
  values[20] = bankAcc; // U - លេខគណនីធនាគារ
  values[21] = bankAcc ? 'ACLEDA' : ''; // V - ឈ្មោះធនាគារ
  values[22] = extraDegree; // W - សញ្ញាបត្របន្ថែម
  values[23] = birthPlace ? `កំណើត៖ ${birthPlace}` : ''; // X - វគ្គបណ្តុះបណ្តាល / ទីកន្លែងកំណើត
  values[24] = 'កំពុងបម្រើការងារ'; // Y - ស្ថានភាពការងារ
  values[25] = notes; // Z - កំណត់សម្គាល់
  values[26] = existingCustomSig || driveImgUrl || ''; // AA - ហត្ថលេខា / រូបភាព
  return values;
}

function buildProfileFromLegacyCols(cols: string[], values: string[]): StaffInforProfile {
  const { framework, tier } = parseStaffTeacherLevel(values[5]);
  const edu = parseStaffEduParts(values[18], values[22]);
  const sal = parseStaffSalaryParts(values[17]);
  const hr = parseStaffHomeroomParts(values[15]);
  const bpRaw = sanitizeCell(cols[12]);
  const caRaw = sanitizeCell(cols[17]);
  const nssf = sanitizeOptional(cols[22]);
  const prakas = sanitizeOptional(cols[23]);
  const parsedBp = parseCambodiaAddress(bpRaw);
  const parsedCa = parseCambodiaAddress(caRaw);

  return {
    birthPlace: hasAnyAddressPart(parsedBp) ? parsedBp : undefined,
    currentAddress: hasAnyAddressPart(parsedCa) ? parsedCa : undefined,
    teacherFramework: framework,
    teacherTier: tier,
    eduLevel: edu.eduLevel,
    eduOther: edu.eduOther || undefined,
    eduExamDate: edu.eduExamDate || undefined,
    eduGradDate: edu.eduGradDate || undefined,
    salaryGroup: sal.group,
    salarySubTier: sal.subTier,
    salaryStep: sal.step,
    salaryGradeDate: values[19] || undefined,
    homeroomGrade: hr.grade,
    homeroomSection: hr.section,
    nssfCardNo: nssf || undefined,
    prakasNo: prakas || undefined,
    workStatus: values[24] || 'កំពុងបម្រើការងារ',
  };
}

/**
 * Header-driven Google Sheet / GEIP / MoEYS staff parser with legacy 27-col TSV fallback.
 */
export function parseInforSheetText(rawText: string): ParsedInforStaffRow[] {
  const matrix = parseDelimitedMatrix(rawText);
  if (matrix.length === 0) return [];

  let headerRowIdx = -1;
  let headerTokens: string[] = [];
  let bestScore = -1;

  for (let r = 0; r < Math.min(matrix.length, 25); r++) {
    const tokens = matrix[r].map(normStaffHeaderToken);
    const hasNameCol = tokens.some(
      (t) =>
        t.includes('គោត្តនាម') ||
        t.includes('នាមត្រកូល') ||
        t.includes('ឈ្មោះគ្រូ') ||
        t.includes('ឈ្មោះបុគ្គលិក') ||
        t.includes('staffname') ||
        t.includes('teachername') ||
        t.includes('fullname') ||
        t === 'ឈ្មោះ'
    );
    const hasStaffKeyword = tokens.some(
      (t) =>
        t.includes('តួនាទី') ||
        t.includes('ភារកិច្ច') ||
        t.includes('ក្របខណ្ឌ') ||
        t.includes('ក្របខ័ណ្ឌ') ||
        t.includes('ឯកទេស') ||
        t.includes('កាំប្រាក់') ||
        t.includes('ប្រាក់បៀវត្ស') ||
        t.includes('អត្តលេខមន្ត្រី') ||
        t.includes('អត្តលេខមន្ដ្រី') ||
        t.includes('ប្រកាស') ||
        t.includes('គរុកោសល្យ') ||
        t.includes('position') ||
        t.includes('duty') ||
        t.includes('subject')
    );
    const looksPureStudentSheet =
      tokens.some((t) => t.includes('ឈ្មោះសិស្ស') || t.includes('អត្តលេខសិស្ស')) && !hasStaffKeyword;

    if (hasNameCol && hasStaffKeyword && !looksPureStudentSheet) {
      let score = 0;
      if (tokens.some((t) => t.includes('តួនាទី') || t.includes('ភារកិច្ច') || t.includes('duty'))) score += 3;
      if (tokens.some((t) => t === 'ភេទ' || t === 'gender' || t === 'sex')) score += 3;
      if (tokens.some((t) => t.includes('អត្តលេខ') || t.includes('emp'))) score += 2;
      if (tokens.some((t) => t.includes('ឯកទេស') || t.includes('កម្រិត'))) score += 2;
      if (tokens.filter(Boolean).length >= 5) score += 1;
      if (score >= bestScore) {
        bestScore = score;
        headerRowIdx = r;
        headerTokens = tokens;
      }
    }
  }

  // Fallback to legacy 27-col headless TSV/CSV format when no header row is found
  if (headerRowIdx === -1) {
    const legacyRows = parseInforTsvText(rawText);
    return legacyRows.map((cols, idx) => {
      const vals = buildInforValuesFromSheetCols(cols);
      const id = vals[0] || `EMP-${String(idx + 1).padStart(3, '0')}`;
      vals[0] = id;
      const profile = buildProfileFromLegacyCols(cols, vals);
      return {
        id,
        nameKh: vals[1],
        values: vals,
        photoUrl: vals[26]?.startsWith('http') ? vals[26] : undefined,
        profile,
      };
    });
  }

  const rawHeaderRow = matrix[headerRowIdx];
  const rawGroupRow = headerRowIdx > 0 ? matrix[headerRowIdx - 1] : [];
  const maxWidth = Math.max(
    rawHeaderRow.length,
    rawGroupRow.length,
    ...matrix.slice(0, 30).map((r) => r.length)
  );
  const forwardRawGroup =
    headerRowIdx > 0 ? buildForwardFilledGroupHeaders(rawGroupRow, maxWidth) : new Array(maxWidth).fill('');
  const groupTokens = forwardRawGroup.map(normStaffHeaderToken);

  const isExcluded = (t: string, excludePreds: string[]) => excludePreds.some((ex) => t.includes(ex));
  const findCol = (preds: string[], excludePreds: string[] = []): number => {
    for (const p of preds) {
      const idx = headerTokens.findIndex((t) => t && t === p && !isExcluded(t, excludePreds));
      if (idx !== -1) return idx;
    }
    for (const p of preds) {
      const idx = headerTokens.findIndex((t) => t && t.startsWith(p) && !isExcluded(t, excludePreds));
      if (idx !== -1) return idx;
    }
    for (const p of preds) {
      const idx = headerTokens.findIndex((t) => t && t.includes(p) && !isExcluded(t, excludePreds));
      if (idx !== -1) return idx;
    }
    return -1;
  };
  const findColWithGroupFallback = (preds: string[], excludePreds: string[] = []): number => {
    const direct = findCol(preds, excludePreds);
    if (direct !== -1) return direct;
    for (const p of preds) {
      const idx = groupTokens.findIndex((t) => t && t.includes(p) && !isExcluded(t, excludePreds));
      if (idx !== -1) return idx;
    }
    return -1;
  };
  const findSplitAddrPart = (partPreds: string[], groupRegex: RegExp, directSuffixRegex?: RegExp): number => {
    for (let i = 0; i < headerTokens.length; i++) {
      const ht = headerTokens[i] || '';
      const gt = groupTokens[i] || '';
      if (!ht) continue;
      if (partPreds.some((p) => ht === p || ht.startsWith(p) || ht.includes(p))) {
        if (groupRegex.test(gt) || (directSuffixRegex && directSuffixRegex.test(ht))) {
          return i;
        }
      }
    }
    return -1;
  };

  const colId = findCol(['អត្តលេខបុគ្គលិក', 'លេខកូដបុគ្គលិក', 'empid', 'staffid', 'អត្តលេខ'], ['មន្ត្រី', 'មន្ដ្រី', 'geip', 'សិស្ស', 'បណ្ណ', 'ប័ណ្ណ']);
  const colCivilId = findCol(['អត្តលេខមន្ត្រីរាជការ', 'អត្តលេខមន្ដ្រីរាជការ', 'អត្តលេខមន្ត្រី', 'អត្តលេខមន្ដ្រី', 'civilserviceid', 'officerid']);
  const colGeipId = findCol(['geip-id', 'geipid', 'លេខកូដgeip']);
  const colHonorific = findCol(['នាមសព្ទ', 'ងារ', 'title', 'prefix']);
  const colSurname = findCol(['នាមត្រកូល', 'គោត្តនាម', 'surname', 'lastname'], ['និងនាម', '-នាម', 'ឡាតាំង']);
  const colGiven = findCol(['នាមខ្លួន', 'givenname', 'firstname', 'ឈ្មោះ'], ['ឡាតាំង', 'ធនាគារ', 'ប្ដី', 'ប្រពន្ធ', 'សាលា', 'គ្រឹះស្ថាន']);
  const colFullName = findCol(
    ['គោត្តនាមនិងនាម', 'គោត្តនាម-នាម', 'នាមត្រកូលនិងនាមខ្លួន', 'ឈ្មោះគ្រូ', 'ឈ្មោះបុគ្គលិក', 'fullname', 'staffname', 'teachername', 'namekh', 'ឈ្មោះ'],
    ['ឡាតាំង', 'ធនាគារ', 'ប្ដី', 'ប្រពន្ធ', 'សាលា']
  );
  const colNameLatin = findCol(['អក្សរឡាតាំង', 'ឈ្មោះឡាតាំង', 'namelatin', 'latinname', 'englishname', 'latin']);
  const colGender = findCol(
    ['ភេទ', 'gender', 'sex'],
    ['ប្រភេទ', 'ប្រភេទក្របខណ្ឌ', 'ប្រភេទកិច្ចសន្យា', 'ប្រភេទបណ្ណ']
  );
  const colDob = findCol(['ថ្ងៃខែឆ្នាំកំណើត', 'ថ្ងៃកំណើត', 'dob', 'birthdate', 'birthday']);
  const colNationality = findCol(['សញ្ជាតិ', 'nationality']);
  const colEthnicity = findCol(['ជនជាតិ', 'ethnicity']);

  const colLevel = findCol(['ប្រភេទក្របខណ្ឌ', 'ប្រភេទក្របខ័ណ្ឌ', 'ជាគ្រូកម្រិត', 'កម្រិតគ្រូ', 'ក្របខ័ណ្ឌ', 'ក្របខណ្ឌ', 'level'], ['កាំប្រាក់', 'វប្បធម៌', 'គរុកោសល្យ']);
  const colFramework = findCol(['ប្រភេទក្របខណ្ឌ', 'ប្រភេទក្របខ័ណ្ឌ', 'framework']);
  const colTier = findCol(['កម្រិតបង្រៀន', 'កម្រិតគ្រូ', 'tier']);
  const colSubject = findCol(['មុខវិជ្ជាឯកទេស', 'ឯកទេសបង្រៀន', 'មុខវិជ្ជាបង្រៀន', 'ឯកទេស', 'subject'], ['ទី២', 'វប្បធម៌']);
  const colSubject1 = findCol(['មុខវិជ្ជាទី១', 'មុខវិជ្ជាបង្រៀនទី១', 'subject1']);
  const colSubject2 = findCol(['មុខវិជ្ជាទី២', 'មុខវិជ្ជាបង្រៀនទី២', 'subject2']);
  const colDuty = findCol(['តួនាទីភារកិច្ច', 'តួនាទី/ភារកិច្ច', 'តួនាទី', 'ភារកិច្ច', 'duty', 'position', 'role'], ['បន្ថែម']);
  const colAdditionalRoles = findCol(['តួនាទីបន្ថែម', 'additionalrole']);
  const colStartDate = findCol(['ថ្ងៃខែឆ្នាំចូលបម្រើការងារ', 'ថ្ងៃចូលបម្រើការងារ', 'ថ្ងៃចូលក្របខណ្ឌ', 'startdate'], ['សាលាបច្ចុប្បន្ន']);
  const colCurSchoolStart = findCol(['ថ្ងៃចូលសាលាបច្ចុប្បន្ន', 'ថ្ងៃមកដល់សាលា', 'ថ្ងៃចូលបម្រើការងារនៅសាលា']);
  const colDegreeLevel = findCol(['កម្រិតវប្បធម៌ចុងក្រោយ', 'កម្រិតវប្បធម៌', 'កម្រិតសញ្ញាបត្រ', 'សញ្ញាបត្រ', 'education', 'degree'], ['គរុកោសល្យ', 'បន្ថែម']);
  const colDegreeMajor = findCol(['ជំនាញសញ្ញាបត្រ', 'ឯកទេសសញ្ញាបត្រ', 'major']);
  const colDegreeDate = findCol(['ថ្ងៃប្រឡងបញ្ចប់', 'ឆ្នាំបញ្ចប់', 'ថ្ងៃទទួលសញ្ញាបត្រ', 'graduatedate']);
  const colGradSchool = findCol(['គ្រឹះស្ថានសិក្សាបញ្ចប់', 'សាកលវិទ្យាល័យ', 'សាលាបញ្ចប់']);
  const colPedagogyLevel = findCol(['កម្រិតគរុកោសល្យ', 'សញ្ញាបត្រគរុកោសល្យ', 'គរុកោសល្យ', 'pedagogy'], ['សាលា', 'វិទ្យាស្ថាន']);
  const colPedagogySchool = findCol(['សាលាគរុកោសល្យ', 'វិទ្យាស្ថានគរុកោសល្យ', 'គ្រឹះស្ថានបណ្ដុះបណ្ដាល']);

  const colBirthPlace = findColWithGroupFallback(['ទីកន្លែងកំណើត', 'birthplace', 'pob']);
  const colBpVillage = findSplitAddrPart(['ភូមិ', 'village'], /កំណើត|birth/, /កំណើត/);
  const colBpCommune = findSplitAddrPart(['ឃុំ', 'សង្កាត់', 'commune'], /កំណើត|birth/, /កំណើត/);
  const colBpDistrict = findSplitAddrPart(['ស្រុក', 'ក្រុង', 'ខណ្ឌ', 'district'], /កំណើត|birth/, /កំណើត/);
  const colBpProvince = findSplitAddrPart(['ខេត្ត', 'រាជធានី', 'province'], /កំណើត|birth/, /កំណើត/);

  const colCurrAddr = findCol(['អាសយដ្ឋានបច្ចុប្បន្ន', 'ទីលំនៅបច្ចុប្បន្ន', 'អាសយដ្ឋាន', 'address'], ['កំណើត']);
  const colAdVillage = findSplitAddrPart(['ភូមិ', 'village'], /បច្ចុប្បន្ន|ទីលំនៅ|អាសយដ្ឋាន|current|address/, /បច្ចុប្បន្ន/);
  const colAdCommune = findSplitAddrPart(['ឃុំ', 'សង្កាត់', 'commune'], /បច្ចុប្បន្ន|ទីលំនៅ|អាសយដ្ឋាន|current|address/, /បច្ចុប្បន្ន/);
  const colAdDistrict = findSplitAddrPart(['ស្រុក', 'ក្រុង', 'ខណ្ឌ', 'district'], /បច្ចុប្បន្ន|ទីលំនៅ|អាសយដ្ឋាន|current|address/, /បច្ចុប្បន្ន/);
  const colAdProvince = findSplitAddrPart(['ខេត្ត', 'រាជធានី', 'province'], /បច្ចុប្បន្ន|ទីលំនៅ|អាសយដ្ឋាន|current|address/, /បច្ចុប្បន្ន/);

  const colPhone = findCol(['លេខទូរសព្ទ', 'លេខទូរស័ព្ទ', 'ទូរស័ព្ទ', 'ទូរសព្ទ', 'phone', 'tel'], ['telegram', 'ទី២', 'បន្ទាន់']);
  const colTelegramPhone = findCol(['telegram', 'ទូរស័ព្ទទី២', 'លេខtelegram']);
  const colEmail = findCol(['អ៊ីមែល', 'អ៊ីម៉ែល', 'email']);
  const colHomeroom = findCol(['បន្ទុកថ្នាក់', 'ជាគ្រូបន្ទុកថ្នាក់', 'homeroom']);
  const colTeachingClasses = findCol(['ថ្នាក់បង្រៀន', 'teachingclasses']);
  const colTeachingHours = findCol(['ម៉ោងបង្រៀន', 'ចំនួនម៉ោង', 'teachinghours']);
  const colTechGroup = findCol(['ក្រុមបច្ចេកទេស', 'techgroup']);
  const colSalaryGrade = findCol(['កាំប្រាក់', 'កម្រិតកាំប្រាក់', 'ឋានន្តរស័ក្ដិ', 'salarygrade'], ['ថ្ងៃ', 'កាលបរិច្ឆេទ', 'ឆ្នាំឡើង']);
  const colSalaryDate = findCol(['ថ្ងៃខែឆ្នាំទទួលបានកាំប្រាក់', 'ឆ្នាំឡើងកាំ', 'ថ្ងៃឡើងកាំ']);
  const colNationalId = findCol(['លេខអត្តសញ្ញាណប័ណ្ណ', 'អត្តសញ្ញាណប័ណ្ណ', 'nationalid']);
  const colBankAcc = findCol(['លេខគណនីធនាគារ', 'គណនីប្រាក់បៀវត្ស', 'គណនីធនាគារ', 'bankaccount']);
  const colBankName = findCol(['ឈ្មោះធនាគារ', 'ធនាគារ', 'bankname'], ['លេខ']);
  const colNssf = findCol(['លេខប័ណ្ណបសស', 'ប័ណ្ណបសស', 'ប.ស.ស', 'បសស', 'nssf']);
  const colCsNssf = findCol(['លេខប័ណ្ណសបសខ', 'ប័ណ្ណសបសខ', 'ស.ប.ស.ខ', 'សបសខ', 'csnssf']);
  const colPrakasNo = findCol(['លេខប្រកាស', 'ប្រកាស', 'prakas'], ['ថ្ងៃ', 'កាលបរិច្ឆេទ']);
  const colPrakasDate = findCol(['ថ្ងៃខែឆ្នាំប្រកាស', 'ថ្ងៃប្រកាស', 'កាលបរិច្ឆេទប្រកាស', 'prakasdate']);
  const colFamilyStatus = findCol(['ស្ថានភាពគ្រួសារ', 'familystatus']);
  const colSpouseName = findCol(['ឈ្មោះប្ដី', 'ឈ្មោះប្រពន្ធ', 'ឈ្មោះសហព័ន្ធ', 'spousename'], ['មុខរបរ']);
  const colSpouseJob = findCol(['មុខរបរប្ដី', 'មុខរបរប្រពន្ធ', 'មុខរបរសហព័ន្ធ', 'spousejob']);
  const colChildrenCount = findCol(['ចំនួនកូន', 'children']);
  const colForeignLang = findCol(['ភាសាបរទេស', 'language']);
  const colTraining = findCol(['វគ្គបណ្ដុះបណ្ដាល', 'វគ្គបណ្តុះបណ្តាល', 'training']);
  const colHonors = findCol(['ប័ណ្ណសរសើរ', 'មេដាយ', 'លើកសរសើរ', 'award']);
  const colWorkStatus = findCol(['ស្ថានភាពការងារ', 'ស្ថានភាព', 'workstatus', 'status'], ['គ្រួសារ']);
  const colNote = findCol(['កំណត់សម្គាល់', 'ផ្សេងៗ', 'note', 'remark']);
  const colPhoto = findCol(['រូបភាព', 'រូបថត', 'photo', 'avatar', 'image'], ['ហត្ថលេខា', 'signature']);
  const colSignature = findCol(['ហត្ថលេខា', 'រូបហត្ថលេខា', 'តំណហត្ថលេខា', 'signature', 'sig']);

  const columnLabels: string[] = [];
  for (let c = 0; c < maxWidth; c++) {
    const ch = sanitizeCell(rawHeaderRow[c]);
    const gh = sanitizeCell(forwardRawGroup[c]);
    if (ch && gh && gh !== ch && !ch.includes(gh) && !gh.includes(ch)) {
      columnLabels.push(`${gh} — ${ch}`);
    } else {
      columnLabels.push(ch || gh || `ជួរឈរ ${c + 1}`);
    }
  }

  const results: ParsedInforStaffRow[] = [];
  let seq = 0;

  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const cols = matrix[r];
    const surname = colSurname >= 0 ? sanitizeCell(cols[colSurname]) : '';
    const given =
      colGiven >= 0 && colGiven !== colSurname && colGiven !== colFullName
        ? sanitizeCell(cols[colGiven])
        : '';
    const fullRaw = colFullName >= 0 ? sanitizeCell(cols[colFullName]) : '';
    const nameKh = (surname && given ? `${surname} ${given}` : fullRaw || `${surname} ${given}`)
      .replace(/\s+/g, ' ')
      .trim();
    if (!nameKh || /^សរុប|total/i.test(nameKh)) continue;

    seq++;
    const rawPrimaryId = colId >= 0 ? sanitizeCell(cols[colId]) : '';
    const civilServiceId = colCivilId >= 0 ? sanitizeOptional(cols[colCivilId]) : '';
    const geipId = colGeipId >= 0 ? sanitizeOptional(cols[colGeipId]) : '';
    const id = rawPrimaryId || civilServiceId || geipId || `EMP-${String(seq).padStart(3, '0')}`;
    const nameLatin = colNameLatin >= 0 ? sanitizeOptional(cols[colNameLatin]) : '';
    const honorific = colHonorific >= 0 ? sanitizeOptional(cols[colHonorific]) : '';
    const genderRaw = colGender >= 0 ? sanitizeCell(cols[colGender]) : '';
    const gender = normalizeGenderValue(genderRaw || honorific);
    const dob = colDob >= 0 ? sanitizeOptional(cols[colDob]) : '';
    const nationality = colNationality >= 0 ? sanitizeOptional(cols[colNationality]) : '';
    const ethnicity = colEthnicity >= 0 ? sanitizeOptional(cols[colEthnicity]) : '';

    const rawLevel = colLevel >= 0 ? sanitizeOptional(cols[colLevel]) : '';
    const rawFramework = colFramework >= 0 ? sanitizeOptional(cols[colFramework]) : '';
    const rawTier = colTier >= 0 ? sanitizeOptional(cols[colTier]) : '';
    const parsedLv = parseStaffTeacherLevel(rawLevel || `${rawFramework} ${rawTier}`.trim());
    const framework = rawFramework || parsedLv.framework;
    const tier = rawTier || parsedLv.tier;
    const levelFormatted = rawLevel || formatStaffTeacherLevel(framework, tier);

    const subj1 = colSubject1 >= 0 ? sanitizeOptional(cols[colSubject1]) : '';
    const subj2 = colSubject2 >= 0 ? sanitizeOptional(cols[colSubject2]) : '';
    const subjectMain =
      (colSubject >= 0 ? sanitizeOptional(cols[colSubject]) : '') ||
      [subj1, subj2].filter(Boolean).join('-');

    const rawDuty = (colDuty >= 0 ? sanitizeOptional(cols[colDuty]) : '').replace(/^\.+/, '').trim();
    const duty = rawDuty || 'គ្រូបង្រៀន';
    const addRolesRaw = colAdditionalRoles >= 0 ? sanitizeOptional(cols[colAdditionalRoles]) : '';
    const additionalRoles = addRolesRaw
      ? addRolesRaw.split(/[,;/|]+/).map((s) => s.trim()).filter(Boolean)
      : undefined;

    const startDate = colStartDate >= 0 ? sanitizeOptional(cols[colStartDate]) : '';
    const currentSchoolStartDate = colCurSchoolStart >= 0 ? sanitizeOptional(cols[colCurSchoolStart]) : '';
    const degreeLevelRaw = colDegreeLevel >= 0 ? sanitizeOptional(cols[colDegreeLevel]) : '';
    const degreeMajorRaw = colDegreeMajor >= 0 ? sanitizeOptional(cols[colDegreeMajor]) : '';
    const degreeDateRaw = colDegreeDate >= 0 ? sanitizeOptional(cols[colDegreeDate]) : '';
    const eduParsed = parseStaffEduParts(degreeLevelRaw, [degreeMajorRaw, degreeDateRaw].filter(Boolean).join(' • '));
    const graduatedSchool = colGradSchool >= 0 ? sanitizeOptional(cols[colGradSchool]) : '';
    const pedagogyLevel = colPedagogyLevel >= 0 ? sanitizeOptional(cols[colPedagogyLevel]) : '';
    const pedagogySchool = colPedagogySchool >= 0 ? sanitizeOptional(cols[colPedagogySchool]) : '';

    const bpSplit: StructuredAddress = {
      village: colBpVillage >= 0 ? sanitizeOptional(cols[colBpVillage]) : '',
      commune: colBpCommune >= 0 ? sanitizeOptional(cols[colBpCommune]) : '',
      district: colBpDistrict >= 0 ? sanitizeOptional(cols[colBpDistrict]) : '',
      province: colBpProvince >= 0 ? sanitizeOptional(cols[colBpProvince]) : '',
    };
    const bpRaw = colBirthPlace >= 0 ? sanitizeOptional(cols[colBirthPlace]) : '';
    const birthPlace = hasAnyAddressPart(bpSplit) ? bpSplit : parseCambodiaAddress(bpRaw);

    const adSplit: StructuredAddress = {
      village: colAdVillage >= 0 ? sanitizeOptional(cols[colAdVillage]) : '',
      commune: colAdCommune >= 0 ? sanitizeOptional(cols[colAdCommune]) : '',
      district: colAdDistrict >= 0 ? sanitizeOptional(cols[colAdDistrict]) : '',
      province: colAdProvince >= 0 ? sanitizeOptional(cols[colAdProvince]) : '',
    };
    const adRaw = colCurrAddr >= 0 ? sanitizeOptional(cols[colCurrAddr]) : '';
    const currentAddress = hasAnyAddressPart(adSplit) ? adSplit : parseCambodiaAddress(adRaw);

    const formattedBp = formatCambodiaAddress(birthPlace) || bpRaw;
    const formattedAd = formatCambodiaAddress(currentAddress) || adRaw;

    const phone = colPhone >= 0 ? sanitizeOptional(cols[colPhone]) : '';
    const telegramPhone = colTelegramPhone >= 0 ? sanitizeOptional(cols[colTelegramPhone]) : '';
    const email = colEmail >= 0 ? sanitizeOptional(cols[colEmail]).replace(/\s+/g, '') : '';
    const homeroomClass = colHomeroom >= 0 ? sanitizeOptional(cols[colHomeroom]) : '';
    const hrParts = parseStaffHomeroomParts(homeroomClass);
    const teachingClasses = colTeachingClasses >= 0 ? sanitizeOptional(cols[colTeachingClasses]) : '';
    const teachingHoursPerWeek = colTeachingHours >= 0 ? sanitizeOptional(cols[colTeachingHours]) : '';
    const techGroup =
      (colTechGroup >= 0 ? sanitizeOptional(cols[colTechGroup]) : '') ||
      (/នាយក|លេខា|ហេរញ្ញិក|ហិរញ្ញិក/.test(duty) && !subjectMain
        ? 'រដ្ឋបាល'
        : subjectMain
        ? `ក្រុម${subjectMain}`
        : 'រដ្ឋបាល');

    const salaryGrade = colSalaryGrade >= 0 ? sanitizeOptional(cols[colSalaryGrade]) : '';
    const salaryDate = colSalaryDate >= 0 ? sanitizeOptional(cols[colSalaryDate]) : '';
    const salParts = parseStaffSalaryParts(salaryGrade);
    const nationalId = colNationalId >= 0 ? sanitizeOptional(cols[colNationalId]) : '';
    const bankAcc = colBankAcc >= 0 ? sanitizeOptional(cols[colBankAcc]) : '';
    const bankName = (colBankName >= 0 ? sanitizeOptional(cols[colBankName]) : '') || (bankAcc ? 'ACLEDA' : '');
    const nssfCardNo = colNssf >= 0 ? sanitizeOptional(cols[colNssf]) : '';
    const csNssfCardNo = colCsNssf >= 0 ? sanitizeOptional(cols[colCsNssf]) : '';
    const prakasNo = colPrakasNo >= 0 ? sanitizeOptional(cols[colPrakasNo]) : '';
    const prakasDate = colPrakasDate >= 0 ? sanitizeOptional(cols[colPrakasDate]) : '';
    const familyStatus = colFamilyStatus >= 0 ? sanitizeOptional(cols[colFamilyStatus]) : '';
    const spouseName = colSpouseName >= 0 ? sanitizeOptional(cols[colSpouseName]) : '';
    const spouseJob = colSpouseJob >= 0 ? sanitizeOptional(cols[colSpouseJob]) : '';
    const childrenCount = colChildrenCount >= 0 ? sanitizeOptional(cols[colChildrenCount]) : '';
    const foreignLanguages = colForeignLang >= 0 ? sanitizeOptional(cols[colForeignLang]) : '';
    const trainingCourses = colTraining >= 0 ? sanitizeOptional(cols[colTraining]) : '';
    const honorsAwards = colHonors >= 0 ? sanitizeOptional(cols[colHonors]) : '';
    const workStatus = (colWorkStatus >= 0 ? sanitizeOptional(cols[colWorkStatus]) : '') || 'កំពុងបម្រើការងារ';
    const otherNote = colNote >= 0 ? sanitizeOptional(cols[colNote]) : '';
    const rawPhoto = colPhoto >= 0 ? sanitizeOptional(cols[colPhoto]) : '';
    const photoUrl = normalizeSignatureCellValue(rawPhoto);
    const rawSignature = colSignature >= 0 ? sanitizeOptional(cols[colSignature]) : '';
    const signatureUrl = normalizeSignatureCellValue(rawSignature);

    const linkFields: LinkFieldEntry[] = [];
    for (let c = 0; c < Math.max(columnLabels.length, cols.length); c++) {
      const val = sanitizeCell(cols[c]);
      if (!val) continue;
      const lbl = columnLabels[c] || `ជួរឈរ ${c + 1}`;
      if (lbl === 'ល.រ' || lbl === 'លេខរៀង' || lbl === '#' || /លេខសម្ងាត់|password/i.test(lbl)) continue;
      linkFields.push({ label: lbl, value: val });
    }

    const defaultPass = ['យឹម សាអួន', 'ណៃ ទៀន', 'សុខ បូរី'].includes(nameKh) ? '171406' : '1234';
    const notesParts = [
      nssfCardNo ? `ប.ស.ស/មន្ត្រី៖ ${nssfCardNo}` : '',
      csNssfCardNo ? `ស.ប.ស.ខ៖ ${csNssfCardNo}` : '',
      prakasNo ? `ប្រកាស៖ ${prakasNo}` : '',
      otherNote,
    ].filter(Boolean);

    const values = new Array(27).fill('');
    values[0] = id;
    values[1] = nameKh;
    values[2] = nameLatin;
    values[3] = gender;
    values[4] = dob;
    values[5] = levelFormatted;
    values[6] = subjectMain;
    values[7] = duty;
    values[8] = phone;
    values[9] = startDate;
    values[10] = nationalId;
    values[11] = familyStatus;
    values[12] = formattedAd;
    values[13] = defaultPass;
    values[14] = email;
    values[15] = homeroomClass;
    values[16] = techGroup;
    values[17] = salaryGrade;
    values[18] = degreeLevelRaw || eduParsed.eduLevel;
    values[19] = salaryDate;
    values[20] = bankAcc;
    values[21] = bankName;
    values[22] = [degreeMajorRaw, degreeDateRaw].filter(Boolean).join(' • ');
    values[23] = formattedBp ? `កំណើត៖ ${formattedBp}` : '';
    values[24] = workStatus;
    values[25] = notesParts.join(' | ');
    values[26] = signatureUrl;

    const profile: StaffInforProfile = {
      ...(hasAnyAddressPart(birthPlace) ? { birthPlace } : {}),
      ...(hasAnyAddressPart(currentAddress) ? { currentAddress } : {}),
      teacherFramework: framework,
      teacherTier: tier,
      eduLevel: eduParsed.eduLevel,
      ...(eduParsed.eduOther ? { eduOther: eduParsed.eduOther } : {}),
      ...(eduParsed.eduExamDate ? { eduExamDate: eduParsed.eduExamDate } : {}),
      ...(eduParsed.eduGradDate ? { eduGradDate: eduParsed.eduGradDate } : {}),
      salaryGroup: salParts.group,
      salarySubTier: salParts.subTier,
      salaryStep: salParts.step,
      ...(salaryDate ? { salaryGradeDate: salaryDate } : {}),
      ...(additionalRoles ? { additionalRoles } : {}),
      homeroomGrade: hrParts.grade,
      homeroomSection: hrParts.section,
      ...(nssfCardNo ? { nssfCardNo } : {}),
      ...(csNssfCardNo ? { csNssfCardNo } : {}),
      workStatus,
      ...(otherNote ? { otherNote } : {}),
      ...(honorific ? { honorific } : {}),
      ...(geipId ? { geipId } : {}),
      ...(civilServiceId ? { civilServiceId } : {}),
      ...(nationality ? { nationality } : {}),
      ...(ethnicity ? { ethnicity } : {}),
      ...(prakasNo ? { prakasNo } : {}),
      ...(prakasDate ? { prakasDate } : {}),
      ...(currentSchoolStartDate ? { currentSchoolStartDate } : {}),
      ...(subj1 ? { teachingSubject1: subj1 } : {}),
      ...(subj2 ? { teachingSubject2: subj2 } : {}),
      ...(teachingClasses ? { teachingClasses } : {}),
      ...(teachingHoursPerWeek ? { teachingHoursPerWeek } : {}),
      ...(pedagogyLevel ? { pedagogyLevel } : {}),
      ...(pedagogySchool ? { pedagogySchool } : {}),
      ...(graduatedSchool ? { graduatedSchool } : {}),
      ...(familyStatus ? { familyStatus } : {}),
      ...(spouseName ? { spouseName } : {}),
      ...(spouseJob ? { spouseJob } : {}),
      ...(childrenCount ? { childrenCount } : {}),
      ...(foreignLanguages ? { foreignLanguages } : {}),
      ...(trainingCourses ? { trainingCourses } : {}),
      ...(honorsAwards ? { honorsAwards } : {}),
      ...(telegramPhone ? { telegramPhone } : {}),
      ...(linkFields.length > 0 ? { linkFields } : {}),
    };

    results.push({
      id,
      nameKh,
      values,
      ...(photoUrl ? { photoUrl } : {}),
      ...(signatureUrl ? { signatureUrl } : {}),
      profile,
    });
  }

  return results;
}

export function importInforSheetRows(
  db: DatabaseSchema,
  parsedRows: string[][] | ParsedInforStaffRow[],
  options: { replaceSeedPlaceholders?: boolean; mode?: 'merge' | 'replace' } = {}
): { importedCount: number; createdCount: number; updatedCount: number } {
  const { replaceSeedPlaceholders = false, mode = 'replace' } = options;

  if (replaceSeedPlaceholders) {
    db.employees = db.employees.filter((e) => !SEED_PLACEHOLDER_NAMES.has(normalizeName(e.nameKh)));
    db.inforRecords = db.inforRecords.filter(
      (r) => !SEED_PLACEHOLDER_NAMES.has(normalizeName(r.nameKh))
    );
  }

  const prevEmpByKey = new Map<string, Employee>();
  const prevInforByKey = new Map<string, InforRecord>();
  if (mode === 'replace') {
    for (const e of db.employees) {
      prevEmpByKey.set(normalizeName(e.nameKh), e);
      if (e.id) prevEmpByKey.set(`id:${e.id}`, e);
    }
    for (const r of db.inforRecords) {
      prevInforByKey.set(normalizeName(r.nameKh), r);
      if (r.id) prevInforByKey.set(`id:${r.id}`, r);
    }
    db.inforRecords = [];
    db.employees = [];
  }

  let createdCount = 0;
  let updatedCount = 0;

  for (const rawItem of parsedRows) {
    const isRich = !Array.isArray(rawItem);
    const id = isRich ? sanitizeCell(rawItem.id) : sanitizeCell(rawItem[0]);
    const nameKh = isRich ? sanitizeCell(rawItem.nameKh) : sanitizeCell(rawItem[1]);
    if (!nameKh) continue;

    // Match by nameKh first so CSV-created temp IDs upgrade cleanly
    const existingEmpIdx = db.employees.findIndex(
      (e) =>
        normalizeName(e.nameKh) === normalizeName(nameKh) ||
        (id && e.id === id && normalizeName(e.nameKh) === normalizeName(nameKh))
    );
    const existingEmp =
      existingEmpIdx !== -1
        ? db.employees[existingEmpIdx]
        : prevEmpByKey.get(normalizeName(nameKh)) || (id ? prevEmpByKey.get(`id:${id}`) : undefined);

    const existingInforIdx = db.inforRecords.findIndex(
      (r) =>
        normalizeName(r.nameKh) === normalizeName(nameKh) ||
        (id && r.id === id && normalizeName(r.nameKh) === normalizeName(nameKh))
    );
    const existingInfor =
      existingInforIdx !== -1
        ? db.inforRecords[existingInforIdx]
        : prevInforByKey.get(normalizeName(nameKh)) || (id ? prevInforByKey.get(`id:${id}`) : undefined);

    let values: string[];
    let incomingProfile: StaffInforProfile;
    let incomingPhotoUrl = '';

    if (isRich) {
      values = [...rawItem.values];
      while (values.length < 27) values.push('');
      if (existingInfor?.values?.[13] || existingEmp?.password) {
        values[13] = existingInfor?.values?.[13] || existingEmp?.password || values[13];
      }
      const incomingSig = (rawItem.signatureUrl || values[26] || '').trim();
      const existingDataSig =
        existingInfor?.values?.[26]?.startsWith('data:image')
          ? existingInfor.values[26]
          : existingEmp?.signatureUrl?.startsWith('data:image')
          ? existingEmp.signatureUrl
          : '';
      const existingAnySig = existingInfor?.values?.[26] || existingEmp?.signatureUrl || '';
      if (incomingSig) {
        // Keep previously fetched base64 data URI if the sheet link URL hasn't changed, or update if new link
        values[26] = incomingSig.startsWith('data:image')
          ? incomingSig
          : existingDataSig || incomingSig;
      } else {
        values[26] = existingAnySig;
      }
      incomingProfile = rawItem.profile || {};
      incomingPhotoUrl = rawItem.photoUrl || existingInfor?.photoUrl || existingEmp?.photoUrl || '';
    } else {
      values = buildInforValuesFromSheetCols(rawItem, existingInfor?.values, existingEmp);
      incomingProfile = buildProfileFromLegacyCols(rawItem, values);
      incomingPhotoUrl = existingInfor?.photoUrl || existingEmp?.photoUrl || '';
    }

    const finalId = values[0] || existingEmp?.id || `EMP-${String(db.employees.length + 1).padStart(3, '0')}`;
    values[0] = finalId;
    values[3] = normalizeGenderValue(values[3] || existingEmp?.gender || 'ប្រុស');

    const prevProf = existingInfor?.profile || {};
    const mergedProfile: StaffInforProfile = {
      ...prevProf,
      ...incomingProfile,
      additionalRoles:
        incomingProfile.additionalRoles && incomingProfile.additionalRoles.length > 0
          ? incomingProfile.additionalRoles
          : prevProf.additionalRoles,
      additionalRoleOther: prevProf.additionalRoleOther || incomingProfile.additionalRoleOther,
      birthPlace: incomingProfile.birthPlace || prevProf.birthPlace,
      currentAddress: incomingProfile.currentAddress || prevProf.currentAddress,
      linkFields: incomingProfile.linkFields ?? prevProf.linkFields,
    };

    if (existingInforIdx !== -1 && existingInfor) {
      db.inforRecords[existingInforIdx] = {
        ...existingInfor,
        id: finalId,
        nameKh,
        values,
        ...(incomingPhotoUrl ? { photoUrl: incomingPhotoUrl } : {}),
        profile: mergedProfile,
      };
      updatedCount++;
    } else {
      const maxRow = db.inforRecords.reduce((m, r) => Math.max(m, r.rowNum || 6), 6);
      const rec: InforRecord = {
        rowNum: maxRow + 1,
        id: finalId,
        nameKh,
        values,
        ...(incomingPhotoUrl ? { photoUrl: incomingPhotoUrl } : {}),
        profile: mergedProfile,
      };
      db.inforRecords.push(rec);
      createdCount++;
    }

    if (existingEmpIdx !== -1 && existingEmp) {
      db.employees[existingEmpIdx] = {
        ...existingEmp,
        id: finalId,
        nameKh,
        nameLatin: values[2] || existingEmp.nameLatin,
        gender: values[3] || existingEmp.gender,
        dob: values[4] || existingEmp.dob,
        level: values[5] || existingEmp.level,
        subject: values[6] || existingEmp.subject,
        duty: values[7] || existingEmp.duty,
        phone: values[8] || existingEmp.phone,
        password: values[13] || existingEmp.password || '1234',
        homeroomClass: values[15] ?? existingEmp.homeroomClass,
        signatureUrl: values[26] || existingEmp.signatureUrl || '',
        ...(incomingPhotoUrl ? { photoUrl: incomingPhotoUrl } : {}),
      };
    } else {
      db.employees.push({
        id: finalId,
        nameKh,
        nameLatin: values[2],
        gender: values[3] || 'ប្រុស',
        dob: values[4],
        level: values[5],
        subject: values[6],
        duty: values[7] || 'គ្រូបង្រៀន',
        phone: values[8],
        password: values[13] || existingEmp?.password || '1234',
        homeroomClass: values[15],
        signatureUrl: values[26] || existingEmp?.signatureUrl || '',
        ...(incomingPhotoUrl ? { photoUrl: incomingPhotoUrl } : {}),
        morningIn: existingEmp?.morningIn || '07:00',
        morningOut: existingEmp?.morningOut || '11:30',
        afternoonIn: existingEmp?.afternoonIn || '13:30',
        afternoonOut: existingEmp?.afternoonOut || '17:00',
      });
    }
  }

  // Sort employees and inforRecords canonically by EMP-xxx ID and assign sequential rowNum 7..N
  db.employees.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  db.inforRecords.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  db.inforRecords.forEach((rec, i) => {
    rec.rowNum = i + 7;
  });

  return {
    importedCount: parsedRows.length,
    createdCount,
    updatedCount,
  };
}

export function importInitial42InforStaff(db: DatabaseSchema): {
  importedCount: number;
  createdCount: number;
  updatedCount: number;
} {
  const rows = parseInforTsvText(RAW_INFOR_42_TSV);
  return importInforSheetRows(db, rows, {
    replaceSeedPlaceholders: true,
    mode: 'merge',
  });
}
