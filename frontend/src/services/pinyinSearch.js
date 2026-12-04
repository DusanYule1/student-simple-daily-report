// 看板学生搜索：支持 汉字包含 / 全拼 / 首字母缩写 三种匹配。
// 数据量为每行一学生的看板数据，本地过滤毫秒级完成，不请求后端。
// 多音字：按 type:'all' 枚举每个字的全部读音做组合（姓氏与名字用字都覆盖，
// 如 曾=zeng/ceng、单=shan/dan、王重=chong/zhong、张柏=bai/bo、李乐=le/yue）。
import { pinyin } from 'pinyin-pro';

// 看板行结构是 { student: { name, username }, activities }；
// 兼容直接传学生对象的情形（详情页/测试复用）。
const fieldOf = (row, key) => {
  const source = row?.student ?? row;
  return typeof source?.[key] === 'string' ? source[key] : '';
};

const compactOf = (value) =>
  (value || '').replace(/\s+/g, '').toLocaleLowerCase();

// 带声调音节去声调（ Unicode NFD 分解 + 去组合音符；pinyin() 对已带调音节不适用）
const stripTone = (syllable) =>
  (syllable || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase();

// 单字全部读音（去声调）做组合，上限控制防御性生效，正常人名远小于上限。
const MAX_VARIANTS = 128;

const pinyinReadings = (char) => {
  const info = pinyin(char, { type: 'all' });
  const item = Array.isArray(info) ? info[0] : undefined;
  const rawReadings = (item?.polyphonic?.length ? item.polyphonic : [item?.result])
    .map(stripTone)
    .filter((reading) => /^[a-z]+$/.test(reading));
  if (!rawReadings.length) {
    // 非汉字（数字/英文/符号）退回单字原样
    return [compactOf(char)];
  }
  return [...new Set(rawReadings)];
};

const buildPinyinVariants = (name) => {
  if (!name) return [];
  const chars = Array.from(name.trim());
  let combinations = [{ full: '', initial: '' }];
  for (const char of chars) {
    const readings = pinyinReadings(char).slice(0, 8);
    combinations = combinations
      .flatMap((base) => readings.map((reading) => ({
        full: base.full + reading,
        initial: base.initial + reading[0],
      })))
      .slice(0, MAX_VARIANTS);
  }
  return combinations;
};

export const buildSearchIndex = (rows) => (rows || []).map((row) => {
  const name = fieldOf(row, 'name');
  const username = fieldOf(row, 'username');
  const combinations = buildPinyinVariants(name);
  return {
    ...row,
    fullPinyin: compactOf(pinyin(name, { toneType: 'none' })),
    initials: compactOf(pinyin(name, { pattern: 'first', toneType: 'none' })),
    pinyinVariants: [...new Set(combinations.map((item) => item.full))],
    initialsVariants: [...new Set(combinations.map((item) => item.initial))],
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
    || (row.pinyinVariants || [row.fullPinyin || ''])
      .some((variant) => variant.includes(compact))
    || (row.initialsVariants || [row.initials || ''])
      .some((variant) => variant.startsWith(compact))
  ));
};
