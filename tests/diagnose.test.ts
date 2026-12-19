import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { describePage, diagnosticText, mask } from '../src/sources/diagnose.ts';

const fx = (n: string) => readFileSync(`tests/fixtures/${n}`, 'utf8');

describe('진단 (구조만, 값 없음)', () => {
  it('신청 팝업: 폼 칸 이름·보기 이름', () => {
    const s = describePage('popup', 'https://lib.anyang.go.kr/mutual/mutualLoanApplyPop.do?bookKey=85012187&regNo=EM0000156205', 200, fx('apply-popup.html'));
    expect(s.path).toBe('lib.anyang.go.kr/mutual/mutualLoanApplyPop.do?bookKey&regNo');
    expect(s.kind).toBe('html');
    expect(s.selects[0]!.options).toContain('SL56=귀인동꿈드림작은도서관');
  });
  it('가족회원 보기는 사람 이름·회원번호 대신 가족회원 n', () => {
    const s = describePage('popup', 'https://lib.anyang.go.kr/mutual/mutualLoanApplyPop.do', 200, fx('apply-popup-anyang.html'));
    const all = JSON.stringify(s);
    expect(s.selects.find((x) => x.name === 'searchUserNo')!.options).toEqual(['가족회원 1', '가족회원 2', '가족회원 3']);
    expect(all).toContain('SA56=귀인동(꿈드림) 작은도서관');
    expect(all).not.toMatch(/홍길동|홍길순|홍동이|900001/);
    expect(JSON.stringify(s)).not.toContain('85012187');
    expect(JSON.stringify(s)).not.toContain('EM0000156205');
  });
  it('내 서재: 표 머리글만, 날짜·책 값 없음', () => {
    const s = describePage('loans', 'https://lib.anyang.go.kr/mypage/loanStatusList.do', 200, fx('mypage-loans.html'));
    expect(s.tableHeads.length).toBeGreaterThan(0);
    const all = JSON.stringify(s);
    expect(all).not.toContain('2026.12.24');
  });
  it('내 정보: 이름 값은 없음', () => {
    const s = describePage('myInfo', 'https://lib.anyang.go.kr/mypage/myInfo.do', 200, fx('mypage-myinfo-ok.html'));
    expect(JSON.stringify(s)).not.toContain('홍길동');
  });
  it('로그인 필요 화면', () => {
    const s = describePage('loans', 'https://lib.anyang.go.kr/mypage/loanStatusList.do', 200, fx('anyang-login-required.html'));
    expect(s.loginRequired).toBe(true);
  });
  it('JSON 응답은 키와 msg 만', () => {
    const s = describePage('submit', 'https://lib.anyang.go.kr/loan/reservationApplyProc.do', 200, '{"msg":"예약되었습니다. 회원번호 12345678","userName":"홍길동"}');
    expect(s.jsonKeys).toEqual(['msg', 'userName']);
    expect(JSON.stringify(s)).not.toContain('홍길동');
    expect(JSON.stringify(s)).not.toContain('12345678');
  });
  it('가리기', () => {
    expect(mask('회원번호 A1234567 연락 010-1234-5678 a@b.kr')).toBe('회원번호 [번호] 연락 ###-####-#### [메일]');
  });
  it('복사 글', () => {
    expect(diagnosticText({ appVersion: '0.3.9', when: '2026-12-19', problem: '팝업을 못 읽음', pages: [] })).toContain('앱 0.3.9');
  });
});
