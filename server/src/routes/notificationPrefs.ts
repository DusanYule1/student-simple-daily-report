// 学生"填写提醒"订阅开关：铃铛按钮的读写接口 + 管理端手动触发（联调/补发用）。
// 提醒只在每晚 23:00 对「已订阅 + 有邮箱 + 当天未交日报」的学生发送。
import { z } from 'zod';
import { getDb } from '../db';
import { badRequest } from '../errors';
import { json, parseJson } from '../http';
import { authenticateStudent } from '../security/session';
import { authenticateAdmin } from '../security/admin';
import { sendFillReminderMail } from '../services/fillReminder';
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
