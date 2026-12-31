import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  collectionLoggedOut,
  parseService,
  parseUiwangCollection,
  parseUwForm,
  parseUwRef,
  parseUwResult,
  popupBlock,
  reserveCopy,
  unmannedCopy,
  unmannedLoadDay,
  unmannedPickupUntil,
  unmannedState,
} from '../src/sources/uiwang-loan.ts';

const fx = (n: string) => readFileSync(`tests/fixtures/${n}`, 'utf8');

describe('의왕 권별 표 (공개 화면, 로그인 전)', () => {
  it('대출가능: 글로벌만 무인예약 버튼(로그인 안내), 다른 도서관은 버튼 없음', () => {
    const rows = parseUiwangCollection(fx('uiwang-collection-available.html'));
    expect(rows.map((r) => [r.manageCode, r.libraryId, r.loanable, r.regNo, r.service.kind])).toEqual([
      ['MC', 'uiwang-global', true, 'CLJ000031307', 'login'],
      ['MK', 'uiwang-baegun', true, 'KBJ000005073', 'none'],
      ['ML', 'uiwang-wangsong', true, 'LEM000000430', 'none'],
      ['NF', null, true, 'NFA000001511', 'none'],
    ]);
    expect(rows[0]!.room).toBe('에듀룸');
    expect(rows[0]!.callNo).toBe('아 408-사68ㄴ-4');
    expect(collectionLoggedOut(rows)).toBe(true);
    expect(unmannedCopy(rows, 'MC')).toBeNull();
  });
  it('대출중: 반납예정일·예약 인원·도서예약 버튼', () => {
    const rows = parseUiwangCollection(fx('uiwang-collection-onloan.html'));
    const mb = rows.find((r) => r.manageCode === 'MB')!;
    expect(mb).toMatchObject({ libraryId: 'uiwang-naeson', loanable: false, regNo: 'BEM000180289', dueDate: '2026-12-22', reservations: 0, reservationMax: 3 });
    expect(mb.service.kind).toBe('login');
    expect(rows.filter((r) => r.loanable).length).toBeGreaterThan(5);
  });
});

describe('의왕 권별 표 (로그인 뒤 버튼, 추정 모양)', () => {
  it('무인예약 버튼 → 관리코드·등록번호', () => {
    const rows = parseUiwangCollection(fx('uiwang-collection-loggedin-available.html'));
    expect(collectionLoggedOut(rows)).toBe(false);
    const c = unmannedCopy(rows, 'MC')!;
    expect(c.service).toEqual({ kind: 'unmanned', manageCode: 'MC', regNo: 'CLJ000031307' });
    expect(unmannedCopy(rows, 'MB')).toBeNull();
  });
  it('도서예약 버튼 → 보낼 값 (반납 빠른 권 먼저)', () => {
    const rows = parseUiwangCollection(fx('uiwang-collection-loggedin-onloan.html'));
    const c = reserveCopy(rows, 'MC')!;
    expect(c.service).toMatchObject({ kind: 'reserve', regNo: c.regNo, manageCode: 'MC', publishFormCode: 'BO' });
    expect(reserveCopy(rows, 'MB')!.regNo).toBe('BEM000180289');
    expect(reserveCopy(rows, 'MD')).toBeNull(); // 대출가능이라 예약 대상 아님
  });
  it('버튼 onclick 여러 모양', () => {
    expect(parseService(`<button onclick="fnUnmannedApplyPop('MB','BEM1'); return false;">무인예약신청</button>`)).toEqual({ kind: 'unmanned', manageCode: 'MB', regNo: 'BEM1' });
    expect(parseService(`<button onclick="javascript:fnLoanReservationApplyProc('EM','BEM1','MB','BO')">도서예약</button>`)).toMatchObject({ kind: 'reserve', fn: 'fnLoanReservationApplyProc', regCode: 'EM' });
    expect(parseService('')).toEqual({ kind: 'none' });
    expect(parseService(`<button onclick="fnBasket('1')">담기</button>`)).toEqual({ kind: 'other', label: '담기' });
  });
});

describe('검색 결과 → 권별 표 요청 값', () => {
  it('fnCollectionBookList 인자', () => {
    expect(parseUwRef(`<a onclick="fnCollectionBookList('987115978', '987115969', 'BO', '741103', '9788936434120', 'N')">`)).toEqual({
      bookKey: '987115978',
      recKey: '987115969',
      publishFormCode: 'BO',
      libCode: '741103',
      isbn: '9788936434120',
      setYn: 'N',
    });
    expect(parseUwRef('없음')).toBeNull();
  });
});

describe('무인예약 팝업 (가짜 구조)', () => {
  it('보낼 주소는 스크립트에서, 숨은 값·동의 칸·안내', () => {
    const f = parseUwForm(fx('uiwang-unmanned-popup.html'));
    expect(f.action).toBe('https://www.uwlib.or.kr/unmanned/unmannedApplyProc.do');
    expect(f.method).toBe('POST');
    expect(f.fields).toMatchObject({ regNo: 'CLJ000031307', manageCode: 'MC' });
    expect(f.agrees).toEqual(['agreeYn']);
    expect(f.choices).toEqual([]);
    expect(f.submitFn).toBe('fnUnmannedApplyProc');
    expect(f.messages.some((m) => /17시/.test(m))).toBe(true);
  });
  it('기본값 없는 고르기 칸은 사람이 골라야 함', () => {
    const f = parseUwForm(`<form action="/x/proc.do"><select name="loc"><option value="">선택</option><option value="1">A</option><option value="2">B</option></select><input type="radio" name="r" value="a"><input type="radio" name="r" value="b"></form>`);
    expect(f.choices.map((c) => c.name)).toEqual(['r', 'loc']);
  });
  it('안내만 띄우고 닫는 팝업 = 신청 불가 이유', () => {
    expect(popupBlock(`<script>alert('무인예약 신청 가능 권수(3권)를 초과하였습니다.'); self.close();</script>`)).toMatch(/초과/);
    expect(popupBlock(fx('uiwang-unmanned-popup.html'))).toBeNull();
  });
});

describe('신청 결과', () => {
  it('JSON msg / alert', () => {
    expect(parseUwResult('{"msg":"예약이 완료되었습니다."}')).toMatchObject({ ok: true });
    expect(parseUwResult('{"msg":"이미 예약한 자료입니다."}')).toMatchObject({ ok: false });
    expect(parseUwResult(`<script>alert('무인예약 신청이 완료되었습니다.');opener.location.reload();self.close();</script>`)).toMatchObject({ ok: true });
    expect(parseUwResult(`<script>alert('로그인 후 이용하시기 바랍니다.');</script>`)).toMatchObject({ ok: false, loginRequired: true });
    expect(parseUwResult(`<script>alert('대출정지 중에는 신청할 수 없습니다.');</script>`)).toMatchObject({ ok: false });
    // 뒤에 붙은 안내 때문에 된 것을 실패로 읽지 않는다
    expect(parseUwResult('{"msg":"무인예약 신청이 완료되었습니다. 24시간 안에 찾아가지 않으면 이용이 제한됩니다."}').ok).toBe(true);
    expect(parseUwResult('{"msg":"신청이 접수되지 않았습니다."}')).toMatchObject({ ok: false });
    expect(parseUwResult('{"msg":"이미 신청이 완료된 자료입니다."}').ok).toBe(false);
  });
  it('문구가 없으면 실패가 아니라 모름', () => {
    expect(parseUwResult('')).toMatchObject({ ok: false, unclear: true });
    expect(parseUwResult('<html><a>로그아웃</a><p>도서관 첫 화면</p></html>')).toMatchObject({ ok: false, unclear: true });
    expect(parseUwResult('{"msg":"이미 예약한 자료입니다."}').unclear).toBeUndefined();
  });
  it('모르는 문구도 모름, 분명한 거절은 실패', () => {
    const m = '담당자에게 전달됩니다.';
    expect(parseUwResult(JSON.stringify({ msg: m }))).toMatchObject({ ok: false, unclear: true });
    expect(parseUwResult(`<script>alert('${m}');</script>`)).toMatchObject({ ok: false, unclear: true });
    expect(parseUwResult(JSON.stringify({ msg: m, success: false })).unclear).toBeUndefined();
    for (const no of ['유의사항에 동의해 주세요.', '1인 3권까지 신청 가능합니다.', '의왕시민만 이용 가능합니다.', '무인예약 중지 기간입니다.']) {
      expect(parseUwResult(JSON.stringify({ msg: no })).ok).toBe(false);
      expect(parseUwResult(JSON.stringify({ msg: no })).unclear).toBeUndefined();
    }
  });
});

describe('무인예약 단계·날짜', () => {
  it('상태 글 → 단계', () => {
    expect(unmannedState('신청')).toBe('requested');
    expect(unmannedState('투입완료')).toBe('loaded');
    expect(unmannedState('대출대기')).toBe('loaded');
    expect(unmannedState('대출완료')).toBe('done');
    expect(unmannedState('미수령취소')).toBe('cancelled');
  });
  it('17시 전 신청은 그날, 뒤는 다음 날 기기에. 다음 날 17시까지', () => {
    expect(unmannedLoadDay(new Date('2026-12-21T07:00:00Z'))).toBe('2026-12-21'); // 16시 KST
    expect(unmannedLoadDay(new Date('2026-12-21T09:30:00Z'))).toBe('2026-12-22'); // 18:30 KST
    // 휴관일(신정·매주 금요일)은 건너뛰고 다음 개관일
    expect(unmannedLoadDay(new Date('2026-12-31T09:30:00Z'), 'uiwang-naeson')).toBe('2027-01-02');
    expect(unmannedLoadDay(new Date('2027-01-08T01:00:00Z'), 'uiwang-global')).toBe('2027-01-09');
    expect(unmannedLoadDay(new Date('2026-12-21T07:00:00Z'), 'uiwang-global')).toBe('2026-12-21');
    expect(unmannedLoadDay(new Date('2027-01-05T01:00:00Z'), 'uiwang-global', { months: ['2027-01'], off: [['2027-01-05', '임시 휴관']] })).toBe('2027-01-06');
    expect(unmannedPickupUntil('2026-12-31')).toBe('2027-01-01');
  });
});
