// 学生自定义"个人展示页"背景：完整 HTML 文档存为纯文本，
// 前端以沙箱 iframe（无脚本/无表单/无同源）渲染；置 null 恢复默认背景。
// 每人一份（students.personal_html），只能读写自己的。
import { z } from 'zod';
import { getDb } from '../db';
import { badRequest, notFound } from '../errors';
import { json, parseJson } from '../http';
import { authenticateStudent } from '../security/session';
import { authenticateViewer } from '../security/viewer';

const MAX_HTML_SIZE = 100_000;
// 卡片白底不透明度下限 30%：再低会压不住背景文字
const MIN_CARD_OPACITY = 30;
const MAX_CARD_OPACITY = 100;
const DEFAULT_CARD_OPACITY = 94;

const themeSchema = z.object({
  html: z.string().max(MAX_HTML_SIZE).nullable(),
  card_opacity: z.number()
    .int()
    .min(MIN_CARD_OPACITY)
    .max(MAX_CARD_OPACITY)
    .nullable(),
}).strict();

const themePayload = (row: { personal_html: unknown; personal_card_opacity: unknown }) => ({
  html: (typeof row.personal_html === 'string' && row.personal_html.trim()) ? row.personal_html : null,
  card_opacity: typeof row.personal_card_opacity === 'number' ? row.personal_card_opacity : null,
  default_card_opacity: DEFAULT_CARD_OPACITY,
});

export const getStudentTheme = async (
  request: Request,
  id: string,
): Promise<Response> => {
  const principal = await authenticateStudent(request, true);
  const { data, error } = await getDb()
    .from('students')
    .select('personal_html, personal_card_opacity')
    .eq('id', principal.id)
    .single();
  if (error || !data) throw badRequest('学生信息不存在');
  return json(themePayload(data), id);
};

export const updateStudentTheme = async (
  request: Request,
  id: string,
): Promise<Response> => {
  const principal = await authenticateStudent(request, true);
  const parsed = themeSchema.safeParse(await parseJson(request));
  if (!parsed.success) {
    throw badRequest(`背景需为不超过 100KB 的 HTML 文本；卡片不透明度需为 ${MIN_CARD_OPACITY}–${MAX_CARD_OPACITY} 的整数百分比，或 null 恢复默认`);
  }
  const html = parsed.data.html?.trim() ? parsed.data.html : null;

  const { data, error } = await getDb()
    .from('students')
    .update({
      personal_html: html,
      personal_card_opacity: parsed.data.card_opacity,
      updated_at: new Date().toISOString(),
    })
    .eq('id', principal.id)
    .select('personal_html, personal_card_opacity')
    .single();
  if (error || !data) throw badRequest('背景保存失败');
  return json(themePayload(data), id);
};

// 展示页主题（查看者视角）：任何登录的学生查看他人详情页时读取该生的定制。
// 与主报表接口分离、轻量返回，背景延迟加载不拖慢首屏。
// 卡片透明度是"查看者本人的阅读偏好"，对任何页面都按查看者自己的设置渲染
//（前端自行走 /student/theme 取），因此这里绝不外泄页面主人的透明度，恒为 null。
export const getStudentThemeForViewer = async (
  request: Request,
  id: string,
  studentId: string,
): Promise<Response> => {
  await authenticateViewer(request);
  const { data, error } = await getDb()
    .from('students')
    .select('personal_html')
    .eq('id', studentId)
    .eq('status', 'active')
    .maybeSingle();
  if (error) throw error;
  if (!data) throw notFound('学生不存在或未启用');
  return json({
    html: (typeof data.personal_html === 'string' && data.personal_html.trim()) ? data.personal_html : null,
    card_opacity: null,
    default_card_opacity: DEFAULT_CARD_OPACITY,
  }, id);
};
