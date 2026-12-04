// 填写提醒：每晚 23:00（北京时间）定时任务调用。
// 只提醒「已订阅 + 已配置邮箱 + 当天未提交日报」的启用学生；
// 已提交、未订阅、无邮箱的学生不打扰。
import { getDb } from '../db';
import { ApiError, badRequest, notFound } from '../errors';
import { deliverMail } from './dailyMail';

const KIND = 'fill_reminder';

const reminderSubject = (reportDate: string): string => `⏰ ${reportDate} 日报填写提醒`;

const escapeHtml = (value: unknown): string =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');

export const buildReminderHtml = (reportDate: string): string => {
  const boardUrl = process.env.MAIL_BOARD_URL?.trim();
  const boardLink = boardUrl
    ? `<p><a href="${escapeHtml(boardUrl)}" rel="noopener noreferrer">点击这里填写今日日报</a>。</p>`
    : '<p>登录日报系统填写今日日报。</p>';
  return `<h2>⏰ ${escapeHtml(reportDate)} 日报填写提醒</h2>
    <p>你今天还没有填写学习日报。每晚的日报是组内互相了解进展的主要渠道，抽几分钟补一下吧。</p>
    ${boardLink}
    <p><em>—— 自动化日报系统（本邮件发给已订阅"填写提醒"的用户；<br>如不想再收到，请到系统导航栏点击铃铛取消订阅。）</em></p>`;
};

export const sendFillReminderMail = async (reportDate: string) => {
  const db = getDb();
  const { count: attempts, error: attemptsError } = await db
    .from('notification_runs')
    .select('id', { count: 'exact', head: true })
    .eq('kind', KIND)
    .eq('report_date', reportDate);
  if (attemptsError) throw attemptsError;

  const { data: run, error: runError } = await db
    .from('notification_runs')
    .insert({
      report_date: reportDate,
      kind: KIND,
      status: 'running',
      attempt_count: (attempts || 0) + 1,
      started_at: new Date().toISOString(),
    })
    .select('*')
    .single();
  if (runError?.code === '23505') {
    throw new ApiError(409, 'STATE_CONFLICT', '该日期的填写提醒正在发送');
  }
  if (runError) throw runError;

  try {
    const [subscribersResult, submittedResult] = await Promise.all([
      db.from('students')
        .select('id, name, username, email, fill_reminder_enabled')
        .eq('status', 'active')
        .eq('fill_reminder_enabled', true),
      db.from('daily_reports')
        .select('student_id')
        .eq('report_date', reportDate),
    ]);
    if (subscribersResult.error) throw subscribersResult.error;
    if (submittedResult.error) throw submittedResult.error;

    const subscribers = (subscribersResult.data || []).filter(
      (student: any) => student.email && String(student.email).trim(),
    );
    const submitted = new Set(
      (submittedResult.data || []).map((row: any) => row.student_id),
    );
    const missing = subscribers.filter(
      (student: any) => !submitted.has(student.id),
    );

    if (missing.length) {
      await deliverMail(
        missing.map((student: any) => student.email),
        reminderSubject(reportDate),
        buildReminderHtml(reportDate),
        reportDate,
        KIND,
      );
    }

    const finishedAt = new Date().toISOString();
    const { data: completed, error: updateError } = await db
      .from('notification_runs')
      .update({
        status: 'succeeded',
        recipient_count: missing.length,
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

// 管理端"预览"：不发送，只返回邮件标题和正文（与定时提醒同一渲染）。
export const buildReminderPreview = (reportDate: string) => ({
  subject: reminderSubject(reportDate),
  html: buildReminderHtml(reportDate),
});

// 管理端"定向发送"：发给指定学生本人；不受订阅开关限制，但必须有邮箱。
export const sendFillReminderToStudent = async (
  studentId: string,
  reportDate: string,
): Promise<{ email: string }> => {
  const db = getDb();
  const { data: student, error } = await db
    .from('students')
    .select('id, name, username, email, status')
    .eq('id', studentId)
    .maybeSingle();
  if (error) throw error;
  if (!student || student.status !== 'active') throw notFound('学生不存在或未启用');
  const email = typeof student.email === 'string' ? student.email.trim() : '';
  if (!email) throw badRequest('该学生尚未配置邮箱');
  await deliverMail(
    [email],
    reminderSubject(reportDate),
    buildReminderHtml(reportDate),
    reportDate,
    KIND,
  );
  return { email };
};
