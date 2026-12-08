import React from 'react';
import type { Employee, InspectionEvaluation, OrgInfo } from '../types';
import {
  TI_89_NON_HOMEROOM_MAX_SCORE,
  TI_89_SECTIONS,
  getEvalMaxScore,
  getSectionCommentKey,
  getSectionsForTeacher,
} from '../utils/inspectionTool89';
import { toKhmerNum } from '../utils/khmer';
import { StaffSignatureBlock } from './StaffSignatureBlock';

interface InspectionTool89PrintSheetProps {
  record: InspectionEvaluation;
  orgInfo: OrgInfo;
  parentOrgLine: string;
  staffList?: Employee[];
}

function renderBoldParenLabel(label: string) {
  const m = label.match(/^(.*?)(\([^)]+\))(.*)$/);
  if (!m) return <span>{label}</span>;
  const shouldBold =
    label.includes('វេនសម្រាប់បឋមសិក្សា') ||
    label.includes('ឧត្ដមានុវត្តន៍') ||
    label.includes('សរសេរដៃ');
  if (!shouldBold) return <span>{label}</span>;
  return (
    <span>
      {m[1]}
      <strong>{m[2]}</strong>
      {m[3]}
    </span>
  );
}

function formatObserverDateLine(dateStr?: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return 'ថ្ងៃទី.............ខែ.............ឆ្នាំ ២០...';
  }
  const [y, m, d] = dateStr.split('-').map((x) => parseInt(x, 10));
  const khMonths = [
    'មករា',
    'កុម្ភៈ',
    'មីនា',
    'មេសា',
    'ឧសភា',
    'មិថុនា',
    'កក្កដា',
    'សីហា',
    'កញ្ញា',
    'តុលា',
    'វិច្ឆិកា',
    'ធ្នូ',
  ];
  return `ថ្ងៃទី${toKhmerNum(d)} ខែ${khMonths[(m || 1) - 1] || toKhmerNum(m)} ឆ្នាំ${toKhmerNum(y)}`;
}

export const InspectionTool89PrintSheet: React.FC<InspectionTool89PrintSheetProps> = ({
  record,
  orgInfo,
  parentOrgLine,
  staffList = [],
}) => {
  const maxScore = getEvalMaxScore(record);
  const isHomeroom = record.isHomeroomTeacher !== false && maxScore !== TI_89_NON_HOMEROOM_MAX_SCORE;
  const activeSections = getSectionsForTeacher(isHomeroom);
  const indicators = record.indicators || [];
  const secComments = record.sectionComments || {};

  const getScore = (sec: number, idx: number): 'GOOD' | 'IMPROVE' => {
    const found = indicators.find((x) => x.section === sec && x.index === idx);
    return found?.score === 'IMPROVE' ? 'IMPROVE' : 'GOOD';
  };

  const getSecCommentText = (sec: number, stepNum?: number): string => {
    const key = getSectionCommentKey(sec, stepNum);
    if (secComments[key]?.trim()) return secComments[key].trim();
    // Fallback: join legacy per-item comments if sectionComments wasn't filled
    const matched = indicators.filter(
      (x) => x.section === sec && (!stepNum || x.step === stepNum) && x.comment?.trim()
    );
    return matched.map((x) => x.comment.trim()).join('; ');
  };

  const renderCheckBox = (checked: boolean) => (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '12px',
        height: '12px',
        border: '1.2px solid #000000',
        backgroundColor: '#ffffff',
        fontSize: '10px',
        fontWeight: 700,
        lineHeight: 1,
        color: '#000000',
        verticalAlign: 'middle',
      }}
    >
      {checked ? '✓' : ''}
    </span>
  );

  const cellBase: React.CSSProperties = {
    border: '1px solid #000000',
    padding: '3px 6px',
    verticalAlign: 'top',
    color: '#000000',
  };

  const headerCell: React.CSSProperties = {
    border: '1px solid #000000',
    backgroundColor: '#C5E0B3',
    textAlign: 'center',
    verticalAlign: 'middle',
    padding: '5px 4px',
    color: '#000000',
  };

  const fieldVal = (v: string | number | undefined, dots: string) =>
    v !== undefined && String(v).trim() !== '' ? (
      <strong style={{ fontWeight: 700 }}>{String(v)}</strong>
    ) : (
      <span>{dots}</span>
    );

  // Build Section VII step index offset mapping
  const sec7 = TI_89_SECTIONS.find((s) => s.sec === 7);
  let sec7RunningIdx = 0;

  return (
    <div
      style={{
        backgroundColor: '#ffffff',
        color: '#000000',
        fontFamily: "'Khmer OS Siemreap', 'Siemreap', sans-serif",
        fontSize: '9.5pt',
        lineHeight: 1.48,
      }}
    >
      {/* Top National Motto */}
      <div
        className="font-muol"
        style={{
          textAlign: 'center',
          marginBottom: '4px',
          color: '#000000',
        }}
      >
        <div style={{ fontSize: '12pt', lineHeight: 1.5 }}>ព្រះរាជាណាចក្រកម្ពុជា</div>
        <div style={{ fontSize: '10pt', lineHeight: 1.5 }}>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
      </div>

      {/* Organization Details */}
      <div
        style={{
          fontSize: '10pt',
          lineHeight: 1.55,
          marginTop: '6px',
          marginBottom: '10px',
          color: '#000000',
        }}
      >
        <div>មន្ទីរអប់រំ យុវជន និងកីឡា {orgInfo.province || '.......................'}</div>
        <div>{parentOrgLine || 'ការិយាល័យ.................................................'}</div>
        <div>{orgInfo.orgName || 'សាលា............................................................'}</div>
      </div>

      {/* Document Title */}
      <div
        className="font-muol"
        style={{
          textAlign: 'center',
          fontSize: '10.5pt',
          marginBottom: '8px',
          color: '#000000',
        }}
      >
        ឧបករណ៍អធិការកិច្ចថ្នាក់រៀន
      </div>

      {/* Metadata */}
      <div
        style={{
          fontSize: '9.5pt',
          lineHeight: 1.65,
          marginBottom: '10px',
          color: '#000000',
        }}
      >
        <div>
          ឈ្មោះគ្រូបង្រៀន៖ {fieldVal(record.teacherName, '.......................................')}{' '}
          ភេទ៖ {fieldVal(record.gender, '.........')}{' '}
          បទពិសោធបង្រៀន៖ {fieldVal(record.teachingExperience, '..................')}{' '}
          លេខទូរសព្ទ៖ {fieldVal(record.phone, '........................')}
        </div>
        <div>
          មុខវិជ្ជា៖ {fieldVal(record.subject, '.........................')}{' '}
          ជំពូកទី៖ {fieldVal(record.chapter, '.........')}{' '}
          មេរៀនទី៖ {fieldVal(record.lessonNum, '........')}{' '}
          ចំណងជើងមេរៀន៖ {fieldVal(record.lessonTitle, '................................................................')}
        </div>
        <div>
          ថ្នាក់ទី៖ {fieldVal(record.gradeClass, '..........')}{' '}
          សិស្សសរុប៖ {fieldVal(record.totalStudents ? toKhmerNum(record.totalStudents) : '', '........')} នាក់{' '}
          ស្រី៖ {fieldVal(record.femaleStudents ? toKhmerNum(record.femaleStudents) : '', '......')} នាក់{' '}
          អវត្តមាន៖ {fieldVal(record.absentStudents !== undefined ? toKhmerNum(record.absentStudents) : '', '......')} នាក់{' '}
          ស្រី៖ {fieldVal(record.absentFemale !== undefined ? toKhmerNum(record.absentFemale) : '', '......')} នាក់
        </div>
        <div>
          កាលបរិច្ឆេទ៖ {fieldVal(record.date, '............................')}{' '}
          រយៈពេល៖ {fieldVal(record.duration, '..........')}{' '}
          ចាប់ពីម៉ោង {fieldVal(record.startTime, '..........')} ដល់ម៉ោង {fieldVal(record.endTime, '..........')}
        </div>
      </div>

      {/* Main Evaluation Table */}
      <table
        style={{
          width: '100%',
          borderCollapse: 'collapse',
          tableLayout: 'fixed',
          fontSize: '9pt',
          color: '#000000',
          backgroundColor: '#ffffff',
        }}
      >
        <colgroup>
          <col style={{ width: '19.7%' }} />
          <col style={{ width: '46.96%' }} />
          <col style={{ width: '9.1%' }} />
          <col style={{ width: '7.58%' }} />
          <col style={{ width: '16.66%' }} />
        </colgroup>
        <thead>
          <tr>
            <th rowSpan={2} style={{ ...headerCell, fontWeight: 400 }}>
              ផ្នែកវាយតម្លៃ
            </th>
            <th rowSpan={2} style={{ ...headerCell, fontWeight: 400 }}>
              សូចនាករវាយតម្លៃ
            </th>
            <th colSpan={2} style={{ ...headerCell, fontWeight: 700 }}>
              លទ្ធផលវាយតម្លៃ
            </th>
            <th rowSpan={2} style={{ ...headerCell, fontWeight: 400 }}>
              យោបល់
            </th>
          </tr>
          <tr>
            <th style={{ ...headerCell, fontWeight: 700 }}>ល្អ</th>
            <th style={{ ...headerCell, fontWeight: 700 }}>កែលម្អ</th>
          </tr>
        </thead>
        <tbody>
          {activeSections.map((sec) => {
            if (sec.sec === 7 && sec7?.steps) {
              const totalSec7Rows = sec7.steps.reduce((acc, st) => acc + 1 + st.items.length, 0);
              return (
                <React.Fragment key={sec.sec}>
                  {sec7.steps.map((st, sIdx) => {
                    const stepComment = getSecCommentText(7, st.stepNum);
                    return (
                      <React.Fragment key={`sec7-step-${st.stepNum}`}>
                        {/* Step Title Row */}
                        <tr>
                          {sIdx === 0 && (
                            <td
                              rowSpan={totalSec7Rows}
                              style={{ ...cellBase, fontWeight: 700, paddingTop: '6px' }}
                            >
                              <div>{sec.title}</div>
                              <div style={{ textAlign: 'center', marginTop: '2px' }}>
                                {sec.pointsLabel}
                              </div>
                            </td>
                          )}
                          <td
                            style={{
                              ...cellBase,
                              fontWeight: 700,
                              paddingTop: '5px',
                              paddingBottom: '2px',
                              paddingLeft: '8px',
                              borderBottom: 'none',
                            }}
                          >
                            {st.title}
                          </td>
                          <td style={{ ...cellBase, borderBottom: 'none' }} />
                          <td style={{ ...cellBase, borderBottom: 'none' }} />
                          <td
                            rowSpan={st.items.length + 1}
                            style={{
                              ...cellBase,
                              whiteSpace: 'pre-line',
                              fontSize: '8.5pt',
                            }}
                          >
                            {stepComment}
                          </td>
                        </tr>
                        {st.items.map((lbl, itemIdx) => {
                          const globalIdx = sec7RunningIdx++;
                          const sc = getScore(7, globalIdx);
                          const isLast = itemIdx === st.items.length - 1;
                          return (
                            <tr key={`7-${globalIdx}`}>
                              <td
                                style={{
                                  ...cellBase,
                                  borderTop: 'none',
                                  borderBottom: isLast ? '1px solid #000000' : 'none',
                                  paddingTop: '2px',
                                  paddingBottom: isLast ? '5px' : '2px',
                                  paddingLeft: '8px',
                                  verticalAlign: 'middle',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
                                  <span style={{ minWidth: '18px', flexShrink: 0 }}>
                                    {itemIdx + 1}.
                                  </span>
                                  <span>{renderBoldParenLabel(lbl)}</span>
                                </div>
                              </td>
                              <td
                                style={{
                                  ...cellBase,
                                  borderTop: 'none',
                                  borderBottom: isLast ? '1px solid #000000' : 'none',
                                  paddingTop: '2px',
                                  paddingBottom: isLast ? '5px' : '2px',
                                  textAlign: 'center',
                                  verticalAlign: 'middle',
                                }}
                              >
                                {renderCheckBox(sc === 'GOOD')}
                              </td>
                              <td
                                style={{
                                  ...cellBase,
                                  borderTop: 'none',
                                  borderBottom: isLast ? '1px solid #000000' : 'none',
                                  paddingTop: '2px',
                                  paddingBottom: isLast ? '5px' : '2px',
                                  textAlign: 'center',
                                  verticalAlign: 'middle',
                                }}
                              >
                                {renderCheckBox(sc === 'IMPROVE')}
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

            const secComment = getSecCommentText(sec.sec);
            return (
              <React.Fragment key={sec.sec}>
                {sec.items.map((lbl, idx) => {
                  const sc = getScore(sec.sec, idx);
                  const isFirst = idx === 0;
                  const isLast = idx === sec.items.length - 1;
                  return (
                    <tr key={`${sec.sec}-${idx}`}>
                      {isFirst && (
                        <td
                          rowSpan={sec.items.length}
                          style={{ ...cellBase, fontWeight: 700, paddingTop: '6px' }}
                        >
                          <div>{sec.title}</div>
                          <div style={{ textAlign: 'center', marginTop: '2px' }}>
                            {sec.pointsLabel}
                          </div>
                        </td>
                      )}
                      <td
                        style={{
                          ...cellBase,
                          borderTop: isFirst ? '1px solid #000000' : 'none',
                          borderBottom: isLast ? '1px solid #000000' : 'none',
                          paddingTop: isFirst ? '5px' : '2px',
                          paddingBottom: isLast ? '5px' : '2px',
                          paddingLeft: '8px',
                          verticalAlign: 'middle',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
                          <span style={{ minWidth: '18px', flexShrink: 0 }}>{idx + 1}.</span>
                          <span>{renderBoldParenLabel(lbl)}</span>
                        </div>
                      </td>
                      <td
                        style={{
                          ...cellBase,
                          borderTop: isFirst ? '1px solid #000000' : 'none',
                          borderBottom: isLast ? '1px solid #000000' : 'none',
                          paddingTop: isFirst ? '5px' : '2px',
                          paddingBottom: isLast ? '5px' : '2px',
                          textAlign: 'center',
                          verticalAlign: 'middle',
                        }}
                      >
                        {renderCheckBox(sc === 'GOOD')}
                      </td>
                      <td
                        style={{
                          ...cellBase,
                          borderTop: isFirst ? '1px solid #000000' : 'none',
                          borderBottom: isLast ? '1px solid #000000' : 'none',
                          paddingTop: isFirst ? '5px' : '2px',
                          paddingBottom: isLast ? '5px' : '2px',
                          textAlign: 'center',
                          verticalAlign: 'middle',
                        }}
                      >
                        {renderCheckBox(sc === 'IMPROVE')}
                      </td>
                      {isFirst && (
                        <td
                          rowSpan={sec.items.length}
                          style={{
                            ...cellBase,
                            whiteSpace: 'pre-line',
                            fontSize: '8.5pt',
                          }}
                        >
                          {secComment}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </React.Fragment>
            );
          })}

          {/* Total Score Row */}
          <tr>
            <td
              colSpan={2}
              style={{
                border: '1px solid #000000',
                backgroundColor: '#A8D08D',
                fontWeight: 700,
                textAlign: 'right',
                verticalAlign: 'middle',
                padding: '6px 8px',
                color: '#000000',
              }}
            >
              ពិន្ទុសរុប ({toKhmerNum(maxScore)})
            </td>
            <td
              colSpan={3}
              className="tabular-nums"
              style={{
                border: '1px solid #000000',
                backgroundColor: '#A8D08D',
                fontWeight: 700,
                textAlign: 'center',
                verticalAlign: 'middle',
                padding: '6px 8px',
                color: '#000000',
              }}
            >
              {toKhmerNum(record.totalScore)} / {toKhmerNum(maxScore)} ពិន្ទុ
            </td>
          </tr>
        </tbody>
      </table>

      {/* Recommendation Lines */}
      <div style={{ marginTop: '10px', fontSize: '9pt', lineHeight: 1.9, color: '#000000' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px' }}>
          <span style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>អនុសាសន៍៖</span>
          {record.recommendations?.trim() ? (
            <span
              style={{
                flex: 1,
                whiteSpace: 'pre-line',
                borderBottom: '1px dotted #000000',
                paddingBottom: '2px',
              }}
            >
              {record.recommendations.trim()}
            </span>
          ) : (
            <span
              style={{
                flex: 1,
                borderBottom: '1px dotted #000000',
                height: '1.2em',
              }}
            />
          )}
        </div>
        {!record.recommendations?.trim() && (
          <>
            <div style={{ width: '100%', borderBottom: '1px dotted #000000', height: '1.7em' }} />
            <div style={{ display: 'flex', alignItems: 'baseline', width: '100%' }}>
              <span style={{ flex: 1, borderBottom: '1px dotted #000000', height: '1.2em' }} />
              <span>។</span>
            </div>
          </>
        )}
      </div>

      {/* Bottom Signatures */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          marginTop: '16px',
          fontSize: '9pt',
          color: '#000000',
          pageBreakInside: 'avoid',
        }}
      >
        <div style={{ width: '46%', textAlign: 'center' }}>
          <div style={{ fontWeight: 700, marginBottom: '4px' }}>យោបល់គ្រូបង្រៀន</div>
          {record.teacherComment?.trim() ? (
            <div
              style={{
                minHeight: '72px',
                textAlign: 'left',
                padding: '4px 8px',
                whiteSpace: 'pre-line',
                borderBottom: '1px dotted #000000',
              }}
            >
              {record.teacherComment.trim()}
            </div>
          ) : (
            <>
              <div style={{ borderBottom: '1px dotted #000000', height: '1.6em', width: '90%', margin: '0 auto' }} />
              <div style={{ borderBottom: '1px dotted #000000', height: '1.6em', width: '90%', margin: '0 auto' }} />
              <div style={{ borderBottom: '1px dotted #000000', height: '1.6em', width: '90%', margin: '0 auto' }} />
              <div style={{ borderBottom: '1px dotted #000000', height: '1.6em', width: '90%', margin: '0 auto' }} />
            </>
          )}
          <div style={{ marginTop: '8px', fontWeight: 600 }}>ហត្ថលេខា</div>
          <StaffSignatureBlock
            signerName={record.teacherName}
            staffList={staffList}
            compact
            align="center"
          />
          <div style={{ fontWeight: 700 }}>{record.teacherName || ''}</div>
        </div>

        <div style={{ width: '44%', textAlign: 'center', marginTop: '6px' }}>
          <div style={{ marginBottom: '4px' }}>{formatObserverDateLine(record.date)}</div>
          <div style={{ fontWeight: 700 }}>ហត្ថលេខា និងឈ្មោះអ្នកសង្កេតការបង្រៀន</div>
          <StaffSignatureBlock
            signerName={record.inspectorName}
            staffList={staffList}
            compact
            align="center"
          />
          <div style={{ fontWeight: 700 }}>{record.inspectorName || ''}</div>
        </div>
      </div>
    </div>
  );
};
