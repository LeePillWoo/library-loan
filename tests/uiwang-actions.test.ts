// 의왕 내 서재 동작(반납연기·예약 취소·무인예약 취소)과 의왕 규정. 화면은 가짜 fixture (tests/fixtures/uiwang-actions-*.html)
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseActionResult } from '../src/sources/anyang-actions.ts';
import { listReadable, parseLoanHistory, parseLoans, parseReservations } from '../src/sources/anyang-mypage.ts';
import { UNMANNED_RULES, UW_ACTION_PAGES, UW_RESERVE_RULES, buildUwAction } from '../src/sources/uiwang-loan.ts';
import { RULES, UIWANG_RULES, rulesFor } from '../src/core/quota.ts';
import { accountQuota, libraryFull, renewInfo, type MyLibraryStatus } from '../src/core/account.ts';
import { unmannedState } from '../src/sources/uiwang-loan.ts';

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
const TODAY = '2026-12-19';

describe('의왕 반납연기', () => {
  const html = fx('uiwang-actions-loans.html');
  it('대출현황 줄 읽기 (기존 파서 그대로)', () => {
    const loans = parseLoans(html, TODAY);
    expect(loans.map((l) => l.title)).toEqual(['구름빵', '만복이네 떡집', '이상한 과자 가게 전천당 1']);
    expect(loans[0]).toMatchObject({ library: '내손글마루', loanDate: '2026-12-10', dueDate: '2026-12-24' });
  });
  it('반납연기 버튼 → 폼 serialize POST (의왕 주소)', () => {
    const r = buildUwAction(html, '구름빵', 'renew');
    expect(r).toEqual({
      ok: true,
      request: {
        kind: 'renew',
        url: 'https://www.uwlib.or.kr/loan/returnDelayProc.do',
        method: 'POST',
        fields: { loanKey: 'UL90001', manageCode: 'MB' },
        confirmText: '반납연기 하시겠습니까? 반납연기는 1회 7일만 가능합니다.',
        title: '구름빵',
        label: '반납연기',
      },
    });
  });
  it('버튼 없는 줄 (이미 연장·빌린 날)은 보내지 않음', () => {
    expect(buildUwAction(html, '만복이네 떡집', 'renew')).toEqual({ ok: false, reason: '이 책에는 반납연기 버튼이 없어요' });
    expect(buildUwAction(html, '이상한 과자 가게 전천당 1', 'renew').ok).toBe(false);
  });
  it('미리 보기: 7일 연장, 대출 당일·이미 연장·연체·예약된 책은 안 됨', () => {
    const loans = parseLoans(html, TODAY);
    expect(renewInfo(loans[0]!, TODAY, UIWANG_RULES)).toEqual({ block: null, newDue: '2026-12-31' });
    expect(renewInfo(loans[1]!, TODAY, UIWANG_RULES).block).toBe('이미 한 번 연장했어요');
    expect(renewInfo(loans[2]!, TODAY, UIWANG_RULES).block).toBe('빌린 날에는 연장할 수 없어요');
    expect(renewInfo({ ...loans[0]!, dueDate: '2026-12-18', overdueDays: 1 }, TODAY, UIWANG_RULES).block).toBe('연체 중이라 연장할 수 없어요');
    expect(renewInfo({ ...loans[0]!, status: '대출(예약있음)' }, TODAY, UIWANG_RULES).block).toBe('다른 사람이 예약한 책이라 연장할 수 없어요');
    // 안양은 연장 일수를 규정에 안 적어서 새 반납일을 모름 (홈페이지 안내만)
    expect(renewInfo(loans[0]!, TODAY, RULES)).toEqual({ block: null, newDue: null });
    // 안양은 대출 당일 규칙 없음
    expect(renewInfo(loans[2]!, TODAY, RULES).block).toBeNull();
  });
});

describe('의왕 예약 취소·무인예약 취소', () => {
  const html = fx('uiwang-actions-reservations.html');
  it('예약현황: 도서예약과 무인예약을 나눠 읽음', () => {
    const rs = parseReservations(html);
    expect(rs.map((r) => [r.title, !!r.unmanned, r.active])).toEqual([
      ['마당을 나온 암탉', false, true],
      ['긴긴밤', true, true],
      ['푸른 사자 와니니', true, true],
    ]);
    expect(rs.map((r) => unmannedState(r.status))).toEqual(['requested', 'requested', 'loaded']);
  });
  it('예약 취소: $.post 객체', () => {
    expect(buildUwAction(html, '마당을 나온 암탉', 'cancelReservation')).toMatchObject({
      ok: true,
      request: { url: 'https://www.uwlib.or.kr/loan/reservationCancelProc.do', method: 'POST', fields: { reservationKey: 'RV70001', manageCode: 'MA' }, confirmText: '예약을 취소하시겠습니까?' },
    });
  });
  it('무인예약 취소: 따로 있는 취소 함수 (이름이 달라도 unmanned…Cancel 이면)', () => {
    expect(buildUwAction(html, '긴긴밤', 'cancelUnmanned')).toMatchObject({
      ok: true,
      request: { kind: 'cancelUnmanned', url: 'https://www.uwlib.or.kr/unmanned/unmannedApplyCancelProc.do', method: 'POST', fields: { unmannedKey: 'UM50001' }, label: '신청취소' },
    });
    // 예약 취소 함수와 섞이지 않음
    expect(buildUwAction(html, '긴긴밤', 'cancelReservation').ok).toBe(false);
  });
  it('기기에 들어간 무인예약은 취소 버튼이 없음', () => {
    expect(buildUwAction(html, '푸른 사자 와니니', 'cancelUnmanned')).toEqual({ ok: false, reason: '이 책에는 무인예약 취소 버튼이 없어요' });
  });
  it('무인예약 취소 함수가 따로 없고 같은 예약 취소 버튼이면 그걸로', () => {
    const same = html.replace("fnUnmannedCancel('UM50001')", "fnReservationCancel('UM50001', 'MC')").replace(/function fnUnmannedCancel[\s\S]*?\}\);\s*\}/, '');
    expect(buildUwAction(same, '긴긴밤', 'cancelUnmanned')).toMatchObject({ ok: true, request: { kind: 'cancelUnmanned', url: 'https://www.uwlib.or.kr/loan/reservationCancelProc.do', fields: { reservationKey: 'UM50001', manageCode: 'MC' } } });
  });
  it('의왕 아닌 주소·상호대차는 보내지 않음', () => {
    const evil = html.replace('"/loan/reservationCancelProc.do"', '"https://lib.anyang.go.kr/loan/reservationCancelProc.do"');
    expect(buildUwAction(evil, '마당을 나온 암탉', 'cancelReservation')).toEqual({ ok: false, reason: '도서관 홈페이지가 아닌 주소라 보내지 않아요' });
    const http = html.replace('"/loan/reservationCancelProc.do"', '"http://www.uwlib.or.kr/loan/reservationCancelProc.do"');
    expect(buildUwAction(http, '마당을 나온 암탉', 'cancelReservation').ok).toBe(false);
    expect(buildUwAction(html, '마당을 나온 암탉', 'cancelInterloan')).toEqual({ ok: false, reason: '의왕 계정은 앱에서 상호대차를 하지 않아요' });
  });
  it('화면 주소: 반납연기는 대출현황, 취소는 예약현황', () => {
    expect(UW_ACTION_PAGES.renew).toContain('/mypage/loanStatusList.do');
    expect(UW_ACTION_PAGES.cancelUnmanned).toContain('/mypage/reservationStatusList.do');
  });
  it('결과 읽기: 취소·연기 문구', () => {
    expect(parseActionResult('{"msg":"무인예약 신청이 취소되었습니다."}').ok).toBe(true);
    expect(parseActionResult('{"msg":"반납연기가 정상적으로 처리되었습니다."}').ok).toBe(true);
    expect(parseActionResult('{"msg":"이미 투입된 자료는 취소할 수 없습니다."}').ok).toBe(false);
  });
});

describe('의왕 규정 (config/rules.json uiwang)', () => {
  const st = (over: Partial<MyLibraryStatus> = {}): MyLibraryStatus => ({ fetchedAt: '', loans: [], interloans: [], reservations: [], suspendedUntil: null, notes: [], ...over });
  const loan = (library: string, i = 0) => ({ title: `책${i}`, library, loanDate: '2026-12-10', dueDate: '2026-12-24', overdueDays: 0, status: '대출' });
  const res = (unmanned: boolean, library = '글로벌', status = '신청') => ({ title: unmanned ? '무인' : '예약', library, reservedAt: null, status, active: true, unmanned });

  it('규정 값: 도서관마다 5권 14일, 7일 1회 연장, 예약 2권, 무인예약 3권', () => {
    expect(UIWANG_RULES).toMatchObject({ site: 'uiwang', loanMax: 5, loanMaxPerLibrary: true, loanDays: 14, renewDays: 7, renewMax: 1, reservationMax: 2, unmannedMax: 3, interloanMax: 0 });
    expect(UNMANNED_RULES.max).toBe(3);
    expect(UW_RESERVE_RULES).toEqual({ max: 2, perBook: 3, keepOpenDays: 3 });
    expect(rulesFor('uiwang')).toBe(UIWANG_RULES);
    expect(rulesFor(undefined)).toBe(RULES);
    const server = { ...RULES, loanMax: 7 };
    expect(rulesFor('anyang', server)).toBe(server);
  });
  it('안양 규정을 쓰면 무인예약을 예약으로 세고 상호대차를 허락하던 문제', () => {
    const s = st({ loans: [0, 1, 2, 3].map((i) => loan('글로벌', i)), reservations: [res(true), res(true), res(false, '중앙책마루', '예약중')] });
    const old = accountQuota(s, TODAY, RULES);
    expect(old.activeReservations).toBe(3);
    expect(old.interloanLeft).toBe(1);
    const q = accountQuota(s, TODAY, UIWANG_RULES);
    expect(q).toMatchObject({ activeReservations: 1, reservationLeft: 1, activeUnmanned: 2, unmannedLeft: 1, interloanLeft: 0, interloanBlocks: ['의왕 계정은 앱에서 상호대차를 하지 않아요'] });
    // 글로벌: 대출 4 + 무인예약 2 → 한도 5 넘음, 중앙은 괜찮음
    expect(q.fullLibraries).toEqual(['글로벌']);
    expect(libraryFull(q, '글로벌')).toBe('글로벌 대출 한도가 찼어요');
    expect(libraryFull(q, '중앙책마루')).toBeNull();
  });
  it('도서관마다 한도라 다른 도서관에서는 더 빌릴 수 있음', () => {
    const s = st({ loans: [0, 1, 2, 3, 4].map((i) => loan('중앙책마루', i)) });
    const q = accountQuota(s, TODAY, UIWANG_RULES);
    expect(q.fullLibraries).toEqual(['중앙책마루']);
    expect(q.unmannedLeft).toBe(3);
    expect(libraryFull(q, '내손글마루')).toBeNull();
    expect(libraryFull(q, '중앙도서관')).toBe('중앙책마루 대출 한도가 찼어요');
  });
  it('무인예약 3권이 차면 막고, 끝난 무인예약은 세지 않음', () => {
    const q = accountQuota(st({ reservations: [res(true), res(true, '내손글마루', '투입완료'), res(true), res(true, '글로벌', '대출완료')] }), TODAY, UIWANG_RULES);
    expect(q.activeUnmanned).toBe(3);
    expect(q.unmannedBlocks).toEqual(['무인예약은 1인 3권까지예요 (지금 3권)']);
  });
  it('연체·정지는 예약·무인예약 모두 막음', () => {
    const q = accountQuota(st({ suspendedUntil: '2027-01-05', loans: [{ ...loan('글로벌'), dueDate: '2026-12-10', overdueDays: 9 }] }), TODAY, UIWANG_RULES);
    expect(q.unmannedBlocks).toHaveLength(2);
    expect(q.reservationBlocks).toHaveLength(2);
  });
});

describe('의왕·안양 article-list', () => {
  it('중첩 목록과 책별 반납연기 버튼을 분리한다', () => {
    const html = fx('uiwang-actions-loans.html').replace(/<table[\s\S]*?<\/table>/, fx('uiwang-shelf.html'));
    expect(parseLoans(html, TODAY)).toMatchObject([
      { title: '가상 도서 하나', library: '중앙', loanDate: '2026-10-01', dueDate: '2026-10-15' },
      { title: '가상 도서 둘', library: '글로벌', status: '반납연기' },
    ]);
    expect(buildUwAction(html, '가상 도서 하나', 'renew')).toMatchObject({ ok: true, request: { fields: { loanKey: 'TEST1' } } });
    expect(buildUwAction(html, '가상 도서 둘', 'renew').ok).toBe(false);
  });
  it('이력 첫 쪽과 조회 건수를 구분한다', () => {
    const history = '대출이력 : 132건<ul class="article-list history"><li><p class="title">가상 도서</p><p>저자 : 홍길동 발행처 : 가상출판 도서관 : 중앙 자료실 : 일반 등록번호 : TEST 대출일 : 2026.01.02 반납일 : 2026.01.08</p></li></ul>';
    expect(parseLoanHistory(history)).toEqual([{ title: '가상 도서', library: '중앙', loanDate: '2026-01-02', returnDate: '2026-01-08', dueDate: null }]);
    expect(listReadable('대출이력 : 132건 검색 결과가 없습니다')).toBe(false);
    expect(listReadable('대출중인 도서 : <b>0</b>건')).toBe(true);
  });
  it('예약 상태와 무인예약을 읽는다', () => {
    const html = '<ul class="article-list reserve"><li><strong class="title">테스트</strong><ul class="info"><li>도서관 : 중앙</li><li>예약일 : 2026.01.01</li></ul><span class="state">무인예약 투입완료</span></li></ul>';
    expect(parseReservations(html)).toMatchObject([{ title: '테스트', unmanned: true, active: true, reservedAt: '2026-01-01' }]);
  });
});
