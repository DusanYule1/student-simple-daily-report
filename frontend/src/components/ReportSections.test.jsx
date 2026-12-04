import { render } from '@testing-library/react';
import ReportSections from './ReportSections';

describe('ReportSections 三段按需展示（与每日邮件口径一致）', () => {
  test('保留有实际内容的段落', () => {
    const { container } = render(
      <ReportSections
        report={{
          today_summary: '完成登录模块',
          tomorrow_plan: '继续调试',
          other_notes: '需要讨论设计',
        }}
      />,
    );
    expect(container.textContent).toContain('今日总结');
    expect(container.textContent).toContain('明日计划');
    expect(container.textContent).toContain('其他说明');
    expect(container.textContent).not.toContain('（当日未填写具体内容）');
  });

  test('「无」或空白的段落整体不展示', () => {
    const { container } = render(
      <ReportSections
        report={{
          today_summary: '完成登录模块',
          tomorrow_plan: '无',
          other_notes: '   ',
        }}
      />,
    );
    expect(container.textContent).toContain('今日总结');
    expect(container.textContent).not.toContain('明日计划');
    expect(container.textContent).not.toContain('其他说明');
  });

  test('三段全部未填写时显示灰色占位文案', () => {
    const { container } = render(
      <ReportSections
        report={{ today_summary: '', tomorrow_plan: '无', other_notes: null }}
      />,
    );
    expect(container.textContent).toContain('（当日未填写具体内容）');
    expect(container.querySelector('.text-muted')).toBeTruthy();
  });
});
