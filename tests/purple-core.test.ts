import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { chooseEdition, editionChoices, editionNote, readingSourceLabel, combineEntries, mergePurpleWeek, purpleBadge, purpleCopyText, purpleHoldings, purpleNoticeText, sortHoldings, sourceIndex, sourceTags, splitPurpleWeeks, type PurpleEntry, type PurpleWeek } from '../src/core/purple.ts';
import { parsePurpleList } from '../src/sources/purple.ts';
import type { LibraryHolding } from '../src/core/types.ts';

const books = parsePurpleList(readFileSync(new URL('./fixtures/purple/recommend-books.json', import.meta.url), 'utf8'));
const H = (libraryId: string, state: LibraryHolding['state'], extra: Partial<LibraryHolding> = {}): LibraryHolding => ({ libraryId, state, ...extra });

describe('퍼플 소장 범위', () => {
  it('안양 전체 + 의왕 글로벌만, 가진 곳만', () => {
    const hs = purpleHoldings([
      H('anyang-manan', 'onLoan', { earliestDue: '2026-12-28', callNos: ['843-D555t'] }),
      H('anyang-seoksu', 'available', { items: [{ bookKey: 'k', regNo: 'r', state: 'available', dueDate: null, callNo: '843-D555t c.2', interloan: true, reserve: false }] }),
      H('anyang-bisan', 'notOwned'),
      H('uiwang-global', 'available', { callNos: ['E 843 D555'] }),
      H('uiwang-naeson', 'available'),
      H('anyang-hogye', 'unknown'),
    ]);
    expect(hs.map((h) => h.libraryId)).toEqual(['anyang-seoksu', 'uiwang-global', 'anyang-manan']);
    expect(hs[0]!.callNos).toEqual(['843-D555t c.2']);
    expect(hs[2]).toMatchObject({ due: '2026-12-28', callNos: ['843-D555t'] });
  });
  it('즐겨찾기(내 순서) 먼저', () => {
    const hs = purpleHoldings([H('anyang-seoksu', 'available'), H('anyang-manan', 'onLoan'), H('uiwang-global', 'available')], ['anyang-manan', 'uiwang-global']);
    expect(hs.map((h) => h.libraryId)).toEqual(['anyang-manan', 'uiwang-global', 'anyang-seoksu']);
    expect(sortHoldings(hs).map((h) => h.libraryId)[2]).toBe('anyang-manan');
  });
});

const entry = (i: number, holdings: PurpleEntry['holdings'], status: PurpleEntry['status'] = 'found'): PurpleEntry => ({ book: books[i]!, match: null, status, holdings });
const avail = (libraryId: string, call: string) => ({ libraryId, state: 'available' as const, due: null, callNos: [call] });

describe('배지·알림', () => {
  it('배지 글', () => {
    expect(purpleBadge(entry(0, [avail('anyang-seoksu', 'a'), avail('anyang-manan', 'b'), avail('uiwang-global', 'c')])).text).toBe('안양 대출가능 2곳 · 의왕 글로벌 대출가능');
    expect(purpleBadge(entry(0, [{ libraryId: 'anyang-manan', state: 'onLoan', due: '2027-01-05', callNos: [] }]))).toEqual({ text: '모두 대출중 · 1/5 반납 예정', tone: 'wait' });
    expect(purpleBadge(entry(0, [])).text).toBe('도서관에 없음');
    expect(purpleBadge(entry(0, [], 'pending')).text).toBe('도서관 확인 중');
  });
  it('알림: N권 중 M권', () => {
    expect(purpleNoticeText([entry(0, [avail('anyang-seoksu', 'a')]), entry(1, [])])).toBe('퍼플 이번 주 추천 2권, 도서관에 1권 있어요');
  });
});

describe('이번 주 퍼플 도서 복사', () => {
  const entries = [
    entry(0, [avail('uiwang-global', '843-D555t'), avail('anyang-manan', '843-디57ㅌ')]),
    entry(1, [avail('uiwang-global', 'E 813 L798f'), { libraryId: 'anyang-seoksu', state: 'onLoan', due: '2026-12-28', callNos: ['813-L798f'] }]),
    entry(2, []),
    entry(3, [], 'error'),
  ];
  it('도서관별로 묶고 책 많은 순, 없는 책은 끝에', () => {
    expect(purpleCopyText('2026-12-14', entries)).toBe(
      [
        '퍼플 12/14 주 추천 4권',
        '',
        '의왕 글로벌도서관',
        ' - Frog and Toad Are Friends, E 813 L798f',
        ' - The Tale of Despereaux, 843-D555t',
        '',
        '만안도서관',
        ' - The Tale of Despereaux, 843-디57ㅌ',
        '',
        '석수도서관',
        ' - Frog and Toad Are Friends, 813-L798f (대출중, ~12/28)',
        '',
        '도서관에 없음',
        ' - National Geographic Readers: Sharks',
        '',
        '확인 못 함',
        ' - Magic Tree House',
      ].join('\n'),
    );
  });
  it('즐겨찾기 도서관이 먼저 (내 순서)', () => {
    const t = purpleCopyText('2026-12-14', entries, ['anyang-seoksu', 'anyang-manan']);
    const libs = t.split('\n\n').slice(1).map((b) => b.split('\n')[0]);
    expect(libs).toEqual(['석수도서관', '만안도서관', '의왕 글로벌도서관', '도서관에 없음', '확인 못 함']);
  });
  it('아이디·학생 이름 같은 값은 없다 (책·도서관만)', () => {
    expect(purpleCopyText('2026-12-14', entries)).not.toMatch(/첫째|purple|kplbn|FAKE/i);
  });
});

describe('주 묶음', () => {
  const w = (accountId: string, week: string, n = 1): PurpleWeek => ({ accountId, week, fetchedAt: `${week}T02:00:00Z`, entries: books.slice(0, n).map((b) => ({ book: b, match: null, status: 'found', holdings: [] })) });
  it('같은 주는 바꾸고 계정마다 8주까지', () => {
    let all: PurpleWeek[] = [];
    for (let i = 1; i <= 10; i++) all = mergePurpleWeek(all, w('a', `2026-${String(i).padStart(2, '0')}-05`));
    all = mergePurpleWeek(all, w('a', '2026-10-05', 3));
    expect(all).toHaveLength(8);
    expect(all[0]!.week).toBe('2026-10-05');
    expect(all[0]!.entries).toHaveLength(3);
  });
  it('계정마다 가장 최근이 이번 주, 나머지는 지난 추천 · 이번 주 책은 한 번씩', () => {
    const { current, past } = splitPurpleWeeks([w('a', '2026-12-07'), w('a', '2026-12-14', 2), w('b', '2026-12-14', 3)]);
    expect(current.map((x) => x.accountId)).toEqual(['a', 'b']);
    expect(past.map((x) => x.week)).toEqual(['2026-12-07']);
    expect(combineEntries(current)).toHaveLength(3);
  });
});

describe('출처 태그', () => {
  const weeks: PurpleWeek[] = [{ accountId: 'a', week: '2026-12-14', fetchedAt: '', entries: [{ book: books[0]!, match: { isbn13: '9780000000001', title: 'The tale of Despereaux : being the story of a mouse', authors: [] }, status: 'found', holdings: [] }] }];
  const idx = sourceIndex([{ title: '톰 소여의 모험', source: { kind: 'academy' } }, { title: 'The Tale of Despereaux', source: null }], weeks);
  it('퍼플·MSC·직접 빌림, 여러 개 가능', () => {
    expect(sourceTags(idx, { title: 'The tale of Despereaux : being the story of a mouse' })).toEqual(['퍼플']);
    expect(sourceTags(idx, { title: 'x', isbn13: '9780000000001' })).toEqual(['퍼플']);
    expect(sourceTags(idx, { title: '톰 소여의 모험 (개정판)' })).toEqual(['MSC']);
    expect(sourceTags(idx, { title: '혼모노' })).toEqual(['직접 빌림']);
    const both = sourceIndex([{ title: 'The Tale of Despereaux', source: { kind: 'academy' } }], weeks);
    expect(sourceTags(both, { title: 'The Tale of Despereaux' })).toEqual(['MSC', '퍼플']);
  });
  it('붙여넣기·사진으로 넣은 책은 따로 태그, MSC·퍼플이 먼저', () => {
    const i2 = sourceIndex(
      [
        { title: '혼모노', isbn13: '9790000000001', source: { kind: 'paste' } },
        { title: '콩이의 숲속 도서관', source: { kind: 'photo' } },
        { title: 'The Tale of Despereaux', source: { kind: 'paste' } },
      ],
      weeks,
    );
    expect(sourceTags(i2, { title: '혼모노' })).toEqual(['붙여넣기']);
    expect(sourceTags(i2, { title: '다른 제목', isbn13: '9790000000001' })).toEqual(['붙여넣기']);
    expect(sourceTags(i2, { title: '콩이의 숲속 도서관' })).toEqual(['사진']);
    expect(sourceTags(i2, { title: 'The Tale of Despereaux' })).toEqual(['퍼플']);
    expect(sourceTags(i2, { title: '소년이 온다' })).toEqual(['직접 빌림']);
    // 옛 판 저장 값(paste·photo 칸 없음)도 그대로
    expect(sourceTags({ msc: new Set(), purple: new Set() }, { title: '혼모노' })).toEqual(['직접 빌림']);
  });
  it('읽을 목록 칩 글자', () => {
    expect(['academy', 'purple', 'paste', 'photo', undefined].map(readingSourceLabel)).toEqual(['MSC', '퍼플', '붙여넣기', '사진', '직접']);
  });
});

describe('퍼플 판 고르기', () => {
  const ed = (isbn13: string, publisher: string, year: string) => ({ isbn13, title: 'The Panda Puzzle', authors: ['Roy, Ron'], publisher, year, thumbnail: null });
  const m = { isbn13: '9780000000042', title: 'The Panda Puzzle', authors: ['Roy, Ron'], alt: ['9780000000059'], editions: [ed('9780000000042', 'Random House', '2004'), ed('9780000000059', 'Stepping Stone', '2002'), ed('9780000000066', 'Scholastic', '1999')] };
  it('판이 둘 이상일 때만 고르기', () => {
    expect(editionChoices(m)).toHaveLength(3);
    expect(editionChoices({ ...m, editions: [m.editions[0]!] })).toEqual([]);
    expect(editionChoices(null)).toEqual([]);
    expect(editionNote(m)).toBe('판 3개');
  });
  it('이 판만: 다른 판은 안 본다', () => {
    const one = chooseEdition(m, '9780000000059', 'one');
    expect(one).toMatchObject({ isbn13: '9780000000059', edition: 'one' });
    expect(one.alt).toBeUndefined();
    expect(one.editions).toHaveLength(3);
    expect(editionNote(one)).toBe('고른 판 Stepping Stone 2002');
  });
  it('판 상관없음: 모든 판을 합쳐 본다', () => {
    const any = chooseEdition(m, '9780000000042', 'any');
    expect(any.alt).toEqual(['9780000000059', '9780000000066']);
    expect(editionNote(any)).toBe('모든 판 3개 합쳐 봐요');
  });
});
