import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { chunkRows, purpleCard, purplePrintDoc, purplePrintTitle } from '../src/core/print-books.ts';
import type { PurpleEntry } from '../src/core/purple.ts';
import { parsePurpleList } from '../src/sources/purple.ts';

// 가짜 퍼플 응답 (실제 계정 값 아님)
const books = parsePurpleList(readFileSync(new URL('./fixtures/purple/recommend-books.json', import.meta.url), 'utf8'));
const entry = (i: number, holdings: PurpleEntry['holdings'], status: PurpleEntry['status'] = 'found'): PurpleEntry => ({ book: books[i]!, match: null, status, holdings });
const avail = (libraryId: string, call: string) => ({ libraryId, state: 'available' as const, due: null, callNos: [call] });

describe('퍼플 인쇄', () => {
  it('제목: 퍼플 추천 도서 · M/D 주 (가져온 날 M/D)', () => {
    expect(purplePrintTitle('2026-12-14', '2026-12-15T02:00:00.000Z')).toBe('퍼플 추천 도서 · 12/14 주 (가져온 날 12/15)');
    // 한국 시간으로 날짜를 센다 (UTC 15시 = 다음 날 0시)
    expect(purplePrintTitle('2026-12-14', '2026-12-15T15:30:00.000Z')).toBe('퍼플 추천 도서 · 12/14 주 (가져온 날 12/16)');
    expect(purplePrintTitle('2026-12-14')).toBe('퍼플 추천 도서 · 12/14 주');
  });

  it('카드: 칩(WC 포함)·도서관·청구기호, 화면 순서 그대로', () => {
    const doc = purplePrintDoc('2026-12-14', [{ label: '12/14 주 추천 3권', entries: [
      entry(2, []),
      entry(0, [avail('uiwang-global', '843-D555t'), { libraryId: 'anyang-manan', state: 'onLoan', due: '2026-12-28', callNos: ['843-디57ㅌ'] }]),
      entry(1, [], 'error'),
    ] }], { myIds: ['anyang-manan'] });
    expect(doc.subtitle).toBe('3권 · 도서관에 1권 · 안양 모든 도서관 + 의왕 글로벌');
    // 묶음이 하나면 머리글 없이
    expect(doc.groups).toHaveLength(1);
    expect(doc.groups[0]!.label).toBeNull();
    const cards = doc.groups[0]!.cards;
    expect(cards.map((c) => c.note)).toEqual(['도서관에 없음', null, '도서관 확인 못 함']);
    expect(cards[1]!.chips).toEqual(['단계', 'F', 'Fantasy', 'AR 4.7', 'Lexile 670L', 'WC 32,375']);
    // 즐겨찾기 먼저
    expect(cards[1]!.lines).toEqual([
      { name: expect.stringContaining('만안'), text: '대출중 · 12/28 반납 예정 · 843-디57ㅌ', tone: 'busy' },
      { name: expect.stringContaining('글로벌'), text: '대출가능 · 843-D555t', tone: 'ok' },
    ]);
  });

  it('도서관이 많으면 외 N곳', () => {
    const ids = ['anyang-manan', 'anyang-seoksu', 'anyang-bisan', 'anyang-hogye', 'anyang-gwanyang', 'anyang-beolmal', 'uiwang-global'];
    const c = purpleCard(entry(0, ids.map((id) => avail(id, 'x'))));
    expect(c.lines).toHaveLength(5);
    expect(c.more).toBe(2);
  });

  it('여러 묶음(계정)이면 화면 머리글 그대로, 빈 묶음은 뺀다', () => {
    const doc = purplePrintDoc('2026-12-14', [{ label: 'A', entries: [entry(0, [])] }, { label: 'B', entries: [entry(1, [])] }, { label: 'C', entries: [] }]);
    expect(doc.groups.map((g) => g.label)).toEqual(['A', 'B']);
  });

  it('개인 정보 없음', () => {
    const doc = purplePrintDoc('2026-12-14', [{ label: null, entries: [entry(0, [avail('anyang-manan', 'a')])] }]);
    expect(JSON.stringify(doc)).not.toMatch(/kplbn|FAKE|첫째/);
  });

  it('줄 나누기', () => {
    expect(chunkRows([1, 2, 3, 4, 5], 3)).toEqual([[1, 2, 3], [4, 5]]);
  });
});
