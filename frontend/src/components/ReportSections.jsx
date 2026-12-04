import React from 'react';

// 日报三段的统一展示逻辑：与每日邮件（server/src/services/dailyMail.ts）口径一致。
// 「无」或空白视为未填写，该段（含标题）不展示；三段全部未填写时显示灰色占位文案。
const isUnfilled = (value) => {
  const text = typeof value === 'string' ? value.trim() : '';
  return !text || text === '无';
};

const sections = [
  { label: '今日总结', field: 'today_summary' },
  { label: '明日计划', field: 'tomorrow_plan' },
  { label: '其他说明', field: 'other_notes' },
];

function ReportSections({ report }) {
  const filled = sections.filter((section) => !isUnfilled(report?.[section.field]));
  if (!filled.length) {
    return <p className="pre-wrap text-muted">（当日未填写具体内容）</p>;
  }
  return (
    <>
      {filled.map((section) => (
        <React.Fragment key={section.field}>
          <h3>{section.label}</h3>
          <p className="pre-wrap">{report[section.field]}</p>
        </React.Fragment>
      ))}
    </>
  );
}

export default ReportSections;
