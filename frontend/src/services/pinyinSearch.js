// 看板学生搜索：支持 汉字包含 / 全拼 / 首字母缩写 三种匹配。
// 数据量为每行一学生的看板数据，本地过滤毫秒级完成，不请求后端。
import { pinyin } from 'pinyin-pro';

export const buildSearchIndex = (students) => (students || []).map((student) => ({
  ...student,
  fullPinyin: pinyin(student.name || '', { toneType: 'none' })
    .replace(/\s+/g, '')
    .toLocaleLowerCase(),
  initials: pinyin(student.name || '', { pattern: 'first', toneType: 'none' })
    .replace(/\s+/g, '')
    .toLocaleLowerCase(),
}));

export const filterStudents = (students, keyword) => {
  const query = (keyword || '').trim().toLocaleLowerCase();
  if (!query) return students;
  const compact = query.replace(/\s+/g, '');
  return students.filter((student) => (
    (student.name || '').toLocaleLowerCase().includes(query)
    || (student.username || '').toLocaleLowerCase().includes(query)
    || (student.fullPinyin || '').includes(compact)
    || (student.initials || '').startsWith(compact)
  ));
};
