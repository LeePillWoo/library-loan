import { describe, expect, it } from 'vitest';
import { cleanTag, deleteTag, filterByReader, findMark, mergeReads, mergeTags, parseReads, renameTag, setMark, suggestTags, syncReadingDone, tagCounts, EMPTY_READS } from '../src/core/read-tags.ts';
import { applyBackup, buildBackup, parseBackup, type BackupData } from '../src/core/backup.ts';

const now = '2026-12-19T09:00:00.000Z';
const book = { title: '구름빵 (개정판)', isbn13: null };

describe('읽음 체크·읽은 사람 태그', () => {
  it('읽음·태그를 붙이고 같은 제목·ISBN 이면 같은 책', () => {
    let s = setMark(EMPTY_READS, book, { read: true, tags: ['아들', ' 아들 ', '#딸'] }, now);
    expect(findMark(s, { title: '구름빵' })).toMatchObject({ read: true, readAt: '2026-12-19', tags: ['아들', '딸'] });
    expect(s.tags).toEqual(['아들', '딸']);
    s = setMark(s, { title: '다른 책', isbn13: '9780000000001' }, { read: true }, now);
    expect(findMark(s, { title: '다른 책 : 부제', isbn13: '9780000000001' })?.read).toBe(true);
    // 읽지 않음 + 태그 없음 → 기록 빠짐, 한 번 쓴 태그는 남김
    s = setMark(s, book, { read: false, tags: [] }, now);
    expect(findMark(s, book)).toBeNull();
    expect(s.tags).toEqual(['아들', '딸']);
  });

  it('추천: 많이 쓴 태그 → 가족 이름, 고른 건 빼고 입력 글자로 거름', () => {
    let s = setMark(EMPTY_READS, { title: 'A' }, { read: true, tags: ['딸'] }, now);
    s = setMark(s, { title: 'B' }, { read: true, tags: ['딸', '아들'] }, now);
    expect(suggestTags(s, ['엄마', '아들'], [])).toEqual(['딸', '아들', '엄마']);
    expect(suggestTags(s, ['엄마'], ['딸'])).toEqual(['아들', '엄마']);
    expect(suggestTags(s, ['엄마'], [], '아')).toEqual(['아들']);
  });

  it('태그 관리: 이름 바꾸기·합치기·지우기, 쓰인 책 수', () => {
    let s = setMark(EMPTY_READS, { title: 'A' }, { read: true, tags: ['큰애'] }, now);
    s = setMark(s, { title: 'B' }, { read: false, tags: ['아들', '큰애'] }, now);
    expect(tagCounts(s)).toEqual([{ tag: '큰애', count: 2 }, { tag: '아들', count: 1 }]);
    s = mergeTags(s, ['큰애', '아들'], '아들');
    expect(findMark(s, { title: 'B' })?.tags).toEqual(['아들']);
    s = renameTag(s, '아들', '준이');
    expect(tagCounts(s)).toEqual([{ tag: '준이', count: 2 }]);
    s = deleteTag(s, '준이');
    // 읽음 체크한 A 는 남고, 태그만 있던 B 는 빠짐
    expect(s.marks.map((m) => m.title)).toEqual(['A']);
    expect(cleanTag('  긴   이름,  ')).toBe('긴 이름');
  });

  it('대출 이력 읽은 사람 필터', () => {
    const s = setMark(EMPTY_READS, { title: '책 하나' }, { read: true, tags: ['딸'] }, now);
    const list = [{ title: '책 하나' }, { title: '책 둘' }];
    expect(filterByReader(list, s, '딸')).toEqual([{ title: '책 하나' }]);
    expect(filterByReader(list, s, null)).toHaveLength(2);
  });

  it('읽을 목록 다 읽음과 맞춘다', () => {
    const items = [{ id: '1', title: '구름빵', done: false }, { id: '2', title: '다른 책' }];
    expect(syncReadingDone(items, book, true)?.[0]?.done).toBe(true);
    expect(syncReadingDone(items, book, false)).toBeNull();
  });

  it('백업에 넣고 합치기는 읽음·태그를 모두 살림', () => {
    const mine = setMark(EMPTY_READS, { title: 'A' }, { read: false, tags: ['아들'] }, now);
    const theirs = setMark(EMPTY_READS, { title: 'A' }, { read: true, tags: ['딸'] }, now);
    const data: BackupData = { settings: null, reading: [], records: [], watch: [], reads: theirs };
    const file = parseBackup(JSON.stringify(buildBackup(data)));
    expect(file.reads?.marks[0]).toMatchObject({ title: 'A', read: true, tags: ['딸'] });
    const merged = applyBackup({ settings: null, reading: [], records: [], watch: [], reads: mine }, file, 'merge').data.reads!;
    expect(findMark(merged, { title: 'A' })).toMatchObject({ read: true, tags: ['아들', '딸'] });
    expect(applyBackup({ settings: null, reading: [], records: [], watch: [], reads: mine }, file, 'overwrite').data.reads).toEqual(file.reads);
    // 옛 백업(읽음 없음)은 내 값 유지
    const old = parseBackup(JSON.stringify({ app: 'library-loan', reading: [] }));
    expect(applyBackup({ settings: null, reading: [], records: [], watch: [], reads: mine }, old, 'merge').data.reads).toEqual(mine);
    expect(parseReads({ marks: [{ title: 'x', read: 'yes', tags: [1] }] })).toEqual({ marks: [], tags: [] });
    expect(mergeReads(null, theirs).marks).toHaveLength(1);
  });
});
