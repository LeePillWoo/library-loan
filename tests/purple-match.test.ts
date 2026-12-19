import { describe, expect, it } from 'vitest';
import { mergePurpleHoldings, pickPurple, pnorm, purpleQueries, titleScore, uiwangQuery } from '../src/core/purple-match.ts';
import { searchQuery } from '../src/core/batch.ts';
import { uiwangCandidates } from '../src/sources/uiwang.ts';
import type { BookCandidate } from '../src/core/types.ts';

// 도서관 목록 표기를 흉내 낸 후보 (ISBN 은 가짜)
const c = (title: string, author: string, isbn13: string | null, year = '2010'): BookCandidate => ({ title, authors: [author], publisher: null, isbn13, isbn10: null, thumbnail: null, year });

describe('제목 맞추기', () => {
  it('대소문자·문장부호·앞 관사 무시', () => {
    expect(pnorm('( THE ) PANDA PUZZLE')).toBe('pandapuzzle');
    expect(pnorm("Three Cheers for ... Who ?")).toBe(pnorm('Three Cheers for...Who?'));
    expect(titleScore('The Tale of Despereaux', '( THE TALE OF ) DESPEREAUX')).toBe(100);
    expect(titleScore('Ms. LaGrange Is Strange!', 'MS. LAGRANGE IS STRANGE!')).toBe(100);
  });
  it('시리즈 권호가 앞에 붙은 제목·끝에 붙은 권호', () => {
    expect(titleScore('Write On!', 'Katie Kazoo, switcheroo. 17, Write on!')).toBe(100);
    expect(titleScore('Junie B. Jones and the Stupid Smelly Bus', 'JUNIE B. JONES AND THE STUPID SMELLY Bus. 1')).toBe(100);
    expect(titleScore('Cam Jansen and the Mystery of the Stolen Diamonds', '(The)mystery of the stolen diamonds')).toBe(90);
  });
  it('부제만 다르면 거의 같음, 같은 시리즈 다른 책은 낮게', () => {
    expect(titleScore('Flat Stanley: His Original Adventure!', 'Flat Stanley')).toBe(95);
    expect(titleScore('Nate the Great', 'Nate the great and the lost list')).toBeLessThan(80);
  });
});

describe('퍼플 책 고르기', () => {
  const krulik = 'by Nancy Krulik;, illustrated by John & Wendy';
  it('Write On!: 10자리 ISBN 자료도 후보 (저자 성으로 확인)', () => {
    const p = pickPurple({ title: 'Write On!', surname: 'Krulik' }, [c('Write on!', krulik, '9780000000011', '2005'), c('Is lion sick?', 'by Gina Nuttall', '9780000000028'), c('Write on, Carlos!', 'Stuart J. Murphy', '9780000000035')]);
    expect(p.pick?.title).toBe('Write on!');
  });
  it('시리즈 제목만 있어도 찾는다', () => {
    const p = pickPurple({ title: 'Write On!', surname: 'Krulik' }, [c('Katie Kazoo, switcheroo. 17, Write on!', krulik, '9780000000011')]);
    expect(p.pick?.isbn13).toBe('9780000000011');
  });
  it('같은 책 여러 ISBN 이면 나머지는 alt 로 (최대 2)', () => {
    const p = pickPurple({ title: 'The Panda Puzzle', surname: 'Roy' }, [c('( THE ) PANDA PUZZLE', 'by Ron Roy', '9780000000042', '2004'), c('(The)panda puzzle', 'by Ron Roy;, illustrated', '9780000000059', '2002'), c('(The) puzzle of the missing panda', 'by Elizabeth Singer Hunt', '9780000000066')]);
    expect(p.pick?.isbn13).toBe('9780000000042');
    expect(p.alt).toEqual(['9780000000059']);
  });
  it('확실한 후보가 둘 이상이면 판 목록 (판 고르기)', () => {
    const p = pickPurple({ title: 'The Panda Puzzle', surname: 'Roy' }, [c('( THE ) PANDA PUZZLE', 'by Ron Roy', '9780000000042', '2004'), c('(The)panda puzzle', 'by Ron Roy;, illustrated', '9780000000059', '2002'), c('(The) puzzle of the missing panda', 'by Elizabeth Singer Hunt', '9780000000066')]);
    expect(p.editions.map((x) => x.isbn13)).toEqual(['9780000000042', '9780000000059']);
    const one = pickPurple({ title: 'Write On!', surname: 'Krulik' }, [c('Write on!', 'by Nancy Krulik', '9780000000011')]);
    expect(one.editions).toHaveLength(1);
  });
  it('저자가 다르거나 번역서·그래픽노블이면 고르지 않고 후보로만', () => {
    const p = pickPurple({ title: 'Mercy Watson to the Rescue', surname: 'DiCamillo' }, [c('Mercy Watson to the rescue', 'by Someone Else', '9780000000073'), c('우리의 영웅 머시', '케이트 디카밀로 글', '9780000000080')]);
    expect(p.pick).toBeNull();
    expect(p.suggestions.map((s) => s.isbn13)).toContain('9780000000073');
    const g = pickPurple({ title: 'Dinosaurs Before Dark', surname: 'Osborne' }, [c('Magic Tree House : The Graphic Novel . 1 , Dinosaurs Before Dark', 'by Mary Pope Osborne', '9780000000097')]);
    expect(g.pick).toBeNull();
  });
  it('같은 시리즈 다른 권은 자동으로 고르지 않는다', () => {
    const p = pickPurple({ title: 'Nate the Great and the Missing Key', surname: 'Sharmat' }, [c('Nate the great and the lost list', 'by Marjorie Weinman Sharmat', '9780000000103')]);
    expect(p.pick).toBeNull();
    expect(p.suggestions).toHaveLength(1);
  });
  it('ISBN 없는 후보는 고를 수 없다', () => {
    expect(pickPurple({ title: 'Write On!', surname: 'Krulik' }, [c('Write on!', krulik, null)]).pick).toBeNull();
  });
});

describe('검색어', () => {
  it('부제 뗀 제목 → 문장부호 뺀 낱말 → 긴 낱말 3개 (많아야 3번)', () => {
    const t = 'Three Cheers for...Who?';
    expect(purpleQueries(t, searchQuery(t))).toEqual(['Three Cheers for...Who?', 'Three Cheers for Who']);
    const cam = 'Cam Jansen and the Mystery of the Stolen Diamonds';
    expect(purpleQueries(cam, searchQuery(cam))).toEqual([cam, 'Jansen Mystery Diamonds']);
    expect(purpleQueries('The Panda Puzzle', 'The Panda Puzzle')).toEqual(['The Panda Puzzle', 'Panda Puzzle']);
  });
  it('의왕 검색어', () => {
    expect(uiwangQuery('Three Cheers for...Who?')).toBe('three cheers for who');
    expect(uiwangQuery('The Tale of Despereaux: Being the Story of a Mouse')).toBe('tale of despereaux');
  });
});

describe('의왕 후보·소장 합치기', () => {
  it('의왕 검색 결과 → 종이책 후보 (같은 ISBN 한 번, 끝의 [level 4] 뗌)', () => {
    const base = { kind: '도서', authors: 'by Nancy Krulik', publisher: 'Grosset', year: '2011', library: '글로벌도서관', room: null, state: 'available' as const, statusText: '대출가능', dueDate: null, reservations: null };
    const r = uiwangCandidates([
      { ...base, title: 'Three Cheers for ... Who ?', isbn13: '9780000000110' },
      { ...base, title: 'Three Cheers for ... Who ? [level 4]', isbn13: '9780000000110', library: '내손도서관' },
      { ...base, title: 'Three cheers (전자책)', kind: '전자자료', isbn13: '9780000000127' },
    ]);
    expect(r.map((x) => x.title)).toEqual(['Three Cheers for ... Who ?']);
  });
  it('도서관별로 더 좋은 상태, 빠른 반납일, 청구기호 모두', () => {
    const m = mergePurpleHoldings(
      [{ libraryId: 'a', state: 'onLoan', due: '2026-12-30', callNos: ['E 813 K'] }, { libraryId: 'b', state: 'onLoan', due: '2026-12-28', callNos: [] }],
      [{ libraryId: 'a', state: 'available', due: null, callNos: ['E 813 K', 'E 813 K c.2'] }, { libraryId: 'b', state: 'onLoan', due: '2026-12-24', callNos: [] }],
    );
    expect(m).toEqual([
      { libraryId: 'a', state: 'available', due: null, callNos: ['E 813 K', 'E 813 K c.2'] },
      { libraryId: 'b', state: 'onLoan', due: '2026-12-24', callNos: [] },
    ]);
  });
});
