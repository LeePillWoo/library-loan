// 읽음 체크를 권별로: 부제·권차가 다르면 따로, 옛 체크는 하나도 잃지 않는다. 모두 지어낸 책 번호.
import { describe, expect, it } from 'vitest';
import { EMPTY_READS, findMark, mergeReads, parseReads, pinOldMarks, renameTag, sameVolume, setMark, syncReadingDone, type BookLike, type ReadStore } from '../src/core/read-tags.ts';
import { extraBook } from '../web/src/bookinfo.ts';
import { readMarker } from '../web/src/read-tags.ts';
import { MemoryStore, Repo } from '../web/src/storage.ts';

const now = '2026-12-24T03:00:00.000Z';
const read = (s: ReadStore, b: BookLike) => !!findMark(s, b)?.read;
const who = (s: ReadStore, b: BookLike) => findMark(s, b)?.tags ?? [];
const on = (b: BookLike, tags: string[] = [], s = EMPTY_READS) => setMark(s, b, { read: true, tags }, now);
const old = (title: string, key: string, isbn13: string | null = null) => ({ key, title, isbn13, read: true, readAt: '2026-10-01', tags: ['첫째'], updatedAt: '2026-10-01T00:00:00Z' });
const space = { title: 'Why? : 우주' };
const sea = { title: 'Why? : 바다' };

describe('새 체크는 그 권에만', () => {
  it.each([
    ['Why? : 우주', 'Why? : 바다'],
    ['Why? 우주', 'Why? 바다'],
    ['Why? (우주)', 'Why? (바다)'],
    ['Why?', 'Why? (우주)'],
    ['(Why?) 우주', '(Why?) 바다'],
    ['만복이네 떡집', '만복이네 떡집 2'],
    ['만복이네 떡집 1', '만복이네 떡집 2'],
    ['만복이네 떡집. 1', '만복이네 떡집. 12'],
    ['만복이네 떡집', '장군이네 떡집'],
  ])('%s ≠ %s', (a, b) => {
    const s = on({ title: a }, ['첫째']);
    expect([read(s, { title: a }), read(s, { title: b })]).toEqual([true, false]);
    const both = on({ title: b }, ['둘째'], s);
    expect([who(both, { title: a }), who(both, { title: b })]).toEqual([['첫째'], ['둘째']]);
    // 한 권을 꺼도 다른 권은 그대로
    const cleared = setMark(both, { title: b }, { read: false, tags: [] }, now);
    expect([read(cleared, { title: a }), read(cleared, { title: b })]).toEqual([true, false]);
    expect(cleared.marks).toHaveLength(1);
  });

  it('같은 ISBN 이 잘못 붙은 다른 권에도 옮겨 가지 않는다', () => {
    const s = on({ ...space, isbn13: '9780000000011' });
    expect(read(s, { ...sea, isbn13: '9780000000011' })).toBe(false);
  });

  it('같은 책을 다시 빌리면(다른 도서관·등록번호, 다른 판) 그대로 보인다', () => {
    const s = on({ title: '만복이네 떡집', authors: ['김리리'], regNo: 'R1', isbn13: '9780000000011' }, ['첫째']);
    expect(read(s, { title: '만복이네 떡집', regNo: 'R2' })).toBe(true);
    expect(read(s, { title: '만복이네떡집', authors: ['김리리 글'], regNo: 'R3', isbn13: '9780000000028' })).toBe(true);
    expect(read(s, { title: '만복이네 떡집', authors: ['다른이'], isbn13: '9780000000035' })).toBe(false);
    const again = setMark(s, { title: '만복이네 떡집', regNo: 'R2' }, { tags: ['첫째', '둘째'] }, now);
    expect(again.marks).toHaveLength(1);
    expect(again.marks[0]!.regNos).toEqual(['R1', 'R2']);
  });

  it('읽을 목록 다 읽음도 그 권만', () => {
    const items = [{ id: '1', ...space, done: false }, { id: '2', ...sea, done: false }];
    expect(syncReadingDone(items, space, true)!.map((i) => i.done)).toEqual([true, false]);
  });
});

describe('옛 체크는 그대로', () => {
  it('어느 권인지 모르면 예전처럼 모두 보이고, 한 권을 꺼도 나머지는 남는다', () => {
    const s: ReadStore = { marks: [old('Why?', 'why')], tags: ['첫째'] };
    expect([read(s, space), read(s, sea), read(s, { title: 'Why?' })]).toEqual([true, true, true]);
    const off = setMark(s, space, { read: false, tags: [] }, now);
    expect([read(off, space), read(off, sea)]).toEqual([false, true]);
    expect(off.marks).toContainEqual(s.marks[0]);
    // 끈 표시는 태그 이름 바꾸기·백업을 거쳐도 남고, 다시 켤 수 있다
    const kept = parseReads(JSON.parse(JSON.stringify(renameTag(off, '첫째', '큰애'))))!;
    expect([read(kept, space), who(kept, sea)]).toEqual([false, ['큰애']]);
    const back = setMark(kept, space, { read: true }, now);
    expect(read(back, space)).toBe(true);
    expect(back.marks).toHaveLength(2);
  });

  it('한 권에 태그를 더하면 그 권에만 더해진다', () => {
    const s = setMark({ marks: [old('Why?', 'why')], tags: [] }, sea, { tags: ['첫째', '둘째'] }, now);
    expect([who(s, sea), who(s, space)]).toEqual([['첫째', '둘째'], ['첫째']]);
    expect(findMark(s, sea)!.readAt).toBe('2026-10-01');
  });

  it('전체 제목이나 ISBN 을 알면 그 권에만', () => {
    const titled: ReadStore = { marks: [old('Why? : 우주', 'why')], tags: [] };
    expect([read(titled, space), read(titled, sea)]).toEqual([true, false]);
    const byIsbn: ReadStore = { marks: [old('Why?', 'why', '9780000000011')], tags: [] };
    expect(read(byIsbn, { ...space, isbn13: '9780000000011' })).toBe(true);
    expect(read(byIsbn, { ...sea, isbn13: '9780000000028' })).toBe(false);
    const pinned = pinOldMarks(byIsbn, [{ ...space, isbn13: '9780000000011' }, sea])!;
    expect([read(pinned, space), read(pinned, sea)]).toEqual([true, false]);
    expect(pinned.marks).toHaveLength(1);
    expect(pinOldMarks(pinned, [{ ...space, isbn13: '9780000000011' }])).toBeNull();
    // 같은 ISBN 이 두 권에 붙어 있으면 정하지 않는다
    expect(pinOldMarks(byIsbn, [{ ...space, isbn13: '9780000000011' }, { ...sea, isbn13: '9780000000011' }])).toBeNull();
  });

  it('업데이트해도 저장된 체크가 하나도 빠지거나 바뀌지 않는다', () => {
    const store = new MemoryStore();
    const marks = [old('Why?', 'why'), old('Why? : 우주', 'why', '9780000000011'), old('만복이네 떡집 2', '만복이네떡집2'), old('구름빵', '구름빵')];
    store.set('read-marks', structuredClone(marks));
    store.set('read-tags', ['첫째']);
    const repo = new Repo(store);
    repo.pinReadMarks();
    expect(repo.reads()).toEqual({ marks, tags: ['첫째'] });
    for (const m of marks) expect(read(repo.reads(), m)).toBe(true);
    expect(read(repo.reads(), { title: '만복이네 떡집 3' })).toBe(false);
  });

  it('백업을 다시 넣어도 늘지 않고, 옛 체크와 새 체크를 모두 살린다', () => {
    const mine = on(space, ['둘째'], { marks: [old('Why?', 'why'), old('구름빵', '구름빵')], tags: [] });
    expect(mergeReads(mine, parseReads(JSON.parse(JSON.stringify(mine)))).marks).toHaveLength(mine.marks.length);
    const m = mergeReads(on({ title: '구름빵' }, ['둘째']), mine);
    expect(mergeReads(m, mine).marks).toHaveLength(m.marks.length);
    expect(who(m, { title: '구름빵' }).sort()).toEqual(['둘째', '첫째']);
    expect(who(m, sea)).toEqual(['첫째']);
    const reversed = mergeReads({ marks: [old('구름빵', '구름빵')], tags: [] }, on({ title: '구름빵' }, ['둘째']));
    expect(who(reversed, { title: '구름빵' }).sort()).toEqual(['둘째', '첫째']);
    // 다른 폰에서 끈 표시가 내 읽음을 끄지 않는다
    const off = setMark({ marks: [old('Why?', 'why')], tags: [] }, space, { read: false, tags: [] }, now);
    expect(read(mergeReads({ marks: [old('Why?', 'why')], tags: [] }, off), space)).toBe(true);
  });
});

describe('화면마다 같은 결과', () => {
  const cand = (title: string, isbn13: string | null) => ({ title, isbn13, authors: ['지은이'], publisher: null, year: null, thumbnail: null }) as never;
  it('상세 화면은 누른 줄과 같게 보이고, 거기서 체크하면 목록에도 그 권만 보인다', () => {
    const row = { ...space, authors: [], isbn13: null, regNo: 'R1' };
    const detail = extraBook(row, cand('Why? 우주 : 초등과학학습만화', '9780000000011'));
    const repo = new Repo(new MemoryStore());
    repo.saveReads(on({ title: '다른 책', isbn13: '9780000000011' }));
    const isOn = (b: BookLike) => readMarker(repo, (x) => String(x))(b).includes('aria-checked="true"');
    expect([isOn(row), isOn(detail)]).toEqual([false, false]);
    repo.saveReads(setMark(repo.reads(), detail, { read: true }, now));
    expect([isOn(row), isOn(detail), isOn(sea)]).toEqual([true, true, false]);
    expect(findMark(repo.reads(), row)).toMatchObject({ title: space.title, isbn13: '9780000000011', regNos: ['R1'] });
  });
  it('부제 없는 도서관 제목은 다른 권에 번지지 않게 적지 않는다', () => {
    const s = on(extraBook({ ...space, authors: [], isbn13: null }, cand('Why?', null)));
    expect([read(s, space), read(s, sea), read(s, { title: 'Why?' })]).toEqual([true, false, false]);
  });
  it('기록 탭 책별 묶음: 권이 다르면 따로, 다시 빌리면 같이', () => {
    expect(sameVolume(space, sea)).toBe(false);
    expect(sameVolume({ title: '만복이네 떡집 1' }, { title: '만복이네 떡집 2' })).toBe(false);
    expect(sameVolume({ title: '만복이네 떡집 1', regNo: 'R1' }, { title: '만복이네 떡집. 1', regNo: 'R2' })).toBe(true);
  });
});
