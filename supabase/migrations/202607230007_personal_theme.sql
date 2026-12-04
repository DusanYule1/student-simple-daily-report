-- 学生自定义"个人展示页"背景（沙箱 iframe 渲染，无脚本执行）
-- 每人一条：新上传即覆盖，置 null 恢复默认背景
alter table public.students
  add column if not exists personal_html text;

-- 个人展示页卡片白底不透明度（百分比整数，null=默认94%；仅作用于该生的展示页）
alter table public.students
  add column if not exists personal_card_opacity integer;
