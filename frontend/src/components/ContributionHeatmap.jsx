import React, { useMemo } from 'react';

const labels = {
  satisfied: '满意',
  average: '一般',
  dissatisfied: '不满意',
  other: '其他',
};

const WEEKDAY_LABELS = ['一', '', '三', '', '五', '', '日'];
const MONTH_LABELS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];

const addDays = (date, days) => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

const isoDate = (date) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);

const shanghaiToday = () => isoDate(new Date());

const weekdayIndex = (date) => (date.getDay() + 6) % 7; // 周一=0

// 纯函数：计算"上月 + 本月"窗口的格子数据，供组件与测试共用。
// 窗口固定为日历两整月（上月 1 日 → 本月末）；
// 网格从月初所在周的周一开始，首尾用空占位格补齐整周（empty: true），
// 保证第 N 行始终对应固定星期几，与左侧"一/三/五/日"标签严格对齐。
export const computeHeatmapGrid = (reports, todayIso) => {
  const byDate = new Map();
  (reports || []).forEach((report) => {
    byDate.set(report.report_date, report.self_evaluation);
  });

  const [year, month] = todayIso.split('-').map(Number);
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevYear = month === 1 ? year - 1 : year;
  const monthStart = new Date(
    `${prevYear}-${String(prevMonth).padStart(2, '0')}-01T00:00:00`,
  );
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const monthEnd = new Date(
    `${nextYear}-${String(nextMonth).padStart(2, '0')}-01T00:00:00`,
  );
  monthEnd.setDate(0); // 回到本月最后一天

  const gridStart = new Date(monthStart);
  gridStart.setDate(gridStart.getDate() - weekdayIndex(monthStart));
  const gridEnd = new Date(monthEnd);
  gridEnd.setDate(gridEnd.getDate() + (6 - weekdayIndex(monthEnd)));

  const weeks = [];
  for (let cursor = new Date(gridStart); cursor <= gridEnd; cursor = addDays(cursor, 7)) {
    const week = [];
    for (let d = 0; d < 7; d += 1) {
      const day = addDays(cursor, d);
      const iso = isoDate(day);
      if (day < monthStart || day > monthEnd) {
        week.push({ date: iso, empty: true, evaluation: null, future: false });
      } else {
        week.push({
          date: iso,
          empty: false,
          evaluation: byDate.get(iso) || null,
          future: iso > todayIso,
        });
      }
    }
    weeks.push(week);
  }

  // 月份标签：按列第一个真实日期的月份聚合出跨列数
  const monthSpans = [];
  weeks.forEach((week) => {
    const firstReal = week.find((day) => !day.empty);
    if (!firstReal) return;
    const month = Number(firstReal.date.slice(5, 7));
    const last = monthSpans[monthSpans.length - 1];
    if (last && last.month === month) {
      last.span += 1;
    } else {
      monthSpans.push({ month, span: 1 });
    }
  });

  return { weeks, monthSpans, today: todayIso };
};

// GitHub 风格提交格子图：列=周，行=周一…周日，颜色复用现有 evaluation-* 分类色。
function ContributionHeatmap({ reports }) {
  const { weeks, monthSpans, today } = useMemo(
    () => computeHeatmapGrid(reports, shanghaiToday()),
    [reports],
  );

  return (
    <section className="section heatmap-section">
      <h2>上个月与本月活跃度</h2>
      <div className="heatmap-scroll" role="img" aria-label="上个月与本月日报活跃度格子图">
        <div className="heatmap">
          <div className="heatmap__months">
            {monthSpans.map(({ month, span }) => (
              <span key={`${month}-${span}`} style={{ gridColumn: `span ${span}` }}>
                {MONTH_LABELS[month - 1]}
              </span>
            ))}
          </div>
          <div className="heatmap__body">
            <div className="heatmap__weekdays">
              {WEEKDAY_LABELS.map((label, index) => (
                <span key={index}>{label}</span>
              ))}
            </div>
            <div className="heatmap__grid" style={{ '--heatmap-cols': weeks.length }}>
              {weeks.map((week, weekIndex) => (
                <div className="heatmap__col" key={weekIndex}>
                  {week.map((day) => {
                    if (day.empty) {
                      return <span key={day.date} className="heatmap-day heatmap-day--empty" />;
                    }
                    const title = day.future
                      ? `${day.date} · 未来`
                      : `${day.date} · ${day.evaluation ? labels[day.evaluation] : '未提交'}`;
                    return (
                      <span
                        key={day.date}
                        className={[
                          'heatmap-day',
                          day.future ? 'heatmap-day--future' : `evaluation-${day.evaluation || 'missing'}`,
                          day.date === today ? 'is-today' : '',
                        ].filter(Boolean).join(' ')}
                        title={title}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="heatmap__legend">
        <span className="heatmap-legend__item"><span className="heatmap-day evaluation-missing" title="未提交" />未提交</span>
        <span className="heatmap-legend__item"><span className="heatmap-day heatmap-day--future" title="未来" />未来</span>
        <span className="heatmap-legend__item"><span className="heatmap-day evaluation-other" title="其他" />其他</span>
        <span className="heatmap-legend__item"><span className="heatmap-day evaluation-dissatisfied" title="不满意" />不满意</span>
        <span className="heatmap-legend__item"><span className="heatmap-day evaluation-average" title="一般" />一般</span>
        <span className="heatmap-legend__item"><span className="heatmap-day evaluation-satisfied" title="满意" />满意</span>
        <span className="heatmap-legend__hint">颜色表示当天自评</span>
      </div>
    </section>
  );
}

export default ContributionHeatmap;
