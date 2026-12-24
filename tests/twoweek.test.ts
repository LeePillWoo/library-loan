// 2주 연속 읽는 학원 책: 둘째 주 항목 만들기·신청 규칙 (가짜 책·가짜 계정)
import { describe, expect, it } from 'vitest';
import type { LibraryAccount, MyLibraryStatus } from '../src/core/account.ts';
import { academyBooks, academyWeeks, planAcademyUpdate, removedAcademyItems } from '../src/core/academy.ts';
import { planAutoApply, type AutoBookInput } from '../src/core/autoapply.ts';
import { RULES } from '../src/core/quota.ts';
import type { ReadingItem } from '../src/core/schedule.ts';
import { continueNote, PAIR_GONE_FLAG, secondCopyInfo, secondCopySettled, syncPairs, withoutLibraries } from '../src/core/twoweek.ts';
import type { LibraryHolding } from '../src/core/types.ts';
import { weekPlan } from '../src/core/weekplan.ts';

const T = '2026-12-16';
const empty: MyLibraryStatus = { fetchedAt: '', loans: [], interloans: [], reservations: [], suspendedUntil: null, notes: [] };
const acc = (id: string, status = empty): LibraryAccount => ({ id, nickname: id, sessionState: 'ok', status, autoLogin: true }) as LibraryAccount;
const on = { enabled: true, maxPerRun: 3, whenAllOnLoan: 'defer' as const };
const copy = (state: 'available' | 'onLoan') => ({ bookKey: 'k', regNo: 'EM1', state, dueDate: state === 'onLoan' ? '2026-12-28' : null, callNo: null, interloan: state === 'available', reserve: state === 'onLoan' });
const holding = (libraryId: string, state: 'available' | 'onLoan'): LibraryHolding => ({ libraryId, state, items: [copy(state)], earliestDue: state === 'onLoan' ? '2026-12-28' : null });
const il = (...src: string[]) => ({ kind: 'interloan' as const, sourceLibraryIds: src, pickupId: 'p', message: '' });

let n = 0;
const opt = { newId: () => `new${++n}`, weekOf: (d: string) => `W${d}`, applied: () => false };
const academyItem = (extra: Partial<ReadingItem> = {}): ReadingItem => ({
  id: 'a1',
  title: '가짜 숲 이야기',
  isbn13: '9790000000011',
  order: 0,
  needBy: '2027-01-09',
  classDates: ['2027-01-09', '2027-01-16'],
  week: '2026-12-21',
  source: { kind: 'academy', studentId: 's1' },
  ...extra,
});

describe('둘째 주 항목 (syncPairs)', () => {
  it('(1/2)(2/2) 로 묶인 책 → 둘째 수업 기준 둘째 주 항목을 하나 더', () => {
    const books = academyBooks(
      academyWeeks({
        crcl: [
          { result: { title: '가짜 숲 이야기 (1/2)', classDate: '0109', year: '2027', itemId: '11' } },
          { result: { title: '가짜 숲 이야기 (2/2)', classDate: '0116', year: '2027', itemId: '11' } },
        ],
      }),
    );
    expect(books).toHaveLength(1);
    expect(books[0]!.classDates).toEqual(['2027-01-09', '2027-01-16']);
    const out = syncPairs([academyItem(), { id: 'x', title: '다른 책', order: 1 }], opt)!;
    expect(out.map((i) => i.id)).toEqual(['a1', 'new1', 'x']);
    const second = out[1]!;
    expect(second).toMatchObject({ needBy: '2027-01-16', classDates: ['2027-01-16'], week: 'W2027-01-16', pair: { part: 2, otherId: 'a1' }, isbn13: '9790000000011' });
    expect(out[0]!.pair).toEqual({ part: 1, otherId: 'new1' });
    // 두 번 불러도 그대로
    expect(syncPairs(out, opt)).toBeNull();
  });
  it('사람이 둘째 주 항목을 지우면 다시 만들지 않고, 지운 책(dismissed)으로도 치지 않는다', () => {
    const out = syncPairs([academyItem()], opt)!;
    const without = out.filter((i) => i.pair?.part !== 2);
    expect(syncPairs(without, opt)).toBeNull();
    expect(removedAcademyItems(out, without, 's1')).toEqual([]);
  });
  it('판은 첫 주를 따라가고, 수업일이 바뀌면 신청 전 둘째 주도 따라간다. 한 주로 줄면 표시만', () => {
    const out = syncPairs([academyItem()], opt)!;
    out[0]!.isbn13 = '9790000000028';
    out[0]!.classDates = ['2027-01-09', '2027-01-23'];
    const next = syncPairs(out, opt)!;
    expect(next[1]).toMatchObject({ isbn13: '9790000000028', needBy: '2027-01-23', week: 'W2027-01-23' });
    next[0]!.classDates = ['2027-01-09'];
    expect(syncPairs(next, opt)![1]!.flag).toBe(PAIR_GONE_FLAG);
  });
  it('커리큘럼 반영(날짜 바뀜)은 첫 주 항목만 고친다', () => {
    const out = syncPairs([academyItem()], opt)!;
    const book = { title: '가짜 숲 이야기', author: null, publisher: null, cover: null, amount: null, classDate: '2027-01-16', classDates: ['2027-01-16', '2027-01-23'] };
    const plan = planAcademyUpdate(out, 's1', { added: [], removed: [], replaced: [], moved: [{ book, from: '2027-01-09', to: '2027-01-16' }] }, () => false);
    expect(plan.updates.map((u) => u.id)).toEqual(['a1']);
  });
});

describe('둘째 주 신청 (secondCopyInfo + planAutoApply)', () => {
  const log = [{ title: '가짜 숲 이야기', ok: true, test: false, at: '2026-12-15T10:00:00Z', kind: 'interloan', libraryName: '석수도서관' }];
  it('첫 주 신청 기록 → 그 도서관은 빼고, 2건이면 끝', () => {
    const info = secondCopyInfo({ title: '가짜 숲 이야기', needBy: '2027-01-16' }, [], log, T);
    expect(info).toMatchObject({ first: true, done: false, excludeLibraryIds: ['anyang-seoksu'], classDate: '2027-01-16' });
    expect(secondCopyInfo({ title: '가짜 숲 이야기' }, [], [...log, { ...log[0]!, libraryName: '만안도서관' }], T).done).toBe(true);
    // 오래된 기록(120일 넘음)은 세지 않음
    expect(secondCopyInfo({ title: '가짜 숲 이야기' }, [], [{ ...log[0]!, at: '2026-05-01T00:00:00Z' }], T).first).toBe(false);
  });
  it('내 서재 대출(첫 주 책)의 반납기한을 본다', () => {
    const st: MyLibraryStatus = { ...empty, loans: [{ title: '가짜 숲 이야기', library: '석수도서관', loanDate: null, dueDate: '2027-01-12', overdueDays: 0, status: null }] };
    const info = secondCopyInfo({ title: '가짜 숲 이야기', needBy: '2027-01-16' }, [acc('a', st)], [], T);
    expect(info).toMatchObject({ first: true, firstDue: '2027-01-12', excludeLibraryIds: ['anyang-seoksu'] });
    expect(continueNote(info)).toMatch(/반납기한 1\/12이 둘째 수업\(1\/16\)보다 빨라요/);
    expect(continueNote({ firstDue: '2027-01-20', classDate: '2027-01-16' })).toBe('둘째 주는 첫 주 책을 이어 읽어요 (반납기한 1/20)');
    expect(continueNote({ firstDue: null, classDate: '2027-01-16' })).toMatch(/반납기한을 확인/);
  });

  const a = acc('a');
  const second = (holdings: LibraryHolding[], advice: AutoBookInput['advice'] = il(...holdings.filter((h) => h.state === 'available').map((h) => h.libraryId))): AutoBookInput => ({
    itemId: 'b2',
    title: '가짜 숲 이야기',
    isbn13: '9790000000011',
    advice,
    holdings,
    secondCopy: { first: true, done: false, excludeLibraryIds: ['anyang-seoksu'], firstDue: '2027-01-12', classDate: '2027-01-16' },
  });
  const plan = (books: AutoBookInput[], applyLog: Parameters<typeof planAutoApply>[3] = []) => planAutoApply(books, [{ account: a, status: empty, settings: on }], [a], applyLog, RULES, T);
  const dupLog = [{ accountId: 'a', title: '가짜 숲 이야기', isbn13: '9790000000011', at: '2026-12-15T10:00:00Z', ok: true, kind: 'interloan' as const }];

  it('(a) 첫 주와 다른 안양 도서관에 대출가능 → 그 도서관으로 바로 상호대차 (중복 경고로 막지 않음)', () => {
    const rows = plan([second([holding('anyang-seoksu', 'available'), holding('anyang-manan', 'available')])], dupLog);
    expect(rows[0]!.action).toMatchObject({ kind: 'interloan', libraryId: 'anyang-manan' });
  });
  it('(b) 다른 도서관에 있는데 대출중 → 넘기고 반납 뒤 다시 확인 (예약 안 씀)', () => {
    const rows = planAutoApply([second([holding('anyang-seoksu', 'available'), holding('anyang-manan', 'onLoan')])], [{ account: a, status: empty, settings: { ...on, whenAllOnLoan: 'reserve' } }], [a], dupLog, RULES, T);
    expect(rows[0]!.action).toEqual({ kind: 'defer', due: '2026-12-28' });
  });
  it('(c) 첫 주 도서관에만 있음 → 이어 읽기 안내 + 반납기한 경고', () => {
    const rows = plan([second([holding('anyang-seoksu', 'available'), holding('uiwang-global', 'available')])], dupLog);
    expect(rows[0]!.action.kind).toBe('skip');
    expect((rows[0]!.action as { reason: string }).reason).toMatch(/^둘째 주는 첫 주 책을 이어 읽어요 · 반납기한 1\/12/);
  });
  it('둘째 주까지 신청했으면 건너뜀', () => {
    const b = second([holding('anyang-manan', 'available')]);
    b.secondCopy = { ...b.secondCopy!, done: true };
    expect(plan([b])[0]!.action).toEqual({ kind: 'skip', reason: '둘째 주 책도 이미 신청했어요', code: 'already' });
  });
  it('첫 주·둘째 주가 같은 실행에 있으면 서로 다른 도서관', () => {
    const hs = [holding('anyang-seoksu', 'available'), holding('anyang-manan', 'available')];
    const first: AutoBookInput = { itemId: 'b1', title: '가짜 숲 이야기', isbn13: '9790000000011', advice: il('anyang-seoksu', 'anyang-manan'), holdings: hs };
    const b2 = { ...second(hs), secondCopy: { first: false, done: false, excludeLibraryIds: [], firstDue: null, classDate: '2027-01-16' } };
    const rows = planAutoApply([first, b2], [{ account: a, status: empty, settings: on }], [a], [], RULES, T, ['anyang-seoksu', 'anyang-manan']);
    expect(rows.map((r) => (r.action as { libraryId?: string }).libraryId)).toEqual(['anyang-seoksu', 'anyang-manan']);
  });
  it('다시 확인: 첫 주 도서관을 뺀 소장으로 보고, 이어 읽기로 정해지면 더 묻지 않음', () => {
    expect(withoutLibraries([holding('anyang-seoksu', 'available'), holding('anyang-manan', 'onLoan')], ['anyang-seoksu']).map((h) => h.libraryId)).toEqual(['anyang-manan']);
    expect(secondCopySettled({ pair: { part: 2, otherId: 'a1' }, flag: continueNote({ firstDue: null, classDate: null }) })).toBe(true);
    expect(secondCopySettled({ pair: { part: 1, otherId: 'a1' }, flag: continueNote({ firstDue: null, classDate: null }) })).toBe(false);
  });
});

describe('스케줄 단계', () => {
  it('첫 주만 신청했으면 둘째 주 항목은 아직 신청 전', () => {
    const items = syncPairs([academyItem()], { ...opt, weekOf: () => '2026-12-28' })!;
    const applyLog = [{ accountId: 'a', title: '가짜 숲 이야기', at: '2026-12-15T10:00:00Z', ok: true, kind: 'interloan' as const }];
    const weeks = weekPlan(items, { accounts: [], applyLog, history: [] }, T, { applyWeekday: 2 });
    const stages = weeks.flatMap((w) => w.books.map((b) => [b.item.pair?.part, b.stage.stage]));
    expect(stages).toEqual([
      [1, 'applied'],
      [2, 'before'],
    ]);
  });
});
