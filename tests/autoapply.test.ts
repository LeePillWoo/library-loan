import { describe, expect, it } from 'vitest';
import type { LibraryAccount, MyLibraryStatus } from '../src/core/account.ts';
import { canEnableAutoApply, planAutoApply, summarizeRun, DEFAULT_AUTO_APPLY, type AutoBookInput } from '../src/core/autoapply.ts';
import { RULES } from '../src/core/quota.ts';
import type { LibraryHolding } from '../src/core/types.ts';

const T = '2026-12-16';
const empty: MyLibraryStatus = { fetchedAt: '', loans: [], interloans: [], reservations: [], suspendedUntil: null, notes: [] };
const acc = (id: string, status = empty, extra: Partial<LibraryAccount> = {}): LibraryAccount => ({ id, nickname: id, sessionState: 'ok', status, autoLogin: true, ...extra }) as LibraryAccount;
const copy = (state: 'available' | 'onLoan') => ({ bookKey: 'k', regNo: 'EM1', state, dueDate: state === 'onLoan' ? '2026-12-23' : null, callNo: null, interloan: state === 'available', reserve: state === 'onLoan' });
const holding = (libraryId: string, state: 'available' | 'onLoan'): LibraryHolding => ({ libraryId, state, items: [copy(state)], earliestDue: state === 'onLoan' ? '2026-12-23' : null });
const book = (itemId: string, advice: AutoBookInput['advice'], holdings: LibraryHolding[] = [], extra: Partial<AutoBookInput> = {}): AutoBookInput => ({ itemId, title: `책${itemId}`, isbn13: `978000000000${itemId}`, advice, holdings, ...extra });
const il = (src: string) => ({ kind: 'interloan' as const, sourceLibraryIds: [src], pickupId: 'p', message: '' });
const on = { enabled: true, maxPerRun: 2, whenAllOnLoan: 'defer' as const };

describe('자동 신청 판단', () => {
  it('켜기 조건: 로그인 유지 + 실제 신청 성공 기록', () => {
    expect(canEnableAutoApply(acc('a', empty, { autoLogin: false }), [])).toMatch(/로그인 유지/);
    expect(canEnableAutoApply(acc('a'), [{ accountId: 'a', ok: true, test: true }])).toMatch(/한 번 신청/);
    expect(canEnableAutoApply(acc('a'), [{ accountId: 'a', ok: true, test: false }])).toBeNull();
    expect(DEFAULT_AUTO_APPLY.enabled).toBe(false);
  });
  it('분기: 상호대차·직접·의왕·없음·판 고르기·넘김', () => {
    const a = acc('a');
    const rows = planAutoApply(
      [
        book('1', il('seoksu'), [holding('seoksu', 'available')]),
        book('2', { kind: 'walkIn', libraryId: 'p', message: '' }),
        book('3', { kind: 'uiwangOnly', libraryIds: ['u1'], expectedDate: null, message: '' }),
        book('4', { kind: 'wishBook', message: '' }),
        book('5', il('seoksu'), [holding('seoksu', 'available')], { needsChoice: '판을 골라 주세요' }),
        book('6', { kind: 'reserveOrWatch', reservableLibraryIds: ['manan'], watchOnly: false, expectedDate: '2026-12-23', message: '' }, [holding('manan', 'onLoan')]),
      ],
      [{ account: a, status: empty, settings: on }],
      [a],
      [],
      RULES,
      T,
    );
    expect(rows.map((r) => r.action.kind)).toEqual(['interloan', 'walkIn', 'uiwangOnly', 'notFound', 'needChoice', 'defer']);
    expect(rows[5]!.action).toEqual({ kind: 'defer', due: '2026-12-23' });
  });
  it('예약 설정이면 모두 대출중일 때 예약', () => {
    const a = acc('a');
    const rows = planAutoApply([book('6', { kind: 'reserveOrWatch', reservableLibraryIds: ['manan'], watchOnly: false, expectedDate: null, message: '' }, [holding('manan', 'onLoan')])], [{ account: a, status: empty, settings: { ...on, whenAllOnLoan: 'reserve' } }], [a], [], RULES, T);
    expect(rows[0]!.action.kind).toBe('reserve');
  });
  it('한 번에 최대 권수·계정 한도', () => {
    const a = acc('a');
    const books = ['1', '2', '3'].map((i) => book(i, il('seoksu'), [holding('seoksu', 'available')]));
    expect(planAutoApply(books, [{ account: a, status: empty, settings: on }], [a], [], RULES, T).map((r) => r.action.kind)).toEqual(['interloan', 'interloan', 'skip']);
    const full: MyLibraryStatus = { ...empty, interloans: [1, 2, 3].map((i) => ({ title: `x${i}`, from: null, to: null, requestedAt: null, status: '신청', active: true })) };
    const b = acc('b', full);
    const r = planAutoApply([books[0]!], [{ account: b, status: full, settings: on }], [b], [], RULES, T);
    expect(r[0]!.action).toMatchObject({ kind: 'skip' });
    expect((r[0]!.action as { reason: string }).reason).toMatch(/3권/);
  });
  it('두 번째 계정으로 넘어가 나눠 신청', () => {
    const a = acc('a');
    const b = acc('b');
    const books = ['1', '2', '3'].map((i) => book(i, il('seoksu'), [holding('seoksu', 'available')]));
    const rows = planAutoApply(books, [{ account: a, status: empty, settings: on }, { account: b, status: empty, settings: on }], [a, b], [], RULES, T);
    expect(rows.map((r) => (r.action as { accountId?: string }).accountId)).toEqual(['a', 'a', 'b']);
  });
  it('가족 중복은 건너뜀', () => {
    const mom = acc('엄마', { ...empty, interloans: [{ title: '책1', from: null, to: null, requestedAt: null, status: '발송', active: true }] });
    const me = acc('a');
    const rows = planAutoApply([book('1', il('seoksu'), [holding('seoksu', 'available')])], [{ account: me, status: empty, settings: on }], [me, mom], [], RULES, T);
    expect(rows[0]!.action).toMatchObject({ kind: 'skip' });
  });
  it('요약 한 줄', () => {
    expect(summarizeRun([{ title: '소년이 온다', done: 'applied' }, { title: '혼모노', done: 'applied' }, { title: 'x', done: 'deferred' }], '12/24쯤 도착')).toBe('소년이 온다 · 혼모노 신청했어요, 12/24쯤 도착 / 1권은 다음 주로');
  });
});
