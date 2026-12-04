// 填写提醒定时任务：UTC 15:00 = 北京时间 23:00。
import type { Config, Context } from '@netlify/functions';
import { sendFillReminderMail } from '../../server/src/services/fillReminder';
import { businessDate } from '../../server/src/time';

export default async (_request: Request, _context: Context): Promise<Response> => {
  const reportDate = businessDate();
  const run = await sendFillReminderMail(reportDate);
  return Response.json({ ok: true, report_date: reportDate, run_id: run.id });
};

export const config: Config = {
  schedule: '0 15 * * *',
};
