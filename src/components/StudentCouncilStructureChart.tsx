import React from 'react';
import type { OrgInfo } from '../types';
import { toKhmerNum } from '../utils/khmer';

export interface CouncilStructureBranch {
  branchNum: number;
  leader: string;
  deputy: string;
  members: string[];
}

export interface CouncilStructureClassData {
  id: string;
  grade: number;
  name: string;
  teacherName: string;
  president: string;
  vp1: string;
  vp2: string;
  branches: CouncilStructureBranch[];
}

export interface CouncilStructureSettings {
  department: string;
  schoolName: string;
  academicYear: string;
  cluster?: string;
  location?: string;
}

interface StudentCouncilStructureChartProps {
  classData: CouncilStructureClassData;
  settings: CouncilStructureSettings;
  orgInfo: OrgInfo;
  chartRef?: React.RefObject<HTMLDivElement | null>;
  studentDatalistId?: string;
  onUpdateClassField?: (field: 'teacherName' | 'president' | 'vp1' | 'vp2', value: string) => void;
  onUpdateBranchSlot?: (
    branchIdx: number,
    slotType: 'leader' | 'deputy' | 'member',
    memberIdx: number,
    value: string
  ) => void;
}

function escapeHtml(str: string): string {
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

function resolveOfficeLine(settings: CouncilStructureSettings, orgInfo: OrgInfo): string {
  const dept = (settings.department || '').trim();
  const parent = (orgInfo.parentOrg || '').trim();
  const district = (orgInfo.district || '').trim();
  if (parent && district) {
    return parent.includes(district) ? parent : `${parent} ${district}`;
  }
  if (dept) return dept;
  if (district) return `ការិយាល័យអប់រំ យុវជន និងកីឡា ${district}`;
  return 'ការិយាល័យអប់រំ យុវជន និងកីឡា';
}

function getCouncilCategoryLabel(grade: number): string {
  return grade >= 10
    ? 'ក្រុមប្រឹក្សាយុវជនកម្ពុជា (ថ្នាក់ទី ១០-១២)'
    : 'ក្រុមប្រឹក្សាកុមារកម្ពុជា (ថ្នាក់ទី ៧-៩)';
}

export const StudentCouncilStructureChart: React.FC<StudentCouncilStructureChartProps> = ({
  classData,
  settings,
  orgInfo,
  chartRef,
  studentDatalistId = 'council-class-students-list',
  onUpdateClassField,
  onUpdateBranchSlot,
}) => {
  const officeLine = resolveOfficeLine(settings, orgInfo);
  const schoolLine = (settings.schoolName || orgInfo.orgName || '').trim();
  const clusterLine = (settings.cluster || '').trim();
  const editable = Boolean(onUpdateClassField && onUpdateBranchSlot);

  const branches = Array.from({ length: 6 }, (_, idx) => {
    const existing = classData.branches[idx];
    const members = Array.from({ length: 6 }, (__, mIdx) => existing?.members?.[mIdx] || '');
    return {
      branchNum: existing?.branchNum || idx + 1,
      leader: existing?.leader || '',
      deputy: existing?.deputy || '',
      members,
    };
  });

  const renderSingleSlotInput = (
    value: string,
    placeholder: string,
    title: string,
    onChange?: (val: string) => void,
    useStudentDatalist = true,
    centered = true
  ) => (
    <div className="border-b-[1.5px] border-dotted border-[#334155] pb-0.5 min-h-[24px] flex items-end">
      {editable && onChange ? (
        <input
          type="text"
          list={useStudentDatalist ? studentDatalistId : undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          title={title}
          className={`w-full bg-transparent text-[11.5px] font-bold text-[#0f172a] placeholder:text-[#94a3b8] placeholder:font-normal focus:outline-none focus:bg-[#eff6ff] rounded px-1 py-0.5 leading-snug ${
            centered ? 'text-center' : 'text-left'
          }`}
        />
      ) : (
        <div
          className={`w-full text-[11.5px] font-bold text-[#0f172a] px-1 py-0.5 truncate ${
            centered ? 'text-center' : 'text-left'
          }`}
        >
          {value || ''}
        </div>
      )}
    </div>
  );

  return (
    <div className="overflow-x-auto pb-2">
      <div
        ref={chartRef}
        className="min-w-[940px] bg-[#ffffff] text-[#0f172a] p-6 sm:p-8 rounded-lg border border-slate-300 shadow-xs"
      >
        {/* Top 3-Column Official Cambodian MoEYS Header */}
        <div className="flex items-start justify-between gap-4 mb-2">
          {/* Left Institutional Block */}
          <div className="w-[28%] text-left text-[11px] leading-snug text-[#0f172a] pt-1">
            <div className="font-bold">{officeLine}</div>
            {clusterLine && <div className="font-bold">{clusterLine}</div>}
            <div className="font-bold">{schoolLine}</div>
          </div>

          {/* Center National Motto + Official Class Branch Title */}
          <div className="w-[44%] text-center pt-0.5 text-[#0f172a]">
            <div className="font-muol text-[13.5px] leading-relaxed">ព្រះរាជាណាចក្រកម្ពុជា</div>
            <div className="font-muol text-[12px] leading-relaxed mt-0.5">
              ជាតិ សាសនា ព្រះមហាក្សត្រ
            </div>
            <div className="text-[10px] tracking-[2px] my-1 text-[#334155]">──────❖──────</div>
            <div className="font-muol text-[12.5px] leading-relaxed text-[#0f172a]">
              រចនាសម្ព័ន្ធគណៈកម្មាធិការសាខាថ្នាក់ទី {classData.name}
            </div>
            <div className="text-[11px] font-semibold text-[#334155] mt-0.5">
              {getCouncilCategoryLabel(classData.grade)} · ឆ្នាំសិក្សា {settings.academicYear}
            </div>
          </div>

          {/* Right Balancing Spacer */}
          <div className="w-[28%]" />
        </div>

        {/* Row 1: ទីប្រឹក្សា <===> ប្រធាន */}
        <div className="flex items-center justify-start mt-2">
          {/* ទីប្រឹក្សា Box (24%) */}
          <div className="w-[24%] border-2 border-[#0f172a] bg-[#ffffff] px-3 pt-2.5 pb-3.5 min-h-[86px] flex flex-col justify-between">
            <div className="font-muol text-[12px] text-center text-[#0f172a]">ទីប្រឹក្សា</div>
            {renderSingleSlotInput(
              classData.teacherName,
              '.............................',
              'ឈ្មោះគ្រូទីប្រឹក្សា / គ្រូបន្ទុកថ្នាក់',
              onUpdateClassField ? (val) => onUpdateClassField('teacherName', val) : undefined,
              false,
              true
            )}
          </div>

          {/* Double Bidirectional Arrows (14%) */}
          <div className="w-[14%] px-1.5 flex flex-col justify-center gap-3">
            <div className="flex items-center">
              <div className="flex-1 h-[2.5px] bg-[#0f172a]" />
              <div className="w-0 h-0 border-y-[5px] border-y-transparent border-l-[8px] border-l-[#0f172a]" />
            </div>
            <div className="flex items-center">
              <div className="w-0 h-0 border-y-[5px] border-y-transparent border-r-[8px] border-r-[#0f172a]" />
              <div className="flex-1 h-[2.5px] bg-[#0f172a]" />
            </div>
          </div>

          {/* ប្រធាន Box (24%, centered at exact 50% width: 24 + 14 + 12 = 50%) */}
          <div className="w-[24%] border-2 border-[#0f172a] bg-[#ffffff] px-3 pt-2.5 pb-3.5 min-h-[86px] flex flex-col justify-between">
            <div className="font-muol text-[12px] text-center text-[#0f172a]">ប្រធាន</div>
            {renderSingleSlotInput(
              classData.president,
              '.............................',
              'ឈ្មោះប្រធានក្រុមប្រឹក្សាថ្នាក់',
              onUpdateClassField ? (val) => onUpdateClassField('president', val) : undefined,
              true,
              true
            )}
          </div>
        </div>

        {/* Orthogonal Connector 1: ប្រធាន (50%) -> អនុប្រធានទី១ (25%) & អនុប្រធានទី២ (75%) */}
        <div className="relative h-7">
          <div className="absolute left-1/2 top-0 w-[2.5px] h-3.5 bg-[#0f172a] -translate-x-1/2" />
          <div className="absolute left-[25%] right-[25%] top-3.5 h-[2.5px] bg-[#0f172a]" />
          <div className="absolute left-[25%] top-3.5 w-[2.5px] h-3.5 bg-[#0f172a] -translate-x-1/2" />
          <div className="absolute left-[75%] top-3.5 w-[2.5px] h-3.5 bg-[#0f172a] -translate-x-1/2" />
        </div>

        {/* Row 2: អនុប្រធានទី១ & អនុប្រធានទី២ */}
        <div className="grid grid-cols-2">
          <div className="flex justify-center">
            <div className="w-[56%] border-2 border-[#0f172a] bg-[#ffffff] px-3 pt-2 pb-3 min-h-[78px] flex flex-col justify-between">
              <div className="font-muol text-[11.5px] text-center text-[#0f172a]">អនុប្រធានទី១</div>
              {renderSingleSlotInput(
                classData.vp1,
                '.............................',
                'ឈ្មោះអនុប្រធានទី១',
                onUpdateClassField ? (val) => onUpdateClassField('vp1', val) : undefined,
                true,
                true
              )}
            </div>
          </div>

          <div className="flex justify-center">
            <div className="w-[56%] border-2 border-[#0f172a] bg-[#ffffff] px-3 pt-2 pb-3 min-h-[78px] flex flex-col justify-between">
              <div className="font-muol text-[11.5px] text-center text-[#0f172a]">អនុប្រធានទី២</div>
              {renderSingleSlotInput(
                classData.vp2,
                '.............................',
                'ឈ្មោះអនុប្រធានទី២',
                onUpdateClassField ? (val) => onUpdateClassField('vp2', val) : undefined,
                true,
                true
              )}
            </div>
          </div>
        </div>

        {/* Orthogonal Connector 2: VPs (25% & 75%) -> Horizontal Bus Bar across 6 Subbranches */}
        <div className="relative h-6">
          <div className="absolute left-[25%] top-0 w-[2.5px] h-6 bg-[#0f172a] -translate-x-1/2" />
          <div className="absolute left-[75%] top-0 w-[2.5px] h-6 bg-[#0f172a] -translate-x-1/2" />
          <div className="absolute left-[calc((100%-50px)/12)] right-[calc((100%-50px)/12)] bottom-0 h-[2.5px] bg-[#0f172a]" />
        </div>

        {/* Row 3: 6 Official Vertical Subbranch Columns (អនុសាខាទី១ – អនុសាខាទី៦, 8 slots each) */}
        <div className="grid grid-cols-6 gap-2.5 items-stretch">
          {branches.map((br, bIdx) => {
            const slots: Array<{
              key: string;
              value: string;
              placeholder: string;
              title: string;
              slotType: 'leader' | 'deputy' | 'member';
              memberIdx: number;
              isLead?: boolean;
            }> = [
              {
                key: 'leader',
                value: br.leader,
                placeholder: '១. ប្រធាន................',
                title: `ប្រធានអនុសាខាទី${toKhmerNum(br.branchNum)}`,
                slotType: 'leader',
                memberIdx: -1,
                isLead: true,
              },
              {
                key: 'deputy',
                value: br.deputy,
                placeholder: '២. អនុប្រធាន............',
                title: `អនុប្រធានអនុសាខាទី${toKhmerNum(br.branchNum)}`,
                slotType: 'deputy',
                memberIdx: -1,
              },
              ...br.members.map((mem, mIdx) => ({
                key: `m-${mIdx}`,
                value: mem,
                placeholder: `${toKhmerNum(mIdx + 3)}. ....................`,
                title: `សមាជិកទី ${toKhmerNum(mIdx + 1)} (អនុសាខាទី${toKhmerNum(br.branchNum)})`,
                slotType: 'member' as const,
                memberIdx: mIdx,
              })),
            ];

            return (
              <div key={br.branchNum} className="flex flex-col min-w-0">
                <div className="w-[2.5px] h-4 bg-[#0f172a] mx-auto" />
                <div className="border-2 border-[#0f172a] bg-[#ffffff] px-2 pt-2.5 pb-3 flex-1 flex flex-col">
                  <div className="font-muol text-[11.5px] text-center text-[#0f172a] pb-2">
                    អនុសាខាទី{toKhmerNum(br.branchNum)}
                  </div>
                  <div className="space-y-1.5 flex-1">
                    {slots.map((sl) => (
                      <div
                        key={sl.key}
                        className="border-b-[1.5px] border-dotted border-[#334155] min-h-[24px] flex items-end"
                      >
                        {editable && onUpdateBranchSlot ? (
                          <input
                            type="text"
                            list={studentDatalistId}
                            value={sl.value}
                            onChange={(e) =>
                              onUpdateBranchSlot(bIdx, sl.slotType, sl.memberIdx, e.target.value)
                            }
                            placeholder={sl.placeholder}
                            title={sl.title}
                            className={`w-full bg-transparent text-[11px] ${
                              sl.isLead ? 'font-bold text-[#0f172a]' : 'font-semibold text-[#1e293b]'
                            } placeholder:text-[#94a3b8] placeholder:font-normal focus:outline-none focus:bg-[#eff6ff] rounded px-1 py-0.5 leading-snug`}
                          />
                        ) : (
                          <div
                            className={`w-full text-[11px] px-1 py-0.5 truncate ${
                              sl.isLead ? 'font-bold text-[#0f172a]' : 'font-semibold text-[#1e293b]'
                            }`}
                          >
                            {sl.value || ''}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export function printCouncilBranchStructureA4(params: {
  classData: CouncilStructureClassData;
  settings: CouncilStructureSettings;
  orgInfo: OrgInfo;
}): void {
  const { classData, settings, orgInfo } = params;
  const officeLine = resolveOfficeLine(settings, orgInfo);
  const schoolLine = (settings.schoolName || orgInfo.orgName || '').trim();
  const clusterLine = (settings.cluster || '').trim();

  const branches = Array.from({ length: 6 }, (_, idx) => {
    const existing = classData.branches[idx];
    const members = Array.from({ length: 6 }, (__, mIdx) => existing?.members?.[mIdx] || '');
    return {
      branchNum: existing?.branchNum || idx + 1,
      leader: existing?.leader || '',
      deputy: existing?.deputy || '',
      members,
    };
  });

  const renderSlotPrintRow = (value: string, indexLabel: string | null, bold = false) => {
    if (!value.trim()) {
      return `<div style="height:24px;border-bottom:1.5px dotted #334155;"></div>`;
    }
    const prefix = indexLabel ? `${indexLabel} ` : '';
    return `<div style="height:24px;line-height:24px;font-size:10.5px;border-bottom:1.5px dotted #334155;font-weight:${
      bold ? '700' : '600'
    };color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 2px;">${escapeHtml(
      prefix + value.trim()
    )}</div>`;
  };

  const renderCenteredBoxSlot = (value: string) => {
    if (!value.trim()) {
      return `<div style="height:24px;border-bottom:1.5px dotted #334155;margin-top:8px;"></div>`;
    }
    return `<div style="height:24px;line-height:24px;font-size:11px;font-weight:700;color:#0f172a;text-align:center;border-bottom:1.5px dotted #334155;margin-top:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(
      value.trim()
    )}</div>`;
  };

  const columnsHtml = branches
    .map((br) => {
      const slotRowsHtml = [
        renderSlotPrintRow(br.leader, '១.', true),
        renderSlotPrintRow(br.deputy, '២.', false),
        ...br.members.map((m, mIdx) => renderSlotPrintRow(m, `${toKhmerNum(mIdx + 3)}.`, false)),
      ].join('');

      return `
        <div style="flex:1;min-width:0;display:flex;flex-direction:column;">
          <div style="width:2.5px;height:16px;background:#0f172a;margin:0 auto;"></div>
          <div style="border:2.5px solid #0f172a;background:#ffffff;padding:10px 7px 12px;flex:1;display:flex;flex-direction:column;">
            <div style="font-family:'Khmer OS Muol Light','Moul',serif;font-size:11px;text-align:center;color:#0f172a;margin-bottom:6px;">
              អនុសាខាទី${toKhmerNum(br.branchNum)}
            </div>
            <div style="flex:1;display:flex;flex-direction:column;gap:4px;">
              ${slotRowsHtml}
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  const html = `<!DOCTYPE html>
<html lang="km">
<head>
  <meta charset="UTF-8" />
  <title>រចនាសម្ព័ន្ធគណៈកម្មាធិការសាខាថ្នាក់ទី ${escapeHtml(classData.name)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap" rel="stylesheet" />
  <style>
    @page { size: A4 landscape; margin: 8mm 10mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'Khmer OS Siemreap', 'Siemreap', serif;
      color: #0f172a;
      margin: 0;
      padding: 0;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
  </style>
</head>
<body>
  <div style="width:100%;color:#0f172a;">
    <!-- Top 3-Column Header -->
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:8px;">
      <div style="width:28%;text-align:left;font-size:10.5px;line-height:1.45;padding-top:4px;">
        <div style="font-weight:700;">${escapeHtml(officeLine)}</div>
        ${clusterLine ? `<div style="font-weight:700;">${escapeHtml(clusterLine)}</div>` : ''}
        <div style="font-weight:700;">${escapeHtml(schoolLine)}</div>
      </div>

      <div style="width:44%;text-align:center;padding-top:2px;">
        <div style="font-family:'Khmer OS Muol Light','Moul',serif;font-size:13px;">ព្រះរាជាណាចក្រកម្ពុជា</div>
        <div style="font-family:'Khmer OS Muol Light','Moul',serif;font-size:11.5px;margin-top:2px;">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
        <div style="font-size:10px;letter-spacing:2px;margin:2px 0 4px;">──────❖──────</div>
        <div style="font-family:'Khmer OS Muol Light','Moul',serif;font-size:12px;line-height:1.55;">
          រចនាសម្ព័ន្ធគណៈកម្មាធិការសាខាថ្នាក់ទី ${escapeHtml(classData.name)}
        </div>
        <div style="font-size:10.5px;font-weight:700;color:#334155;margin-top:2px;">
          ${escapeHtml(getCouncilCategoryLabel(classData.grade))} · ឆ្នាំសិក្សា ${escapeHtml(settings.academicYear)}
        </div>
      </div>

      <div style="width:28%;"></div>
    </div>

    <!-- Row 1: ទីប្រឹក្សា <===> ប្រធាន -->
    <div style="display:flex;align-items:center;justify-content:flex-start;margin-top:6px;">
      <div style="width:24%;border:2.5px solid #0f172a;background:#fff;padding:8px 10px 10px;min-height:82px;">
        <div style="font-family:'Khmer OS Muol Light','Moul',serif;font-size:11.5px;text-align:center;">ទីប្រឹក្សា</div>
        ${renderCenteredBoxSlot(classData.teacherName)}
      </div>

      <div style="width:14%;padding:0 6px;display:flex;flex-direction:column;justify-content:center;gap:10px;">
        <div style="display:flex;align-items:center;">
          <div style="flex:1;height:2.5px;background:#0f172a;"></div>
          <div style="width:0;height:0;border-top:5px solid transparent;border-bottom:5px solid transparent;border-left:8px solid #0f172a;"></div>
        </div>
        <div style="display:flex;align-items:center;">
          <div style="width:0;height:0;border-top:5px solid transparent;border-bottom:5px solid transparent;border-right:8px solid #0f172a;"></div>
          <div style="flex:1;height:2.5px;background:#0f172a;"></div>
        </div>
      </div>

      <div style="width:24%;border:2.5px solid #0f172a;background:#fff;padding:8px 10px 10px;min-height:82px;">
        <div style="font-family:'Khmer OS Muol Light','Moul',serif;font-size:11.5px;text-align:center;">ប្រធាន</div>
        ${renderCenteredBoxSlot(classData.president)}
      </div>
    </div>

    <!-- Orthogonal Connector 1 -->
    <div style="position:relative;height:26px;">
      <div style="position:absolute;left:50%;top:0;width:2.5px;height:13px;background:#0f172a;transform:translateX(-50%);"></div>
      <div style="position:absolute;left:25%;right:25%;top:13px;height:2.5px;background:#0f172a;"></div>
      <div style="position:absolute;left:25%;top:13px;width:2.5px;height:13px;background:#0f172a;transform:translateX(-50%);"></div>
      <div style="position:absolute;left:75%;top:13px;width:2.5px;height:13px;background:#0f172a;transform:translateX(-50%);"></div>
    </div>

    <!-- Row 2: អនុប្រធានទី១ & អនុប្រធានទី២ -->
    <div style="display:flex;align-items:stretch;">
      <div style="width:50%;display:flex;justify-content:center;">
        <div style="width:56%;border:2.5px solid #0f172a;background:#fff;padding:8px 10px 10px;min-height:76px;">
          <div style="font-family:'Khmer OS Muol Light','Moul',serif;font-size:11px;text-align:center;">អនុប្រធានទី១</div>
          ${renderCenteredBoxSlot(classData.vp1)}
        </div>
      </div>
      <div style="width:50%;display:flex;justify-content:center;">
        <div style="width:56%;border:2.5px solid #0f172a;background:#fff;padding:8px 10px 10px;min-height:76px;">
          <div style="font-family:'Khmer OS Muol Light','Moul',serif;font-size:11px;text-align:center;">អនុប្រធានទី២</div>
          ${renderCenteredBoxSlot(classData.vp2)}
        </div>
      </div>
    </div>

    <!-- Orthogonal Connector 2: VPs -> 6-Column Bus Bar -->
    <div style="position:relative;height:22px;">
      <div style="position:absolute;left:25%;top:0;width:2.5px;height:22px;background:#0f172a;transform:translateX(-50%);"></div>
      <div style="position:absolute;left:75%;top:0;width:2.5px;height:22px;background:#0f172a;transform:translateX(-50%);"></div>
      <div style="position:absolute;left:calc((100% - 50px)/12);right:calc((100% - 50px)/12);bottom:0;height:2.5px;background:#0f172a;"></div>
    </div>

    <!-- Row 3: 6 Vertical Subbranches -->
    <div style="display:flex;gap:10px;align-items:stretch;">
      ${columnsHtml}
    </div>
  </div>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1500);
  }, 450);
}
