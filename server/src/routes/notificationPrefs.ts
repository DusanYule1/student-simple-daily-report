// 学生"填写提醒"订阅开关：铃铛按钮的读写接口 + 管理端手动触发（联调/补发用）。
// 提醒只在每晚 23:00 对「已订阅 + 有邮箱 + 当天未交日报」的学生发送。
import { z } from 'zod';
import { getDb } from '../db';
import { badRequest, notFound } from '../errors';
import { json, parseJson } from '../http';
import { authenticateStudent } from '../security/session';
import { authenticateAdmin } from '../security/admin';
import {
  buildReminderPreview,
  sendFillReminderMail,
  sendFillReminderToStudent,
} from '../services/fillReminder';
import { businessDate } from '../time';

const prefsSchema = z.object({
  fill_reminder_enabled: z.boolean(),
}).strict();

const prefsPayload = (row: { email: unknown; fill_reminder_enabled: unknown }) => ({
  fill_reminder_enabled: Boolean(row.fill_reminder_enabled),
  email: (typeof row.email === 'string' && row.email.trim()) ? row.email : null,
});

export const getStudentNotificationPrefs = async (
  request: Request,
  id: string,
): Promise<Response> => {
  const principal = await authenticateStudent(request, true);
  const { data, error } = await getDb()
    .from('students')
    .select('email, fill_reminder_enabled')
    .eq('id', principal.id)
    .single();
  if (error || !data) throw badRequest('学生信息不存在');
  return json(prefsPayload(data), id);
};

export const updateStudentNotificationPrefs = async (
  request: Request,
  id: string,
): Promise<Response> => {
  const principal = await authenticateStudent(request, true);
  const parsed = prefsSchema.safeParse(await parseJson(request));
  if (!parsed.success) throw badRequest('参数格式不正确');

  if (parsed.data.fill_reminder_enabled) {
    const { data: student, error } = await getDb()
      .from('students')
      .select('email, fill_reminder_enabled')
      .eq('id', principal.id)
      .single();
    if (error || !student) throw badRequest('学生信息不存在');
    if (!prefsPayload(student).email) {
      throw badRequest('尚未配置邮箱，请联系管理员设置邮箱后再订阅提醒');
    }
  }

  const { data, error } = await getDb()
    .from('students')
    .update({
      fill_reminder_enabled: parsed.data.fill_reminder_enabled,
      updated_at: new Date().toISOString(),
    })
    .eq('id', principal.id)
    .select('email, fill_reminder_enabled')
    .single();
  if (error || !data) throw badRequest('订阅状态更新失败');
  return json(prefsPayload(data), id);
};

export const runFillReminder = async (
  request: Request,
  id: string,
): Promise<Response> => {
  await authenticateAdmin(request);
  const body = await parseJson(request);
  const parsed = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() })
    .strict()
    .safeParse(body);
  if (!parsed.success) throw badRequest('日期格式不正确');
  const reportDate = parsed.data?.date || businessDate();
  const run = await sendFillReminderMail(reportDate);
  return json(run, id, 202);
};

const reminderTargetSchema = z.object({
  student_id: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const reminderTarget = async (request: Request) => {
  const parsed = reminderTargetSchema.strict().safeParse(await parseJson(request));
  if (!parsed.success) throw badRequest('学生或日期格式不正确');
  return { studentId: parsed.data.student_id, reportDate: parsed.data.date || businessDate() };
};

// 预览：不发送，返回邮件标题和正文（与定时提醒同一渲染，供样式检查）。
export const previewFillReminder = async (
  request: Request,
  id: string,
): Promise<Response> => {
  await authenticateAdmin(request);
  const { reportDate } = await reminderTarget(request);
  return json(buildReminderPreview(reportDate), id);
};

// 定向发送：把同一封提醒发给指定学生本人（不受订阅开关限制），写审计日志。
export const sendFillReminderAdmin = async (
  request: Request,
  id: string,
): Promise<Response> => {
  const admin = await authenticateAdmin(request);
  const { studentId, reportDate } = await reminderTarget(request);
  const { email } = await sendFillReminderToStudent(studentId, reportDate);
  const { error } = await getDb().from('admin_audit_logs').insert({
    actor_id: admin.id,
    action: 'fill_reminder.send',
    change_summary: { student_id: studentId, report_date: reportDate, email },
  });
  if (error) throw error;
  return json({ email, report_date: reportDate }, id, 202);
};
