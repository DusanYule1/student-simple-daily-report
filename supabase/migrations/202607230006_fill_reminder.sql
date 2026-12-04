-- 填写提醒（订阅铃铛）功能
-- 1) 学生订阅开关：默认关闭，页面上自行订阅
alter table public.students
  add column if not exists fill_reminder_enabled boolean not null default false;

-- 2) 发送记录区分类型（daily_report / fill_reminder）
alter table public.notification_runs
  add column if not exists kind text not null default 'daily_report';

-- 3) 唯一锁索引升级：同一日期下两种邮件的 running 锁互不阻塞
drop index if exists uq_notification_runs_running_date;
create unique index if not exists uq_notification_runs_running_kind_date
  on public.notification_runs (report_date, kind)
  where status = 'running';
