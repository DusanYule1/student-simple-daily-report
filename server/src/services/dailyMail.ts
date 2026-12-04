import { getDb } from '../db';
import { ApiError } from '../errors';
import {
  resolveMailChannel,
  sendViaSmtp,
  writeMailPreview,
} from './smtpSender';

// kind 影响：本地预览的文件名（<kind>-<日期>.html）与 Resend 幂等键，默认日报。
const previewFilePrefix = (kind: string): string =>
  kind === 'daily_report' ? '' : `${kind}-`;

export const deliverMail = async (
  recipients: string[],
  subject: string,
  html: string,
  reportDate: string,
  kind: string = 'daily_report',
  idempotencyBase?: string,
): Promise<void> => {
  const channel = resolveMailChannel();
  if (channel === 'smtp') {
    await sendViaSmtp(recipients, subject, html);
    console.log(`[smtp-mail] 已通过 SMTP 发送 ${recipients.length} 封邮件`);
    return;
  }
  if (channel === 'resend') {
    await sendResendBatch(
      recipients,
      subject,
      html,
      idempotencyBase || `daily-report-${kind}-${reportDate}`,
    );
    return;
  }
  if (channel === 'local-preview') {
    writeMailPreview(reportDate, recipients, subject, html, previewFilePrefix(kind));
    return;
  }
  throw new Error('未配置邮件发送渠道（RESEND_API_KEY 或 SMTP_*）');
};

const sendResendBatch = async (
  recipients: string[],
  subject: string,
  html: string,
  idempotencyBase: string,
): Promise<void> => {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey) throw new Error('RESEND_API_KEY 未配置');
  if (!from) throw new Error('RESEND_FROM_EMAIL 未配置');

  for (let offset = 0; offset < recipients.length; offset += 100) {
    const batch = recipients.slice(offset, offset + 100).map((recipient) => ({
      from,
      to: [recipient],
      subject,
      html,
    }));
    const batchNumber = Math.floor(offset / 100) + 1;
    const response = await fetch('https://api.resend.com/emails/batch', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `${idempotencyBase}-${batchNumber}`,
      },
      body: JSON.stringify(batch),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null) as { message?: string } | null;
      throw new Error(`Resend 发送失败：${body?.message || response.statusText}`);
    }
  }
};

const escapeHtml = (value: unknown): string =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');

import { renderMailMarkdown } from './mailMarkdown';

const labels: Record<string, string> = {
  satisfied: '满意',
  average: '一般',
  dissatisfied: '不满意',
  other: '其他',
};

// 与前端看板 .evaluation-* 配色保持一致。
const evaluationColors: Record<keyof typeof labels, string> = {
  satisfied: '#dcfce7',
  average: '#fef9c3',
  dissatisfied: '#fee2e2',
  other: '#e5e7eb',
};

const renderText = (value: unknown): string => renderMailMarkdown(value);

// 「无」或空白视为未填写：该段（含标题）整体不进邮件；
// 三段全部未填写时用灰色占位文案，避免学生块只剩姓名和自评。
const isUnfilled = (value: unknown): boolean => {
  const text = typeof value === 'string' ? value.trim() : '';
  return !text || text === '无';
};

const sectionLabels = ['今日总结', '明日计划', '其他说明'] as const;
const sectionFields = ['today_summary', 'tomorrow_plan', 'other_notes'] as const;

export const renderReportBody = (report: {
  today_summary?: unknown;
  tomorrow_plan?: unknown;
  other_notes?: unknown;
}): string => {
  const sections = sectionLabels
    .map((label, index) => {
      const value = report[sectionFields[index]];
      return isUnfilled(value)
        ? null
        : `<strong>${label}</strong><br>${renderText(value)}`;
    })
    .filter((section): section is string => section !== null);
  if (sections.length) {
    return sections.join('<br>');
  }
  return '<span style="color:#94a3b8;">（当日未填写具体内容）</span>';
};

// "未提交名单"的间隔口径：距最近一次提交空了几个自然日，不设窗口上限。
// 只有从未提交过（零记录）的学生返回 null，不进名单。
// 管理员可将单个学生设为 missing_report_exempt（暂停统计），同样不进名单；
// 该学生一旦提交日报，开关自动失效（见 routes/reports.ts 的 upsertReportForDate）。

const diffDays = (from: string, to: string): number =>
  Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`))
      / 86_400_000,
  );

export const daysSinceLastSubmission = (
  submittedDates: string[],
  reportDate: string,
): number | null => {
  const latest = submittedDates
    .filter((date) => date < reportDate)
    .sort()
    .at(-1);
  if (!latest) return null;
  return diffDays(latest, reportDate);
};

export const sendDailyReportMail = async (reportDate: string) => {
  const db = getDb();
  const { count: attempts, error: attemptsError } = await db
    .from('notification_runs')
    .select('id', { count: 'exact', head: true })
    .eq('report_date', reportDate);
  if (attemptsError) throw attemptsError;

  const { data: run, error: runError } = await db
    .from('notification_runs')
    .insert({
      report_date: reportDate,
      status: 'running',
      attempt_count: (attempts || 0) + 1,
      started_at: new Date().toISOString(),
    })
    .select('*')
    .single();
  if (runError?.code === '23505') {
    throw new ApiError(409, 'STATE_CONFLICT', '该日期的邮件正在发送');
  }
  if (runError) throw runError;

  try {
    const [{ data: students, error: studentsError }, { data: reports, error: reportsError }]
      = await Promise.all([
        db.from('students')
          .select('id, name, username, email, missing_report_exempt')
          .eq('status', 'active').order('name'),
        db.from('daily_reports').select(`
          report_date, self_evaluation, today_summary, tomorrow_plan, other_notes,
          students!inner (id, name, username, status)
        `).eq('report_date', reportDate).eq('students.status', 'active'),
      ]);
    if (studentsError) throw studentsError;
    if (reportsError) throw reportsError;
    // 历史提交记录需分页拉全量：Supabase 托管 PostgREST 单请求最多返回 1000 行
    // （content-range 0-999/*，超出部分静默截断，无报错）。每页 600 留足余量，
    // 循环取到不满一页为止，不依赖具体上限数值。
    const SUBMISSION_PAGE_SIZE = 600;
    const recentSubmissions: Array<{ student_id: string; report_date: string }> = [];
    for (let offset = 0; ; offset += SUBMISSION_PAGE_SIZE) {
      const { data, error } = await db.from('daily_reports')
        .select('student_id, report_date')
        .lte('report_date', reportDate)
        .range(offset, offset + SUBMISSION_PAGE_SIZE - 1);
      if (error) throw error;
      recentSubmissions.push(...((data ?? []) as Array<{ student_id: string; report_date: string }>));
      if ((data?.length ?? 0) < SUBMISSION_PAGE_SIZE) break;
    }
    if (!students?.length) throw new Error('没有启用的学生，无法发送每日邮件');
    // 无邮箱的学生跳过发送（邮件仍是全班日报，缺邮箱只影响其个人副本）。
    const recipients = students
      .map((student: any) => student.email as string | null)
      .filter((email: string | null): email is string => Boolean(email));
    if (!recipients.length) {
      throw new Error('没有任何学生配置了邮箱，无法发送每日邮件');
    }

    const counts = { satisfied: 0, average: 0, dissatisfied: 0, other: 0 };
    for (const report of reports || []) {
      counts[report.self_evaluation as keyof typeof counts] += 1;
    }
    const submittedByStudent = new Map<string, string[]>();
    for (const row of recentSubmissions || []) {
      const list = submittedByStudent.get(row.student_id as string) || [];
      list.push(row.report_date as string);
      submittedByStudent.set(row.student_id as string, list);
    }
    type MissingEntry = { student: any; gap: number };
    const missingStudents = students
      .filter((student: any) => !(reports || []).some((report: any) => {
        const embedded = Array.isArray(report.students) ? report.students[0] : report.students;
        return embedded?.id === student.id;
      }))
      .filter((student: any) => !student.missing_report_exempt)
      .map((student: any): { student: any; gap: number | null } => ({
        student,
        gap: daysSinceLastSubmission(submittedByStudent.get(student.id) || [], reportDate),
      }))
      .filter((entry: { student: any; gap: number | null }): entry is MissingEntry => entry.gap !== null)
      .sort((a: MissingEntry, b: MissingEntry) => b.gap - a.gap);
    const missingList = missingStudents
      .map((entry: MissingEntry) => `<li style="color:#b91c1c;">${escapeHtml(entry.student.name)} (${escapeHtml(entry.student.username)}) (${entry.gap})</li>`)
      .join('');
    const evaluationKeys = ['satisfied', 'average', 'dissatisfied', 'other'] as const;
    const distribution = evaluationKeys
      .filter((key) => counts[key] > 0)
      .map((key) => `<li style="color:#334155;"><span style="background:${evaluationColors[key]}; padding:1px 8px; border-radius:4px; font-weight:bold;">${escapeHtml(labels[key])}</span>: ${counts[key]} 人</li>`)
      .join('');
    const details = (reports || []).map((report: any) => {
      const student = Array.isArray(report.students) ? report.students[0] : report.students;
      const evaluation = report.self_evaluation as keyof typeof labels;
      const color = evaluationColors[evaluation] || '#ffffff';
      return `<li style="background-color:${color}; padding:12px 16px; border-radius:6px; margin-bottom:16px;">
        <strong>${escapeHtml(student.name)} (${escapeHtml(student.username)})</strong>
        · ${escapeHtml(labels[evaluation])}<br>
        ${renderReportBody(report)}
      </li>`;
    }).join('');
    const boardUrl = process.env.MAIL_BOARD_URL?.trim();
    const boardLink = boardUrl
      ? `\n      <p><a href="${escapeHtml(boardUrl)}" rel="noopener noreferrer">详情可查看 ${escapeHtml(boardUrl)} 的进展看板。</a></p>`
      : '';
    const html = `<h2>📅 ${reportDate} 学习进度日报</h2>
      <p>今天有 ${reports?.length || 0} 人提交了进度。${boardLink}
      </p>
      ${distribution ? `<h3>📊 自评分布</h3><ul>${distribution}</ul>` : ''}
      ${missingList ? `<h3>⚠️ 未提交名单（${missingStudents.length} 人）</h3><ul>${missingList}</ul>` : ''}
      <h3>👥 详细情况</h3><ul>${details || '<li>当日无人提交。</li>'}</ul>
      <p><em>—— 自动化日报系统</em></p>`;

    await deliverMail(
      recipients,
      `📊 ${reportDate} 学习进度日报`,
      html,
      reportDate,
    );

    const finishedAt = new Date().toISOString();
    const { data: completed, error: updateError } = await db
      .from('notification_runs')
      .update({
        status: 'succeeded',
        recipient_count: recipients.length,
        finished_at: finishedAt,
      })
      .eq('id', run.id).select('*').single();
    if (updateError) throw updateError;
    return completed;
  } catch (error) {
    await db.from('notification_runs').update({
      status: 'failed',
      error_summary: error instanceof Error ? error.message.slice(0, 1000) : 'Unknown error',
      finished_at: new Date().toISOString(),
    }).eq('id', run.id);
    throw error;
  }
};
