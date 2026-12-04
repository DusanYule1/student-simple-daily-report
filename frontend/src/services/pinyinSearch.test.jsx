import { buildSearchIndex, filterStudents } from './pinyinSearch';

const students = [
  { id: '1', name: '张伟', username: 'zhangwei' },
  { id: '2', name: '李娜', username: 'lina' },
  { id: '3', name: '欧阳夏丹', username: 'oyxd' },
];

// 真实看板的行结构：{ student: {...}, activities }
const boardRows = [
  { student: { id: '1', name: '张伟', username: 'zhangwei' }, activities: [] },
  { student: { id: '2', name: '李娜', username: 'lina' }, activities: [] },
  { student: { id: '3', name: '欧阳夏丹', username: 'oyxd' }, activities: [] },
];

const indexed = buildSearchIndex(students);
const indexedRows = buildSearchIndex(boardRows);

describe('pinyinSearch 看板学生搜索', () => {
  test('索引生成全拼和首字母缩写', () => {
    expect(indexed[0].fullPinyin).toBe('zhangwei');
    expect(indexed[0].initials).toBe('zw');
    expect(indexed[2].initials).toBe('oyxd');
  });

  test('空关键词返回全部', () => {
    expect(filterStudents(indexed, '')).toHaveLength(3);
    expect(filterStudents(indexed, '   ')).toHaveLength(3);
  });

  test('汉字包含匹配（原有行为不变）', () => {
    expect(filterStudents(indexed, '张')).toHaveLength(1);
    expect(filterStudents(indexed, '夏丹')).toHaveLength(1);
  });

  test('全拼匹配', () => {
    expect(filterStudents(indexed, 'zhangwei')).toHaveLength(1);
    expect(filterStudents(indexed, 'zhang')).toHaveLength(1);
    expect(filterStudents(indexed, 'WEI')).toHaveLength(1);
    expect(filterStudents(indexed, 'li')).toHaveLength(1); // lina 的全拼包含 li
  });

  test('首字母缩写匹配', () => {
    expect(filterStudents(indexed, 'zw')).toHaveLength(1);
    expect(filterStudents(indexed, 'ln')).toHaveLength(1);
    expect(filterStudents(indexed, 'oyxd')).toHaveLength(1);
  });

  test('无命中返回空', () => {
    expect(filterStudents(indexed, 'zzzz')).toHaveLength(0);
  });

  test('空数据不报错', () => {
    expect(filterStudents(buildSearchIndex(null), 'a')).toEqual([]);
    expect(filterStudents([], 'a')).toEqual([]);
  });
});

// 回归锁：真实看板行结构的搜索必须生效（修复 item.name 取值层级错误的 bug）
describe('pinyinSearch 真实看板行结构', () => {
  test('汉字/全拼/缩写在看板行上都生效', () => {
    expect(filterStudents(indexedRows, '张')).toHaveLength(1);
    expect(filterStudents(indexedRows, 'zhangwei')).toHaveLength(1);
    expect(filterStudents(indexedRows, 'zw')).toHaveLength(1);
    expect(filterStudents(indexedRows, 'lina')).toHaveLength(1);
    expect(filterStudents(indexedRows, 'oyxd')).toHaveLength(1);
    expect(filterStudents(indexedRows, '夏丹')).toHaveLength(1);
  });

  test('看板行的 student 原始对象保持完整（供渲染使用）', () => {
    const row = filterStudents(indexedRows, '张')[0];
    expect(row.student.name).toBe('张伟');
    expect(row.activities).toEqual([]);
  });

  test('无命中返回空', () => {
    expect(filterStudents(indexedRows, 'zzzz')).toHaveLength(0);
  });
});

// 多音字：默认读法与姓氏模式读法都能命中
describe('pinyinSearch 多音字双读法', () => {
  const polyphones = [
    { student: { id: 'z1', name: '曾欣', username: 'zengxin' }, activities: [] },
    { student: { id: 'd1', name: '单涛', username: 'dantao' }, activities: [] },
    { student: { id: 'x1', name: '解雨', username: 'jieyu' }, activities: [] },
    { student: { id: 'c1', name: '查洁', username: 'chajie' }, activities: [] },
    { student: { id: 'o1', name: '区明', username: 'quming' }, activities: [] },
    { student: { id: 'q1', name: '仇平', username: 'chouping' }, activities: [] },
    { student: { id: 'l1', name: '李乐', username: 'lile' }, activities: [] },
  ];
  const indexedPoly = buildSearchIndex(polyphones);

  test('姓氏特殊读法可以搜到', () => {
    // 曾=zēng（默认 céng）、单=shàn（默认 dān）、解=xiè、查=zhā、区=ōu、仇=qiú
    expect(filterStudents(indexedPoly, 'zeng')).toHaveLength(1);
    expect(filterStudents(indexedPoly, 'shan')).toHaveLength(1);
    expect(filterStudents(indexedPoly, 'xie')).toHaveLength(1);
    expect(filterStudents(indexedPoly, 'zhaj')).toHaveLength(1);
    // 'ou' 也会被 仇平 的 chouping 子串命中（includes 匹配的既有行为），只断包含
    expect(filterStudents(indexedPoly, 'ou').map((row) => row.name))
      .toContain('区明');
    expect(filterStudents(indexedPoly, 'qp')).toHaveLength(1);
  });

  test('默认读法仍然可以搜到（不因为枚举读音而失效）', () => {
    expect(filterStudents(indexedPoly, 'ceng')).toHaveLength(1);
    expect(filterStudents(indexedPoly, 'dan')).toHaveLength(1);
    // 'jie' 同样被 查洁 的 chajie 子串命中，'cha' 被 单涛 的 chantao 变体命中
    expect(filterStudents(indexedPoly, 'jie').map((row) => row.name))
      .toContain('解雨');
    expect(filterStudents(indexedPoly, 'cha').map((row) => row.name))
      .toContain('查洁');
  });

  test('缩写双读法（曾欣 zx/cx 均命中，仇平 qp/cp 均命中）', () => {
    expect(filterStudents(indexedPoly, 'zx')).toHaveLength(1);
    expect(filterStudents(indexedPoly, 'cx')).toHaveLength(1);
    expect(filterStudents(indexedPoly, 'cp')).toHaveLength(1);
  });

  test('名字用字多音兜底（李乐 le/yue 均命中）', () => {
    expect(filterStudents(indexedPoly, 'lile')).toHaveLength(1);
    expect(filterStudents(indexedPoly, 'liy')).toHaveLength(1);
  });

  test('索引包含去重后的读音组合', () => {
    expect(indexedPoly[6].pinyinVariants).toContain('lile');
    expect(indexedPoly[6].pinyinVariants).toContain('liyue');
    expect(indexedPoly[6].initialsVariants).toContain('ll');
    expect(indexedPoly[6].initialsVariants).toContain('ly');
  });
});

// 名字用字的多音同样覆盖：逐字枚举全部读音组合
describe('pinyinSearch 名字多音字', () => {
  const namePoly = [
    { student: { id: 'w1', name: '王重', username: 'wangzhong' }, activities: [] },
    { student: { id: 'b1', name: '张柏', username: 'zhangbai' }, activities: [] },
  ];
  const indexNamePoly = buildSearchIndex(namePoly);

  test('王重的 重 中读/重读均可命中', () => {
    expect(filterStudents(indexNamePoly, 'zhong')).toHaveLength(1);
    expect(filterStudents(indexNamePoly, 'chong')).toHaveLength(1);
    expect(filterStudents(indexNamePoly, 'wc')).toHaveLength(1);
  });

  test('张柏的 柏 bai/bo 均可命中', () => {
    expect(filterStudents(indexNamePoly, 'bai')).toHaveLength(1);
    expect(filterStudents(indexNamePoly, 'bo')).toHaveLength(1);
  });

  test('姓名列和 username 匹配不受影响', () => {
    expect(filterStudents(indexNamePoly, '王重')).toHaveLength(1);
    expect(filterStudents(indexNamePoly, 'zhangbai')).toHaveLength(1);
  });
});
