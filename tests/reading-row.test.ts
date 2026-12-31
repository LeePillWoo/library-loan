import { describe, expect, it } from 'vitest';
import { changeReadingWeek, readingRow } from '../web/src/reading-row.ts';
import type { ReadingItem } from '../src/core/schedule.ts';

const item: ReadingItem = { id: 'one', order: 1, title: '책', week: '2027-01-04', needBy: '2027-01-23', authors: ['작가'] };
const ctx = {
  esc: (value: unknown) => String(value).replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
  icon: (name: string) => name,
  today: '2027-01-01',
  needLine: (i: ReadingItem) => '수업 ' + i.needBy,
};

describe('읽을 목록 카드', () => {
  it('선택한 책만 그 주 월요일로 옮기고 수업일과 순서를 보존한다', () => {
    const items = [item, { ...item, id: 'two', order: 2 }, { ...item, id: 'three', order: 3 }];
    const changed = changeReadingWeek(items, new Set(['one', 'three']), '2027-02-04');
    expect(changed.map(i => i.week)).toEqual(['2027-02-01', '2027-01-04', '2027-02-01']);
    expect(changed.map(i => i.needBy)).toEqual(items.map(i => i.needBy));
    expect(changed.map(i => i.order)).toEqual([1, 2, 3]);
    expect(item.week).toBe('2027-01-04');
  });

  it('표지가 없으면 콩이를 표시하고 기본 상태에서는 선택 버튼을 만들지 않는다', () => {
    const row = readingRow(item, ctx);
    expect(row).toContain('class="mascot"');
    expect(row).not.toContain('<img');
    expect(row).not.toContain('aria-pressed');
    for (const label of ['직접', '수업 2027-01-23', '작가', 'data-ri="info"', '책 수정', '책 지우기']) expect(row).toContain(label);
  });

  it('출처와 판 선택을 보존하고 외부 표지·제목을 이스케이프한다', () => {
    const row = readingRow({ ...item, title: '<제목>', cover: 'url" alt="', source: { kind: 'academy', studentId: 's' }, needsChoice: '여러 판' }, ctx);
    expect(row).toContain('MSC');
    expect(row).toContain('data-ri="choose"');
    expect(row).toContain('url&quot; alt=&quot;');
    expect(row).not.toContain('<제목>');
    expect(readingRow({ ...item, source: { kind: 'purple', accountId: 'p' } }, ctx)).toContain('퍼플');
  });
});
