// 看板学生搜索：支持 汉字包含 / 全拼 / 首字母缩写 三种匹配。
// 数据量为每行一学生的看板数据，本地过滤毫秒级完成，不请求后端。
import { pinyin } from 'pinyin-pro';

// 看板行结构是 { student: { name, username }, activities }；
// 兼容直接传学生对象的情形（详情页/测试复用）。
const fieldOf = (row, key) => {
  const source = row?.student ?? row;
  return typeof source?.[key] === 'string' ? source[key] : '';
};

export const buildSearchIndex = (rows) => (rows || []).map((row) => {
  const name = fieldOf(row, 'name');
  const username = fieldOf(row, 'username');
  return {
    ...row,
    fullPinyin: pinyin(name, { toneType: 'none' })
      .replace(/\s+/g, '')
      .toLocaleLowerCase(),
    initials: pinyin(name, { pattern: 'first', toneType: 'none' })
      .replace(/\s+/g, '')
      .toLocaleLowerCase(),
    name,
    username,
  };
});

export const filterStudents = (rows, keyword) => {
  const query = (keyword || '').trim().toLocaleLowerCase();
  if (!query) return rows;
  const compact = query.replace(/\s+/g, '');
  return rows.filter((row) => (
    (row.name || '').toLocaleLowerCase().includes(query)
    || (row.username || '').toLocaleLowerCase().includes(query)
    || (row.fullPinyin || '').includes(compact)
    || (row.initials || '').startsWith(compact)
  ));
};
