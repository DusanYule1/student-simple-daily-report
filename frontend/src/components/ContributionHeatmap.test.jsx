import { render } from '@testing-library/react';
import ContributionHeatmap, { computeHeatmapGrid } from './ContributionHeatmap';

describe('computeHeatmapGrid 上月+本月窗口', () => {
  // 固定"今天"为 2026-12-04（周五），上月=2026-11，本月=2026-12
  const today = '2026-12-04';

  test('窗口首尾落在正确位置', () => {
    const { weeks } = computeHeatmapGrid([], today);
    const realDays = weeks.flat().filter((day) => !day.empty);
    expect(realDays[0].date).toBe('2026-11-01');
    expect(realDays[realDays.length - 1].date).toBe('2026-12-31');
  });

  test('每行严格对应固定星期几（周一到周日），首列用占位格对齐', () => {
    const { weeks } = computeHeatmapGrid([], today);
    // 2026-11-01 是周日 → 第一列前 6 格（周一到周六）全是占位
    expect(weeks[0][0].empty).toBe(true);
    expect(weeks[0][6].date).toBe('2026-11-01');
    weeks.forEach((week) => {
      expect(week).toHaveLength(7);
      week.forEach((day, rowIndex) => {
        if (day.empty) return;
        const weekday = (new Date(`${day.date}T00:00:00`).getDay() + 6) % 7;
        expect(weekday).toBe(rowIndex);
      });
    });
  });

  test('未来日期照常渲染格子并标记 future', () => {
    const reports = [{ report_date: '2026-12-01', self_evaluation: 'satisfied' }];
    const { weeks } = computeHeatmapGrid(reports, today);
    const day1 = weeks.flat().find((day) => day.date === '2026-12-01');
    expect(day1.evaluation).toBe('satisfied');
    expect(day1.future).toBe(false);
    const tomorrow = weeks.flat().find((day) => day.date === '2026-12-05');
    expect(tomorrow.future).toBe(true);
    expect(tomorrow.empty).toBe(false);
    const yesterday = weeks.flat().find((day) => day.date === '2026-12-03');
    expect(yesterday.future).toBe(false);
  });

  test('月份标签输出两个月且跨列连续', () => {
    const { monthSpans } = computeHeatmapGrid([], today);
    expect(monthSpans.map((item) => item.month)).toEqual([11, 12]);
    expect(monthSpans.reduce((sum, item) => sum + item.span, 0)).toBe(
      computeHeatmapGrid([], today).weeks.length,
    );
  });

  test('没有日报时所有过去日期都是未提交', () => {
    const { weeks } = computeHeatmapGrid([], today);
    const day = weeks.flat().find((item) => item.date === '2026-11-15');
    expect(day.empty).toBe(false);
    expect(day.evaluation).toBe(null);
  });
});

describe('ContributionHeatmap 组件渲染', () => {
  test('标题与图例包含未来格', () => {
    const { getByText, container } = render(<ContributionHeatmap reports={[]} />);
    expect(getByText('上个月与本月活跃度')).toBeTruthy();
    expect(container.querySelectorAll('.heatmap-day--empty').length).toBeGreaterThan(0);
  });
});
