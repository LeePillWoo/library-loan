import { describe, expect, it } from 'vitest';
import { dayText, dueText, filterHistory, historyState, historySummary, mergeLoanHistory, sortHistory, suspensionText, type HistoryEntry } from '../src/core/history.ts';
import type { MyLibraryStatus } from '../src/core/account.ts';
import { MemoryStore, Repo } from '../web/src/storage.ts';

// 가짜 계정·책 (실제 계정 정보 아님)
const st = (loans: Array<{ title: string; loanDate: string; dueDate: string; library?: string }>, extra: Partial<MyLibraryStatus> = {}): MyLibraryStatus => ({
  fetchedAt: '2026-12-01T09:00:00Z',
  loans: loans.map((l) => ({ title: l.title, library: l.library ?? '평촌도서관', loanDate: l.loanDate, dueDate: l.dueDate, overdueDays: 0, status: null })),
  interloans: [],
  reservations: [],
  suspendedUntil: null,
  notes: [],
  ...extra,
});
const A = { id: 'a', site: 'anyang' as const };
const U = { id: 'u', site: 'uiwang' as const };

describe('대출 이력 쌓기', () => {
  it('기존 태그와 서지 정보는 반납하고 읽을 목록에서 지워도 남는다', () => {
    const store = new MemoryStore();
    const repo = new Repo(store);
    const title = '가짜 책';
    store.set('read-marks', [{ title, key: '가짜책', read: true, tags: ['첫째'] }]);
    store.set('read-tags', ['첫째']);
    const info = { authors: ['가짜 저자'], isbn13: '0000000000000', cover: '/sample.png' };
    repo.saveReadingList([{ id: 'book', title, order: 0, ...info }]);
    repo.saveAccounts([{ id: 'a', nickname: '가족' }]);
    const loan = { title, loanDate: '2026-12-01', dueDate: '2026-12-15' };
    repo.updateAccount('a', { status: st([loan, loan]) });
    repo.saveReadingList([]);
    repo.updateAccount('a', { status: st([]) });
    const reopened = new Repo(store);
    expect(reopened.loanHistory()).toHaveLength(1);
    expect(reopened.loanHistory()[0]).toMatchObject({ ...info, returnedAt: expect.any(String) });
    expect(reopened.reads().marks[0]).toMatchObject({ read: true, tags: ['첫째'] });
  });
  it('새 대출은 넣고, 다음에 목록에서 빠지면 반납으로 본다', () => {
    let h = mergeLoanHistory([], A, st([{ title: '책 하나', loanDate: '2026-12-01', dueDate: '2026-12-15' }, { title: '책 둘', loanDate: '2026-12-01', dueDate: '2026-12-15' }]), '2026-12-01');
    expect(h).toHaveLength(2);
    h = mergeLoanHistory(h, A, st([{ title: '책 하나', loanDate: '2026-12-01', dueDate: '2026-12-22' }]), '2026-12-10');
    expect(h.find((e) => e.title === '책 둘')!.returnedAt).toBe('2026-12-10');
    // 연장으로 바뀐 반납예정일
    expect(h.find((e) => e.title === '책 하나')).toMatchObject({ dueDate: '2026-12-22', returnedAt: null });
  });
  it('다른 계정 책은 건드리지 않고, 대출 목록을 못 읽었으면 반납 처리하지 않는다', () => {
    let h = mergeLoanHistory([], A, st([{ title: '책 하나', loanDate: '2026-12-01', dueDate: '2026-12-15' }]), '2026-12-01');
    h = mergeLoanHistory(h, U, st([]), '2026-12-02');
    expect(h[0]!.returnedAt).toBeNull();
    h = mergeLoanHistory(h, A, st([], { unreadable: ['loans'] }), '2026-12-03');
    expect(h[0]!.returnedAt).toBeNull();
  });
  describe('같은 날 빌린 시리즈', () => {
    const day = { loanDate: '2026-12-01', dueDate: '2026-12-15' };
    const sea = { title: 'Why? : 바다', ...day };
    const space = { title: 'Why? : 우주', ...day };
    const withNo = (rows: Array<{ title: string; loanDate: string; dueDate: string; regNo: string }>): MyLibraryStatus => {
      const s = st(rows);
      return { ...s, loans: s.loans.map((l, i) => ({ ...l, regNo: rows[i]!.regNo })) };
    };
    it('서로 덮어쓰지 않고, 한 권만 반납하면 그 권만 반납', () => {
      let h = mergeLoanHistory([], A, st([sea, space]), '2026-12-01');
      expect(h.map((x) => x.title)).toEqual([sea.title, space.title]);
      expect(new Set(h.map((x) => x.id)).size).toBe(2);
      // 순서가 바뀌어도 같은 기록
      h = mergeLoanHistory(h, A, st([space, sea]), '2026-12-02');
      expect(h).toHaveLength(2);
      h = mergeLoanHistory(h, A, st([space]), '2026-12-10');
      expect(h.find((x) => x.title === sea.title)!.returnedAt).toBe('2026-12-10');
      expect(h.find((x) => x.title === space.title)!.returnedAt).toBeNull();
    });
    it('제목이 똑같은 권은 등록번호로 가른다', () => {
      const one = { title: '가짜 시리즈 (1)', ...day, regNo: 'EM1' };
      const two = { title: '가짜 시리즈 (1)', ...day, regNo: 'EM2' };
      let h = mergeLoanHistory([], A, withNo([one, two]), '2026-12-01');
      expect(h.map((x) => x.regNo)).toEqual(['EM1', 'EM2']);
      h = mergeLoanHistory(h, A, withNo([two]), '2026-12-05');
      expect(h.map((x) => x.returnedAt)).toEqual(['2026-12-05', null]);
    });
    it('예전 판이 쌓은 기록(id)은 그대로 쓰고 빠졌던 권만 더한다', () => {
      const old = mergeLoanHistory([], A, st([space]), '2026-12-01');
      expect(old[0]!.id).toBe('a|why|2026-12-01');
      const h = mergeLoanHistory(old, A, st([sea, space]), '2026-12-02');
      expect(h[0]).toMatchObject({ id: old[0]!.id, title: space.title });
      expect(h.map((x) => x.title)).toEqual([space.title, sea.title]);
    });
    it('한 권뿐이면 제목 표기가 달라져도 새 줄을 만들지 않는다', () => {
      const h = mergeLoanHistory(mergeLoanHistory([], A, st([{ title: '책 하나', ...day }]), '2026-12-01'), A, st([{ title: '책 하나 / 가짜 저자', ...day }]), '2026-12-02');
      expect(h).toHaveLength(1);
    });
    it('계정을 합친 뒤에도 빌리는 중인 책이 반납으로 바뀌거나 두 줄이 되지 않는다', () => {
      const merged = mergeLoanHistory([], { id: 'dup', site: 'anyang' }, st([sea]), '2026-12-01').map((x) => ({ ...x, accountId: 'a' }));
      const h = mergeLoanHistory(merged, A, st([sea]), '2026-12-02');
      expect(h).toHaveLength(1);
      expect(h[0]!.returnedAt).toBeNull();
    });
  });
  it('같은 책을 다시 빌리면 새 줄', () => {
    let h = mergeLoanHistory([], A, st([{ title: '책 하나', loanDate: '2026-11-01', dueDate: '2026-11-15' }]), '2026-11-01');
    h = mergeLoanHistory(h, A, st([]), '2026-11-14');
    h = mergeLoanHistory(h, A, st([{ title: '책 하나', loanDate: '2026-12-01', dueDate: '2026-12-15' }]), '2026-12-01');
    expect(h).toHaveLength(2);
  });
  it('계정 상태를 저장하면 저장소에 이력이 쌓인다', () => {
    const repo = new Repo(new MemoryStore());
    repo.saveAccounts([{ id: 'a', nickname: '첫째' }]);
    repo.updateAccount('a', { status: st([{ title: '책 하나', loanDate: '2026-12-01', dueDate: '2026-12-15' }]) });
    expect(repo.loanHistory()).toHaveLength(1);
    repo.forgetLoanHistory('a');
    expect(repo.loanHistory()).toHaveLength(0);
  });
});

const e = (p: Partial<HistoryEntry>): HistoryEntry => ({ id: p.title ?? 'x', accountId: 'a', site: 'anyang', title: 'x', library: null, loanDate: null, dueDate: null, seenAt: '2026-12-01', ...p });

describe('반납예정일·연체', () => {
  const today = '2026-12-19';
  it('상태와 글', () => {
    expect(dueText(e({ dueDate: '2026-12-22' }), today)).toBe('반납 D-3');
    expect(dueText(e({ dueDate: today }), today)).toBe('오늘 반납');
    expect(historyState(e({ dueDate: '2026-12-17' }), today)).toBe('overdue');
    expect(dueText(e({ dueDate: '2026-12-17' }), today)).toBe('연체 2일');
    expect(dueText(e({ returnedAt: '2026-12-10', dueDate: '2026-12-01' }), today)).toBe('12/10 반납 확인');
  });
  it('요약: 다음 반납일은 연체가 아닌 빌리는 중 책 중 가장 이른 날', () => {
    const s = historySummary([e({ title: '1', dueDate: '2026-12-25' }), e({ title: '2', dueDate: '2026-12-21' }), e({ title: '3', dueDate: '2026-12-01' }), e({ title: '4', returnedAt: '2026-12-02' })], today);
    expect(s).toEqual({ open: 3, overdue: 1, returned: 1, nextDue: '2026-12-21' });
  });
});

describe('정렬·필터', () => {
  const today = '2026-12-19';
  const list = [
    e({ id: '1', title: '나무', accountId: 'b', library: '석수도서관', loanDate: '2026-12-10', dueDate: '2026-12-24' }),
    e({ id: '2', title: '가방', accountId: 'a', site: 'uiwang', library: '내손도서관', loanDate: '2026-12-01', dueDate: '2026-12-15' }),
    e({ id: '3', title: '다리', accountId: 'a', library: '평촌도서관', loanDate: '2026-11-01', dueDate: '2026-11-15', returnedAt: '2026-11-14' }),
  ];
  const names: Record<string, string> = { a: '엄마', b: '첫째' };
  it('연체가 맨 위, 그다음 정렬 기준', () => {
    expect(sortHistory(list, 'date', today).map((x) => x.id)).toEqual(['2', '1', '3']);
    expect(sortHistory(list, 'title', today).map((x) => x.id)).toEqual(['2', '1', '3']);
    expect(sortHistory(list, 'account', today, (id) => names[id]!).map((x) => x.id)).toEqual(['2', '3', '1']);
    expect(sortHistory(list, 'library', today).map((x) => x.id)).toEqual(['2', '1', '3']);
  });
  it('계정·도서관(시)·상태·제목으로 거르기', () => {
    expect(filterHistory(list, { accountId: 'a' }, today).map((x) => x.id)).toEqual(['2', '3']);
    expect(filterHistory(list, { site: 'uiwang' }, today).map((x) => x.id)).toEqual(['2']);
    expect(filterHistory(list, { state: 'open' }, today).map((x) => x.id)).toEqual(['1', '2']);
    expect(filterHistory(list, { state: 'overdue' }, today).map((x) => x.id)).toEqual(['2']);
    expect(filterHistory(list, { state: 'returned' }, today).map((x) => x.id)).toEqual(['3']);
    expect(filterHistory(list, { q: '나 무' }, today).map((x) => x.id)).toEqual(['1']);
    expect(filterHistory(list, { q: '평촌' }, today).map((x) => x.id)).toEqual(['3']);
  });
});

describe('이력 날짜', () => {
  it('지난해 날짜는 연도까지, 올해와 앞으로의 날짜는 월/일만', () => {
    expect(dayText('2026-12-28', '2027-01-02')).toBe('2026/12/28');
    expect(dayText('2026-12-28', '2026-12-31')).toBe('12/28');
    expect(dayText('2027-01-07', '2026-12-31')).toBe('1/7');
    const e = { id: 'h', accountId: 'a', site: 'anyang' as const, title: '책', library: null, loanDate: null, dueDate: null, returnedAt: '2026-12-28', seenAt: '2026-12-20' };
    expect(dueText(e, '2027-01-02')).toBe('2026/12/28 반납 확인');
  });
});

describe('정지 기간', () => {
  it('계정 화면에 나왔고 아직 안 지났을 때만', () => {
    expect(suspensionText(null, '2026-12-19')).toBeNull();
    expect(suspensionText(st([]), '2026-12-19')).toBeNull();
    expect(suspensionText(st([], { suspendedUntil: '2026-12-10' }), '2026-12-19')).toBeNull();
    expect(suspensionText(st([], { suspendedUntil: '2026-12-28' }), '2026-12-19')).toBe('대출 정지 12/28까지');
  });
});

describe('홈페이지 대출이력으로 처음 채우기', () => {
  it('머리글 이름으로 읽고(반납일·반납예정일 구분), 이미 있는 책은 건드리지 않는다', async () => {
    const { parseLoanHistory } = await import('../src/sources/anyang-mypage.ts');
    const { seedLoanHistory } = await import('../src/core/history.ts');
    // 가짜 화면 (실제 대출이력 화면 구조는 아직 모름)
    const html = `<table><thead><tr><th>번호</th><th>서명</th><th>소장처</th><th>대출일</th><th>반납예정일</th><th>반납일</th></tr></thead><tbody>
      <tr><td>1</td><td>가짜 책 하나</td><td>석수도서관</td><td>2026.10.01</td><td>2026.10.15</td><td>2026.10.12</td></tr>
      <tr><td>2</td><td>가짜 책 둘</td><td>만안도서관</td><td>2026.11.02</td><td>2026.11.16</td><td></td></tr>
      <tr><td colspan="6">조회된 자료가 없습니다</td></tr></tbody></table>`;
    const past = parseLoanHistory(html);
    expect(past).toEqual([
      { title: '가짜 책 하나', library: '석수도서관', loanDate: '2026-10-01', returnDate: '2026-10-12', dueDate: '2026-10-15' },
      { title: '가짜 책 둘', library: '만안도서관', loanDate: '2026-11-02', returnDate: null, dueDate: '2026-11-16' },
    ]);
    const acc = { id: 'a1', site: 'anyang' as const };
    const seeded = seedLoanHistory([], acc, past, '2026-12-19');
    expect(seeded.map((e) => e.returnedAt)).toEqual(['2026-10-12', '2026-12-19']);
    expect(seedLoanHistory(seeded, acc, [{ ...past[1]!, returnDate: '2026-11-14' }], '2026-12-20')[1]?.returnedAt).toBe('2026-11-14');
    expect(seedLoanHistory(seeded, acc, past, '2026-12-19')).toBe(seeded);
  });
});
