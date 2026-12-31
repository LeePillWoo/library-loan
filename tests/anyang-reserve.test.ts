// 안양 대출예약 (앱 안에서). fixture 는 공개 검색 화면의 예약 스크립트 + 지어낸 권 번호.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { aggregateCopies } from '../src/core/holdings.ts';
import { loanRule } from '../src/core/loanrule.ts';
import { bookActions } from '../src/core/bookinfo.ts';
import { parseAnyangHoldings } from '../src/sources/anyang.ts';
import {
  ANYANG_RESERVE_URL,
  anyangReservableIds,
  anyangReservePlan,
  classifyReserve,
  parseReserveResult,
  parseReserveScript,
  reserveAccountRows,
  reserveCopyOf,
  reserveFailHelp,
  reserveResultShape,
} from '../src/sources/anyang-reserve.ts';
import type { LibraryAccount, MyLibraryStatus } from '../src/core/account.ts';
import type { LibraryHolding } from '../src/core/types.ts';

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
const T = '2026-12-21';

describe('홈페이지 예약 버튼 구조', () => {
  it('스크립트: POST /loan/reservationApplyProc.do {bookKey, regNo}, 팝업·수령처·가족 칸 없음', () => {
    const s = parseReserveScript(fx('anyang-reserve-script.html'))!;
    expect(s.url).toBe(ANYANG_RESERVE_URL);
    expect(s.fields).toEqual(['bookKey', 'regNo']);
    expect(s.confirm).toBe('대출예약을 하시겠습니까?');
  });
  it('앱이 만드는 요청도 같다', () => {
    const p = anyangReservePlan({ bookKey: '90000002', regNo: 'EM0000000002' });
    expect(p).toMatchObject({ url: 'https://lib.anyang.go.kr/loan/reservationApplyProc.do', method: 'POST', fields: { bookKey: '90000002', regNo: 'EM0000000002' } });
    expect(Object.keys(p.fields)).toEqual(parseReserveScript(fx('anyang-reserve-script.html'))!.fields);
  });
});

describe('예약할 권·도서관', () => {
  const holdings = aggregateCopies(parseAnyangHoldings(fx('anyang-reserve-script.html')), 'anyang', undefined, T);
  it('먼저 예약한 사람이 적은 권 (예약:0명)', () => {
    const manan = holdings.find((h) => h.libraryId === 'anyang-manan')!;
    expect(manan.state).toBe('onLoan');
    expect(reserveCopyOf(manan)).toMatchObject({ bookKey: '90000002', regNo: 'EM0000000002' });
  });
  it('스마트도서관 예약불가 권은 칩이 버튼이 아니다', () => {
    const ids = anyangReservableIds(holdings);
    expect(ids).toContain('anyang-manan');
    expect(ids.some((id) => /smart|beomgye/.test(id))).toBe(false);
  });
  it('대출가능한 도서관·의왕·권 식별자 없는 곳은 뺀다', () => {
    const copy = { bookKey: '1', regNo: 'EM1', state: 'onLoan' as const, dueDate: '2026-12-28', callNo: null, interloan: false, reserve: true };
    const hs: LibraryHolding[] = [
      { libraryId: 'anyang-seoksu', state: 'available', copies: 1, availableCopies: 1 },
      { libraryId: 'anyang-hogye', state: 'onLoan', copies: 1, availableCopies: 0, earliestDue: '2026-12-28', items: [copy] },
      { libraryId: 'anyang-bisan', state: 'onLoan', copies: 1, availableCopies: 0 },
      { libraryId: 'uiwang-global', state: 'onLoan', copies: 1, availableCopies: 0, items: [copy] },
    ];
    expect(anyangReservableIds(hs)).toEqual(['anyang-hogye']);
  });
  it('실제 소장 fixture: 대출가능한 곳이 있어도 대출중인 다른 도서관은 예약 칩', () => {
    const h = aggregateCopies(parseAnyangHoldings(fx('anyang-holdings.html')), 'anyang', undefined, T);
    const ids = anyangReservableIds(h);
    expect(ids).toContain('anyang-hogye');
    expect(ids).not.toContain('anyang-seoksu');
  });
});

describe('대출 규칙: 읽을 목록 책은 그대로', () => {
  const hs: LibraryHolding[] = [
    { libraryId: 'anyang-seoksu', state: 'available', copies: 1, availableCopies: 1 },
    { libraryId: 'anyang-hogye', state: 'onLoan', copies: 1, availableCopies: 0, earliestDue: '2026-12-28', items: [{ bookKey: '1', regNo: 'EM1', state: 'onLoan', dueDate: '2026-12-28', callNo: null, interloan: false, reserve: true }] },
  ];
  it('직접 빌릴 책: 안양 대출중 칩 = 대출예약', () => {
    expect(loanRule({ holdings: hs, reading: false, today: T }).anyangReserve).toEqual(['anyang-hogye']);
  });
  it('읽을 목록 책: 칩은 버튼이 아니고 (자동은 상호대차만), 시트의 다른 방법에서만', () => {
    expect(loanRule({ holdings: hs, reading: true, today: T }).anyangReserve).toEqual([]);
    const allOut: LibraryHolding[] = [{ libraryId: 'anyang-hogye', state: 'onLoan', copies: 1, availableCopies: 0, earliestDue: '2026-12-28' }];
    const acts = bookActions({
      advice: { kind: 'reserveOrWatch', reservableLibraryIds: ['anyang-hogye'], watchOnly: false, expectedDate: '2026-12-28', message: '' },
      holdings: allOut,
      pickupId: 'anyang-manan',
      myLibraryIds: [],
      today: T,
      native: true,
      reading: { needBy: null },
    });
    expect(acts.find((a) => a.kind === 'reservation')).toMatchObject({ minor: true, primary: false });
  });
});

describe('예약 결과', () => {
  it('성공 문구', () => {
    expect(parseReserveResult('{"msg":"예약되었습니다."}')).toMatchObject({ ok: true, why: 'done' });
    expect(parseReserveResult('{"msg":"대출예약이 완료되었습니다."}')).toMatchObject({ ok: true });
  });
  it('실패 갈래', () => {
    expect(parseReserveResult('{"msg":"예약 가능 권수(2권)를 초과하였습니다."}')).toMatchObject({ ok: false, why: 'limit' });
    expect(parseReserveResult('{"msg":"이미 예약하신 자료입니다."}').why).toBe('already');
    expect(parseReserveResult('{"msg":"가족회원이 대출중인 자료는 예약할 수 없습니다."}').why).toBe('family');
    expect(parseReserveResult('{"msg":"대출가능한 자료는 예약할 수 없습니다."}').why).toBe('available');
    expect(parseReserveResult('{"msg":"대출정지 기간에는 예약이 불가합니다."}').why).toBe('suspended');
    expect(parseReserveResult('', 404)).toMatchObject({ ok: false, why: 'server' });
    // 서버 오류·빈 응답은 들어갔는지 모른다: 다시 하라고 하지 않고 예약 목록을 보게 한다
    for (const r of [parseReserveResult('', 500), parseReserveResult('')]) {
      expect(r).toMatchObject({ ok: false, why: 'unsure' });
      expect(reserveFailHelp(r.why, 2)).toContain('예약 목록을 먼저 확인');
    }
    expect(classifyReserve('무슨 말인지 모름', false)).toBe('unknown');
    expect(parseReserveResult('{"msg":"담당자에게 전달됩니다."}')).toMatchObject({ ok: false, why: 'unsure' });
    expect(parseReserveResult('{"msg":"대출가능한 자료입니다."}').why).toBe('available');
    expect(parseReserveResult('{"msg":"예약은 2권까지 가능합니다."}').why).toBe('limit');
  });
  it('로그인 풀림 → 다시 로그인 대상', () => {
    expect(parseReserveResult(fx('anyang-login-required.html'))).toMatchObject({ ok: false, why: 'login', loginRequired: true });
  });
  it('안내 글', () => {
    expect(reserveFailHelp('limit', 2)).toContain('2권');
    expect(reserveFailHelp('unknown', 2)).toContain('홈페이지');
  });
  it('디버그 기록엔 구조만 (문구·이름·번호 없음)', () => {
    const body = '{"msg":"홍길동님 예약되었습니다. 회원번호 12345678","result":"Y"}';
    const s = reserveResultShape(body, parseReserveResult(body));
    expect(s).toContain('json 키 msg,result');
    expect(s).toContain('판단 성공');
    expect(s).not.toMatch(/홍길동|12345678|예약되었/);
  });
});

describe('누구 이름으로: 계정마다 남은 예약 수', () => {
  const st = (n: number, extra: Partial<MyLibraryStatus> = {}): MyLibraryStatus => ({
    fetchedAt: T,
    loans: [],
    interloans: [],
    reservations: Array.from({ length: n }, (_, i) => ({ title: `책${i}`, library: '만안도서관', reservedAt: T, status: '예약중', active: true })),
    suspendedUntil: null,
    notes: [],
    ...extra,
  });
  it('남은 수·한도·정지', () => {
    const accs: LibraryAccount[] = [
      { id: 'a', nickname: '엄마', status: st(1) },
      { id: 'b', nickname: '첫째', status: st(2) },
      { id: 'c', nickname: '아빠' },
      { id: 'd', nickname: '둘째', status: st(0, { suspendedUntil: '2027-01-05' }) },
    ];
    const rows = reserveAccountRows(accs, T);
    expect(rows.map((r) => r.left)).toEqual([1, 0, null, 2]);
    expect(rows[1]!.blocks[0]).toContain('2권까지');
    expect(rows[2]!.blocks).toEqual([]);
    expect(rows[3]!.blocks[0]).toContain('정지');
  });
});
