import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildAction, isAnyangUrl, parseActionResult, parseCall, rowActions, scriptActions } from '../src/sources/anyang-actions.ts';
import { parseLoans, parseReservations } from '../src/sources/anyang-mypage.ts';

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');

/** 줄 하나(제목·버튼) + 스크립트로 작은 화면 만들기 */
const page = (button: string, script: string, extra = '') => `<a href="/intro/logout.do">로그아웃</a>${extra}
<table><thead><tr><th>번호</th><th>서명</th><th>상태</th><th>연기</th></tr></thead>
<tbody><tr><td>1</td><td>급류</td><td>대출중</td><td>${button}</td></tr></tbody></table>
<script>${script}</script>`;

describe('버튼 호출 읽기', () => {
  it('onclick · href="javascript:" · return · &quot;', () => {
    expect(parseCall("fnLoanDelay('L1','EM0000000001'); return false;")).toEqual({ fn: 'fnLoanDelay', args: ['L1', 'EM0000000001'], literal: [true, true] });
    expect(parseCall('javascript:fnCancel("A1");')).toMatchObject({ fn: 'fnCancel', args: ['A1'] });
    expect(parseCall('return fnX(this, 3)')).toEqual({ fn: 'fnX', args: ['this', '3'], literal: [false, true] });
    expect(parseCall('javascript:void(0);')).toBeNull();
  });
  it('대출현황 줄마다 제목과 버튼 (기존 파서와 같은 줄 나누기)', () => {
    const html = fx('actions-loans.html');
    const rows = rowActions(html);
    expect(rows.map((r) => r.title)).toEqual(['소년이 온다 : 한강 장편소설', '늑대', '작별하지 않는다']);
    expect(rows[0]!.calls).toEqual([{ label: '반납연기', fn: 'fnLoanDelay', args: ['L1', 'EM0000000001'], literal: [true, true] }]);
    expect(rows[1]!.calls).toEqual([]);
    expect(rows[2]!.calls[0]).toMatchObject({ label: '반납연기', args: ['L3', 'EM0000000003'] });
    // 기존 파서도 그대로
    expect(parseLoans(html, '2026-12-19')).toHaveLength(3);
  });
});

describe('스크립트 함수 읽기', () => {
  it('반납연기: $.ajax data 객체 (인자·화면 칸·글자)', () => {
    const [a] = scriptActions(fx('actions-loans.html'));
    expect(a).toMatchObject({
      kind: 'renew',
      fn: 'fnLoanDelay',
      params: ['loanKey', 'regNo'],
      url: 'https://lib.anyang.go.kr/mypage/returnDelayProc.do',
      method: 'POST',
      via: 'ajax',
      confirmText: '(이름)님, 반납을 연기하시겠습니까? 연기는 1회만 가능합니다.',
    });
    expect(a!.fields).toEqual([
      { name: 'loanKey', source: { kind: 'arg', index: 0, name: 'loanKey' } },
      { name: 'regNo', source: { kind: 'arg', index: 1, name: 'regNo' } },
      { name: 'manageCode', source: { kind: 'field', name: 'manageCode' } },
      { name: 'delayType', source: { kind: 'literal', value: '1' } },
    ]);
  });
  it('상호대차 취소: 숨은 칸 채우고 폼 serialize', () => {
    const [a] = scriptActions(fx('actions-interloans.html'));
    expect(a).toMatchObject({ kind: 'cancelInterloan', url: 'https://lib.anyang.go.kr/mutual/mutualLoanCancelProc.do', method: 'POST', via: 'ajax' });
    expect(a!.fields.map((f) => f.name)).toEqual(['reqKey', 'cancelType', 'userKey']);
  });
  it('예약 취소: location.href 이어 붙인 GET', () => {
    const [a] = scriptActions(fx('actions-reservations.html'));
    expect(a).toMatchObject({ kind: 'cancelReservation', url: 'https://lib.anyang.go.kr/loan/reservationCancelProc.do', method: 'GET', via: 'location', confirmText: '예약을 취소하시겠습니까?' });
  });
  it('상대 주소는 화면 주소 기준으로', () => {
    const html = page(`<a href="#" onclick="fnD('1')">연기</a>`, `function fnD(k){ $.post("returnDelayProc.do", { key: k }); }`);
    const [a] = scriptActions(html, 'https://lib.anyang.go.kr/intro/menu/10076/program/30024/mypage/loanStatusList.do');
    expect(a!.url).toBe('https://lib.anyang.go.kr/intro/menu/10076/program/30024/mypage/returnDelayProc.do');
    expect(a!.method).toBe('POST');
  });
});

describe('보낼 요청 만들기', () => {
  it('반납연기: 제목으로 줄을 찾아 값 채우기', () => {
    const r = buildAction(fx('actions-loans.html'), '소년이 온다', 'renew');
    expect(r).toEqual({
      ok: true,
      request: {
        kind: 'renew',
        url: 'https://lib.anyang.go.kr/mypage/returnDelayProc.do',
        method: 'POST',
        fields: { loanKey: 'L1', regNo: 'EM0000000001', manageCode: 'MA', delayType: '1' },
        confirmText: '(이름)님, 반납을 연기하시겠습니까? 연기는 1회만 가능합니다.',
        title: '소년이 온다 : 한강 장편소설',
        label: '반납연기',
      },
    });
    const third = buildAction(fx('actions-loans.html'), 2, 'renew');
    expect(third.ok && third.request.fields).toMatchObject({ loanKey: 'L3', regNo: 'EM0000000003' });
  });
  it('버튼 없는 줄 · 없는 책 · 없는 기능', () => {
    expect(buildAction(fx('actions-loans.html'), '늑대', 'renew')).toEqual({ ok: false, reason: '이 책에는 반납연기 버튼이 없어요' });
    expect(buildAction(fx('actions-loans.html'), '없는 책', 'renew')).toMatchObject({ ok: false, reason: '목록에서 그 책을 찾지 못했어요' });
    expect(buildAction(fx('actions-loans.html'), '소년이 온다', 'cancelReservation')).toMatchObject({ ok: false });
  });
  it('상호대차 취소: 폼 칸 + 채운 값 (this 인자는 안 쓰므로 괜찮음)', () => {
    const r = buildAction(fx('actions-interloans.html'), '혼모노', 'cancelInterloan');
    expect(r).toMatchObject({
      ok: true,
      request: { method: 'POST', fields: { reqKey: 'ML900001', cancelType: 'C', userKey: '900001' }, confirmText: '상호대차 신청을 취소하시겠습니까?', label: '신청취소' },
    });
    expect(buildAction(fx('actions-interloans.html'), '채식주의자', 'cancelInterloan').ok).toBe(false);
  });
  it('예약 취소: GET 쿼리 칸', () => {
    const html = fx('actions-reservations.html');
    expect(parseReservations(html)).toHaveLength(2);
    const r = buildAction(html, '급류', 'cancelReservation');
    expect(r).toMatchObject({
      ok: true,
      request: {
        url: 'https://lib.anyang.go.kr/loan/reservationCancelProc.do',
        method: 'GET',
        fields: { reservationKey: 'R900001', manageCode: 'MB', returnUrl: '/intro/menu/10077/program/30025/mypage/reservationStatusList.do' },
      },
    });
  });
  it('data 문자열 이어 붙이기 + 지역 변수 · 폼 submit', () => {
    const concat = page(
      `<a href="#" onclick="fnD('K9', 'MA')">연기</a>`,
      `function fnD(k, m) { var lib = m; $.ajax({ url: "/loan/returnDelayProc.do", type: "POST", data: "loanKey=" + k + "&manageCode=" + lib + "&mode=D" }); }`,
    );
    expect(buildAction(concat, '급류', 'renew')).toMatchObject({ ok: true, request: { method: 'POST', fields: { loanKey: 'K9', manageCode: 'MA', mode: 'D' } } });
    const submit = page(
      `<button onclick="fnD('K9')">연기</button>`,
      `function fnD(k) { var f = document.delayFrm; f.loanKey.value = k; f.action = "/mypage/returnDelayProc.do"; f.submit(); }`,
      `<form name="delayFrm" method="post"><input type="hidden" name="loanKey"><input type="hidden" name="menuIdx" value="10076"></form>`,
    );
    expect(buildAction(submit, '급류', 'renew')).toMatchObject({ ok: true, request: { url: 'https://lib.anyang.go.kr/mypage/returnDelayProc.do', method: 'POST', fields: { loanKey: 'K9', menuIdx: '10076' } } });
  });
  it('모르는 값이 하나라도 있으면 보내지 않는다', () => {
    const unknownVar = page(`<a href="#" onclick="fnD('1')">연기</a>`, `function fnD(k){ $.ajax({ url: "/mypage/returnDelayProc.do", type: "post", data: { key: k, user: someGlobal } }); }`);
    expect(buildAction(unknownVar, '급류', 'renew')).toEqual({ ok: false, reason: "'user' 값을 스크립트에서 읽지 못했어요" });
    const missingField = page(`<a href="#" onclick="fnD('1')">연기</a>`, `function fnD(k){ $.ajax({ url: "/mypage/returnDelayProc.do", type: "post", data: { key: k, lib: $("#noSuch").val() } }); }`);
    expect(buildAction(missingField, '급류', 'renew')).toEqual({ ok: false, reason: "화면에서 'noSuch' 칸을 찾지 못했어요" });
    const thisArg = page(`<a href="#" onclick="fnD(this)">연기</a>`, `function fnD(k){ $.ajax({ url: "/mypage/returnDelayProc.do", type: "post", data: { key: k } }); }`);
    expect(buildAction(thisArg, '급류', 'renew')).toEqual({ ok: false, reason: "버튼에서 'key' 값을 읽지 못했어요" });
    const fewArgs = page(`<a href="#" onclick="fnD('1')">연기</a>`, `function fnD(k, r){ $.ajax({ url: "/mypage/returnDelayProc.do", type: "post", data: { key: k, regNo: r } }); }`);
    expect(buildAction(fewArgs, '급류', 'renew').ok).toBe(false);
    const checkbox = page(`<a href="#" onclick="fnD()">연기</a>`, `function fnD(){ var keys = $("input[name=chk]:checked").map(function(){ return this.value; }).get().join(","); $.ajax({ url: "/mypage/returnDelayProc.do", type: "post", data: { keys: keys } }); }`);
    expect(buildAction(checkbox, '급류', 'renew').ok).toBe(false);
  });
  it('도서관 밖 주소는 거절', () => {
    for (const u of ['https://evil.example.com/mypage/returnDelayProc.do', '//evil.example.com/returnDelayProc.do', 'http://lib.anyang.go.kr/mypage/returnDelayProc.do']) {
      const html = page(`<a href="#" onclick="fnD('1')">연기</a>`, `function fnD(k){ $.ajax({ url: "${u}", type: "post", data: { key: k } }); }`);
      expect(buildAction(html, '급류', 'renew')).toEqual({ ok: false, reason: '도서관 홈페이지가 아닌 주소라 보내지 않아요' });
    }
    expect(isAnyangUrl('https://lib.anyang.go.kr.evil.example/x.do')).toBe(false);
    expect(isAnyangUrl('https://lib.anyang.go.kr/mypage/returnDelayProc.do')).toBe(true);
  });
});

describe('결과 읽기', () => {
  it('성공·실패 문구', () => {
    expect(parseActionResult('{"msg":"반납연기 되었습니다."}')).toMatchObject({ ok: true });
    expect(parseActionResult('{"msg":"취소 처리되었습니다."}')).toMatchObject({ ok: true });
    expect(parseActionResult('<script>alert("예약이 취소되었습니다.");location.href="/x.do";</script>')).toMatchObject({ ok: true, message: '예약이 취소되었습니다.' });
    expect(parseActionResult('{"msg":"예약자가 있어 반납연기를 할 수 없습니다."}')).toMatchObject({ ok: false });
    expect(parseActionResult('{"msg":"이미 연기된 자료입니다."}')).toMatchObject({ ok: false });
    expect(parseActionResult('{"msg":"연체 중에는 연기가 불가합니다."}')).toMatchObject({ ok: false });
    // 뒤에 붙은 주의 문구 때문에 된 것을 실패로 읽지 않는다
    expect(parseActionResult('{"msg":"예약이 취소되었습니다. 취소한 예약은 되돌릴 수 없습니다."}').ok).toBe(true);
    expect(parseActionResult('{"msg":"반납연기가 처리되었습니다. 연체 시 대출이 정지됩니다."}').ok).toBe(true);
    expect(parseActionResult('<script>alert("로그인 후 이용이 가능합니다.");</script>')).toMatchObject({ ok: false, loginRequired: true });
  });
});
