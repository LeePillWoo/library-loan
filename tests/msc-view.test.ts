import { describe, expect, it } from 'vitest';
import { mscChips, mscPlace, mscPrintDoc, mscText, mscWeeks } from '../src/core/msc-view.ts';
import type { ReadingItem } from '../src/core/schedule.ts';
import type { StageSources } from '../src/core/weekplan.ts';

// 가짜 학생·계정 (이름·책은 예시)
const item = (id: string, title: string, needBy: string, extra: Partial<ReadingItem> = {}): ReadingItem => ({ id, title, needBy, week: null, order: Number(id.slice(1)), source: { kind: 'academy', studentId: 's1' }, ...extra });
const src: StageSources = {
  accounts: [{ id: 'a1', nickname: '엄마', status: { fetchedAt: '2026-12-18', loans: [], interloans: [{ title: 'Frog and Toad', from: '석수도서관', to: '귀인동(꿈드림)작은도서관', requestedAt: '2026-12-15', status: '신청중', active: true }], reservations: [], suspendedUntil: null, notes: [] } }],
  applyLog: [],
  history: [],
};
const today = '2026-12-17'; // 목요일, 이번 주 토요일 12/19
const items: ReadingItem[] = [
  item('r1', 'Frog and Toad', '2026-12-19', { authors: ['Arnold Lobel'] }),
  item('r2', 'Old Class Book', '2026-12-12'),
  item('r3', 'Magic Tree House 1', '2027-01-02'),
  { id: 'r9', title: '직접 담은 책', week: '2026-12-14', order: 9 },
];
const gaps = [{ classDate: '2026-12-26', label: '테스트 주간', reason: '이번 주는 테스트 주간이라 책이 없어요' }];

describe('MSC 탭 책 카드', () => {
  const weeks = mscWeeks(items, [...gaps, ...gaps], src, today, { applyWeekday: 2, leadWeeks: 2 });

  it('이번 주부터 수업 주차 순, 학원 책만, 빈 주 포함(중복 없이)', () => {
    expect(weeks.map((w) => w.label)).toEqual(['12/19(토) 수업', '12/26(토) 수업', '1/2(토) 수업']);
    expect(weeks[0]!.current).toBe(true);
    expect(weeks.flatMap((w) => w.books.map((b) => b.title))).toEqual(['Frog and Toad', 'Magic Tree House 1']);
    expect(weeks[1]!.gaps).toHaveLength(1);
  });

  it('칩: 수업일 · 신청일 · 상태, 받는 곳', () => {
    const b = weeks[0]!.books[0]!;
    expect(mscChips(b)).toEqual(['수업 12/19(토)', '신청 12/15', '신청됨']);
    expect(b.place).toBe('받는 곳 귀인동(꿈드림)작은도서관');
    expect(mscChips(weeks[2]!.books[0]!)).toEqual(['수업 1/2(토)', '신청 12/15', '신청 늦음']);
    expect(mscPlace('없는 책', src.accounts)).toBeNull();
  });

  it('텍스트로 보기', () => {
    expect(mscText(weeks)).toBe(
      [
        'MSC 커리큘럼 12/19 ~ 1/2',
        '12/19(토) Frog and Toad – 신청일 12/15 · 신청됨 · 받는 곳 귀인동(꿈드림)작은도서관',
        '12/26(토) 책 없음 – 이번 주는 테스트 주간이라 책이 없어요',
        '1/2(토) Magic Tree House 1 – 신청일 12/15 · 신청 늦음',
      ].join('\n\n'),
    );
  });

  it('인쇄: 제목에 기간과 확인한 날, 학생 이름·계정 별명 없음', () => {
    const doc = mscPrintDoc(weeks, '2026-12-17T01:00:00.000Z');
    expect(doc.title).toBe('MSC 커리큘럼 · 12/19 ~ 1/2 (확인한 날 12/17)');
    expect(doc.groups.map((g) => g.label)).toEqual(['12/19(토) 수업', '12/26(토) 수업', '1/2(토) 수업']);
    expect(doc.groups[1]!.notes).toEqual(['책 없음 · 이번 주는 테스트 주간이라 책이 없어요']);
    expect(doc.groups[0]!.cards[0]).toMatchObject({ title: 'Frog and Toad', author: 'Arnold Lobel', chips: ['수업 12/19(토)', '신청 12/15', '신청됨'] });
    expect(JSON.stringify(doc) + mscText(weeks)).not.toMatch(/엄마|s1/);
  });

  it('이미 신청한 책은 실제로 신청한 날, 신청하지 않고 직접 빌린 책은 신청일 없이', () => {
    const loan = { title: 'Frog and Toad', library: '석수도서관', loanDate: '2026-12-16', dueDate: '2026-12-30', overdueDays: 0, status: null };
    const text = (log: StageSources['applyLog']) =>
      mscText(mscWeeks([items[0]!], [], { ...src, accounts: [{ ...src.accounts[0]!, status: { ...src.accounts[0]!.status!, interloans: [], loans: [loan] } }], applyLog: log }, today, { applyWeekday: 2, leadWeeks: 2 }));
    const log = (at: string) => ({ accountId: 'a1', title: 'Frog and Toad', at, ok: true, kind: 'interloan' as const });
    expect(text([log('2026-12-10T03:00:00Z')])).toContain('Frog and Toad – 신청일 12/10 · 대출중 · 빌린 곳 석수도서관');
    // 신청한 적이 없거나 반년 전 신청뿐이면 계획한 날을 신청일이라고 하지 않는다
    for (const l of [[], [log('2026-06-10T03:00:00Z')]]) expect(text(l)).toContain('Frog and Toad – 대출중 · 빌린 곳');
  });

  it('책이 없으면 빈 목록', () => {
    expect(mscWeeks([], [], src, today, { applyWeekday: 2 })).toEqual([]);
    expect(mscText([])).toBe('MSC 커리큘럼');
  });
});
