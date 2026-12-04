import { buildSearchIndex, filterStudents } from './pinyinSearch';

const students = [
  { id: '1', name: '张伟', username: 'zhangwei' },
  { id: '2', name: '李娜', username: 'lina' },
  { id: '3', name: '欧阳夏丹', username: 'oyxd' },
];

const indexed = buildSearchIndex(students);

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
