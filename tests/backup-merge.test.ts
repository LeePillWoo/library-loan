// 백업 합치기: 같은 시리즈 다른 권이 빠지지 않고, 확실히 같은 책만 한 번, 두 번 합쳐도 그대로. 모두 지어낸 값.
import { describe, expect, it } from 'vitest';
import { applyBackup, buildBackup, parseBackup, type BackupData } from '../src/core/backup.ts';
import { findMark, setMark, EMPTY_READS, type ReadMark } from '../src/core/read-tags.ts';
import type { ReadingItem } from '../src/core/schedule.ts';

let n = 0;
const item = (title: string, x: Partial<ReadingItem> = {}): ReadingItem => ({ id: `r${++n}`, title, order: n, ...x });
const data = (reading: ReadingItem[], x: Partial<BackupData> = {}): BackupData => ({ settings: null, reading, records: [], watch: [], ...x });
const file = (d: BackupData) => parseBackup(JSON.stringify(buildBackup(d)));
/** 합치고, 같은 파일을 한 번 더 합쳐도 똑같은지까지 본다 */
function merge(mine: BackupData, theirs: BackupData) {
  const once = applyBackup(mine, file(theirs), 'merge');
  const twice = applyBackup(once.data, file(theirs), 'merge');
  expect(twice.added).toEqual({ reading: 0, records: 0, watch: 0 });
  expect(twice.data).toEqual(once.data);
  expect(new Set(once.data.reading.map((r) => r.id)).size).toBe(once.data.reading.length);
  return once;
}
const titles = (a: ReadingItem, b: ReadingItem) => merge(data([a]), data([b])).data.reading.map((r) => r.title);

describe('읽을 목록 합치기', () => {
  it.each([
    ['Why? : 우주', 'Why? : 바다'],
    ['Why? 우주', 'Why? 바다'],
    ['Why? (우주)', 'Why? (바다)'],
    ['Why?', 'Why? (우주)'],
    ['Why?', 'Why? : 우주'],
    ['만복이네 떡집 1', '만복이네 떡집 2'],
    ['만복이네 떡집', '만복이네 떡집 2'],
  ])('ISBN 없는 %s 와 %s 는 둘 다', (a, b) => {
    expect(titles(item(a), item(b))).toEqual([a, b]);
    expect(merge(data([]), data([item(a), item(b)])).added.reading).toBe(2);
  });

  it('확실히 같은 책은 한 번만', () => {
    expect(titles(item('Why? : 우주'), item('Why? : 우주'))).toHaveLength(1);
    expect(titles(item('만복이네 떡집 1'), item('만복이네떡집. 1'))).toHaveLength(1);
    expect(titles(item('구름빵', { isbn13: '9780000000011' }), item('구름빵 (개정판)', { isbn13: '9780000000011' }))).toHaveLength(1);
    expect(titles(item('구름빵', { authors: ['백희나'] }), item('구름빵', { authors: ['백희나 글'], isbn13: '9780000000011' }))).toHaveLength(1);
    expect(merge(data([]), data([item('구름빵'), item('구름빵')])).added.reading).toBe(1);
  });

  it('확실하지 않으면 둘 다: 저자가 다름, ISBN 이 다르거나 한쪽만 있고 저자를 모름, 같은 ISBN 이 다른 권에 붙음', () => {
    expect(titles(item('우리 집', { authors: ['가나다'] }), item('우리 집', { authors: ['라마바'] }))).toHaveLength(2);
    expect(titles(item('흔한 남매', { isbn13: '9780000000011', authors: ['백난도'] }), item('흔한 남매', { isbn13: '9780000000028', authors: ['백난도'] }))).toHaveLength(2);
    expect(titles(item('흔한 남매'), item('흔한 남매', { isbn13: '9780000000028' }))).toHaveLength(2);
    expect(titles(item('Why? : 우주', { isbn13: '9780000000011' }), item('Why? : 바다', { isbn13: '9780000000011' }))).toHaveLength(2);
  });

  it('같은 항목 번호: 제목을 조금 고친 건 하나, 다른 책으로 바꾼 건 둘 다', () => {
    expect(titles(item('Why? : 우주', { id: 'z' }), item('Why?', { id: 'z' }))).toEqual(['Why? : 우주']);
    expect(titles(item('Why? : 우주', { id: 'z' }), item('Why? : 바다', { id: 'z' }))).toEqual(['Why? : 우주', 'Why? : 바다']);
  });

  it('2주 연속 책은 두 주 항목이 짝지어 같이 온다', () => {
    const two = [item('긴긴밤', { id: 'p1', pair: { part: 1, otherId: 'p2' } }), item('긴긴밤', { id: 'p2', pair: { part: 2, otherId: 'p1' } })];
    expect(merge(data([]), data(two)).data.reading.map((r) => [r.id, r.pair])).toEqual(two.map((r) => [r.id, r.pair]));
    const clash = merge(data([item('다른 이야기', { id: 'p1' })]), data(two)).data.reading;
    expect(clash.map((r) => [r.id, r.pair?.otherId])).toEqual([['p1', undefined], ['p1-b', 'p2'], ['p2', 'p1-b']]);
    expect(merge(data([item('긴긴밤')]), data(two)).data.reading).toHaveLength(1);
  });
});

describe('기록·읽음 체크 합치기', () => {
  const rec = (id: string | undefined, title: string) => ({ ...(id ? { id } : {}), kind: 'loan', title, libraryId: 'x', status: 'borrowed', requestedAt: '2026-12-01' }) as unknown as BackupData['records'][number];
  it('직접 적은 기록은 권마다 모두, 번호가 없는 옛 기록도 빠지지 않는다', () => {
    const r = merge(data([], { records: [rec('k1', 'Why? : 우주')] }), data([], { records: [rec('k1', 'Why? : 우주'), rec('k2', 'Why? : 바다'), rec(undefined, '떡집 1'), rec(undefined, '떡집 2')] }));
    expect(r.data.records.map((x) => x.title)).toEqual(['Why? : 우주', 'Why? : 바다', '떡집 1', '떡집 2']);
  });

  const now = '2026-12-24T03:00:00.000Z';
  const old = (title: string, isbn13: string | null, tag: string): ReadMark => ({ key: title.split(/ ?[:(]/)[0]!.toLowerCase().replace(/[^a-z가-힣0-9]/g, ''), title, isbn13, read: true, readAt: '2026-10-01', tags: [tag], updatedAt: '' });
  const marks = (a: ReadMark[], b: ReadMark[]) => merge(data([], { reads: { marks: a, tags: [] } }), data([], { reads: { marks: b, tags: [] } })).data.reads!;
  it('새 체크: 권마다 따로, 같은 권은 태그를 합친다', () => {
    const a = setMark(EMPTY_READS, { title: 'Why? : 우주' }, { read: true, tags: ['첫째'] }, now);
    let b = setMark(EMPTY_READS, { title: 'Why? : 우주' }, { read: true, tags: ['둘째'] }, now);
    b = setMark(b, { title: 'Why? : 바다' }, { read: true, tags: ['둘째'] }, now);
    const r = marks(a.marks, b.marks);
    expect(r.marks).toHaveLength(2);
    expect(findMark(r, { title: 'Why? : 우주' })!.tags).toEqual(['첫째', '둘째']);
    expect(findMark(r, { title: 'Why? : 바다' })!.tags).toEqual(['둘째']);
    expect(r.tags.sort()).toEqual(['둘째', '첫째']);
  });
  it('옛 체크: 다른 권일 수 있으면 둘 다 남기고, 같은 책은 하나로', () => {
    expect(marks([old('Why?', '9780000000011', '첫째')], [old('Why?', '9780000000028', '둘째')]).marks).toHaveLength(2);
    expect(marks([old('Why?', null, '첫째')], [old('Why? (우주)', null, '둘째')]).marks).toHaveLength(2);
    // 어느 권인지 모르는 체크가 ISBN 을 얻어 다른 권에서 사라지지 않는다
    const wide = marks([old('Why?', null, '첫째')], [old('Why?', '9780000000011', '둘째')]);
    expect(findMark(wide, { title: 'Why? : 바다', isbn13: '9780000000028' })?.tags).toEqual(['첫째']);
    const one = marks([old('마당을 나온 암탉', null, '첫째')], [old('마당을 나온 암탉', '9780000000011', '둘째')]);
    expect(one.marks).toHaveLength(1);
    expect(one.marks[0]!.tags).toEqual(['첫째', '둘째']);
  });
});
