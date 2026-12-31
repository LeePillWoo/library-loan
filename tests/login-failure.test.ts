import { describe, expect, it } from 'vitest';
import {
  LOGIN_RULE,
  classifyLoginFailure,
  isPasswordChangeUrl,
  loginProblemNotice,
  loginProblemText,
  nextLoginProblem,
  passwordChangePage,
  passwordNoticeOnSuccess,
  isReject,
  shouldAutoRelogin,
  transientAlert,
  type LoginProblem,
} from '../src/core/login-failure.ts';
import { pathOnly, describePage } from '../src/sources/diagnose.ts';
import { loginProblemBannerHtml } from '../web/src/login-problem-ui.ts';
import type { LibraryAccount } from '../src/core/account.ts';

describe('자동 로그인 실패 가르기', () => {
  it('의왕 비밀번호 틀림 알림창 → 비밀번호', () => {
    // 의왕 memberLoginProc.do 가 틀린 아이디·비밀번호에 띄우는 실제 문구
    expect(classifyLoginFailure('alert', '로그인 정보가 올바르지 않거나 가입된 회원이 아닙니다.')).toBe('password');
    expect(classifyLoginFailure('alert', '비밀번호가 일치하지 않습니다.')).toBe('password');
  });

  it('정기 변경 요구 → 비밀번호 변경', () => {
    expect(classifyLoginFailure('login_failed', '비밀번호를 변경한 지 60일이 지났습니다. 비밀번호를 변경해 주세요')).toBe('password_change');
    expect(classifyLoginFailure('alert', '개인정보 보호를 위해 3개월마다 비밀번호 변경이 필요합니다')).toBe('password_change');
    expect(classifyLoginFailure('password_change', 'https://www.uwlib.or.kr/intro/program/memberPwdChange.do')).toBe('password_change');
  });

  it('보안문자·잠금', () => {
    expect(classifyLoginFailure('login_failed', '[보안문자] 자동입력 방지 문자를 입력하세요 · 경로 memberLogin.do')).toBe('captcha');
    expect(classifyLoginFailure('alert', '비밀번호를 5회 이상 틀려 계정이 잠겼습니다')).toBe('locked');
  });

  it('잠깐의 오류·화면 모양·로그인 화면 반복(문구 없음)은 사람 문제로 보지 않는다', () => {
    expect(classifyLoginFailure('timeout', '경로 memberLogin.do>memberLoginProc.do')).toBeNull();
    expect(classifyLoginFailure('structure', 'nofield')).toBeNull();
    expect(classifyLoginFailure('busy')).toBeNull();
    expect(classifyLoginFailure('login_failed', '경로 memberLogin.do>memberLoginProc.do>memberLogin.do')).toBeNull();
  });

  // newsso.anyang.go.kr 로그인 화면의 공개 스크립트(login.js)에 있는 문구 (2026-12-24)
  it('안양 통합로그인 실제 문구', () => {
    const wrong = '아이디 또는 비밀번호가 일치하지 않습니다.\n\n5회이상 로그인 실패시 계정정보가 잠김상태로 변경됩니다.';
    expect(classifyLoginFailure('alert', wrong)).toBe('password');
    expect(transientAlert('alert', wrong)).toBe(false);
    expect(classifyLoginFailure('alert', '계정정보가 잠김상태입니다.\n\n새 비밀번호로 재발급해야만 로그인 가능합니다.')).toBe('locked');
    expect(classifyLoginFailure('alert', '최초 로그인 하여 비밀번호 변경화면으로 이동합니다.\n\n비밀번호를 변경하여 주십시요.')).toBe('password_change');
    for (const m of ['정상적인 접근 경로가 아닙니다.[EAU006]\n\n잠시후 다시 시도하여 주십시요.', '세션이 만료되었습니다.', '인증 서버 시스템 오류가 발생하였습니다.[connect]\n\n관리자에게 문의하시기 바랍니다.']) {
      expect(classifyLoginFailure('alert', m)).toBeNull();
      expect(transientAlert('alert', m)).toBe(true);
    }
    expect(classifyLoginFailure('consent')).toBe('consent');
    expect(classifyLoginFailure('wrong_password')).toBe('password');
  });

  it('비밀번호 이야기가 없는 사이트 오류는 비밀번호 틀림이 아니다', () => {
    expect(classifyLoginFailure('alert', '잘못된 접근입니다.')).toBeNull();
    expect(classifyLoginFailure('alert', '주소를 확인해 주세요')).toBeNull();
  });

  it('아이디·비밀번호를 실제로 보낸 거절만 센다', () => {
    expect(isReject('alert', true)).toBe(true);
    expect(isReject('not_logged_in', false)).toBe(false);
    expect(isReject('timeout', true)).toBe(false);
  });

  it('로그인은 됐는데 변경 안내가 같이 옴', () => {
    expect(passwordNoticeOnSuccess('pw_notice: 비밀번호를 변경한 지 90일이 지났습니다')).toBe(true);
    expect(passwordNoticeOnSuccess('unverified')).toBe(false);
    expect(passwordNoticeOnSuccess(null)).toBe(false);
  });

  it('비밀번호 변경 화면 주소', () => {
    expect(isPasswordChangeUrl('https://www.uwlib.or.kr/intro/menu/10009/program/30039/memberPwdModifyCheck.do')).toBe(true);
    expect(isPasswordChangeUrl('https://newsso.anyang.go.kr/sso/usr/pwd/change/view')).toBe(true);
    expect(isPasswordChangeUrl('https://newsso.anyang.go.kr/sso/usr/changePassword')).toBe(true);
    expect(isPasswordChangeUrl('https://www.uwlib.or.kr/intro/program/memberLogin.do?returnUrl=x')).toBe(false);
    expect(isPasswordChangeUrl('https://www.uwlib.or.kr/intro/menu/10005/program/30036/memberFindPwd.do')).toBe(false);
  });

  it('비밀번호 변경 화면: 찾은 주소(도서관 https)만, 없으면 의왕 기본 화면', () => {
    expect(passwordChangePage('uiwang')).toMatch(/^https:\/\/www\.uwlib\.or\.kr\/.+memberPwdModifyCheck\.do$/);
    expect(passwordChangePage('anyang')).toBeNull();
    expect(passwordChangePage('anyang', 'https://newsso.anyang.go.kr/sso/usr/changePassword')).toBe('https://newsso.anyang.go.kr/sso/usr/changePassword');
    expect(passwordChangePage('anyang', 'https://evil.example.com/changePassword')).toBeNull();
    expect(passwordChangePage('uiwang', 'http://www.uwlib.or.kr/x/pwdChange.do')).toMatch(/memberPwdModifyCheck/);
  });
});

describe('계정에 남기는 로그인 문제', () => {
  const p: LoginProblem = { kind: 'password', at: '2026-12-19T06:00:00.000Z', rule: LOGIN_RULE };
  const soft: LoginProblem = { kind: 'password_change', at: '2026-12-19T06:00:00.000Z' };

  it('이번에 알게 된 값이 먼저', () => {
    expect(nextLoginProblem(null, 'expired', p)).toEqual(p);
    expect(nextLoginProblem(p, 'ok', null)).toBeNull();
  });

  it('로그인 안 하고 내 서재만 읽었으면: 변경 안내는 두고 나머지는 지움, 풀렸는데 이유 모르면 그대로', () => {
    expect(nextLoginProblem(soft, 'ok', undefined)).toEqual(soft);
    expect(nextLoginProblem(p, 'ok', undefined)).toBeNull();
    expect(nextLoginProblem(p, 'expired', undefined)).toEqual(p);
    expect(nextLoginProblem(undefined, 'expired', undefined)).toBeNull();
  });

  it('막힌 계정은 조용한 재로그인을 하지 않는다 (계정 잠김 방지)', () => {
    expect(shouldAutoRelogin({ sessionState: 'expired', loginProblem: p })).toBe(false);
    // 안양의 예전 규칙 '비밀번호 틀림'은 한 번 더 해 본다. 의왕은 그대로 멈춤
    expect(shouldAutoRelogin({ sessionState: 'expired', site: 'anyang', loginProblem: { ...p, rule: 2 } })).toBe(true);
    expect(shouldAutoRelogin({ sessionState: 'expired', site: 'uiwang', loginProblem: { ...p, rule: 2 } })).toBe(false);
    expect(shouldAutoRelogin({ sessionState: 'ok', loginProblem: soft })).toBe(true);
    expect(shouldAutoRelogin({ sessionState: 'expired' })).toBe(true);
  });

  it('그 계정에만, 하루 한 번 알림. 누르면 그 계정 로그인', () => {
    const n = loginProblemNotice({ id: 'uw1', nickname: '엄마 의왕' }, p, '2026-12-19');
    expect(n).toMatchObject({ key: 'login-problem:uw1:2026-12-19', target: 'login:uw1' });
    expect(n.title).toContain('엄마 의왕');
    expect(n.text).toContain('비밀번호가 바뀌었거나 변경이 필요해요. 다시 로그인해 주세요');
    expect(loginProblemText('captcha')).toContain('보안문자');
  });

  it('배너: 문제 있는 계정만, 변경 요구면 비밀번호 바꾸기 버튼', () => {
    const esc = (s: unknown) => String(s);
    const accs: LibraryAccount[] = [
      { id: 'acc1', nickname: '엄마', sessionState: 'ok' },
      { id: 'uw1', nickname: '엄마 의왕', site: 'uiwang', sessionState: 'expired', loginProblem: { ...soft } },
    ];
    const html = loginProblemBannerHtml(accs, esc);
    expect(html).toContain('data-lp-id="uw1"');
    expect(html).not.toContain('data-lp-id="acc1"');
    expect(html).toContain('data-lp="change"');
    expect(html).toContain('data-lp="login"');
    expect(loginProblemBannerHtml([accs[0]!], esc)).toBe('');
  });
});

describe('진단: 상대 주소는 그 화면 호스트 기준', () => {
  it('의왕 화면의 폼 action 을 의왕 호스트로', () => {
    // 의왕 내 서재를 로그인 없이 열면 나오는 모양 (개인 정보 없음)
    const html = `<html><head><title>로그인</title></head><body><script>alert("로그인 후 이용이 가능합니다.");</script>
      <form name="redirectForm" id="redirectForm" method="get" action="/intro/program/memberLogin.do" target="_top"><input type="hidden" name="returnUrl" value="x" /></form></body></html>`;
    const shape = describePage('mypage:의왕 loanStatusList.do', 'https://www.uwlib.or.kr/jungang/menu/10131/program/30023/mypage/loanStatusList.do', 200, html);
    expect(shape.forms[0]?.action).toBe('www.uwlib.or.kr/intro/program/memberLogin.do');
    expect(shape.loginRequired).toBe(true);
  });

  it('안양 화면·기본값은 그대로', () => {
    expect(pathOnly('/intro/memberLogin.do?returnUrl=abc')).toBe('lib.anyang.go.kr/intro/memberLogin.do?returnUrl');
    expect(pathOnly('/a.do', 'https://www.uwlib.or.kr/x/y.do')).toBe('www.uwlib.or.kr/a.do');
  });
});

describe('의왕 로그인 안내', () => {
  it('확인한 거절 문구는 비밀번호 틀림', () => {
    expect(classifyLoginFailure('alert', '로그인 정보가 올바르지 않거나 가입된 회원이 아닙니다.')).toBe('password');
  });
  it('약관 재동의·휴면은 비밀번호 틀림이 아니다', () => {
    expect(classifyLoginFailure('alert', '회원 개인정보 수집 및 이용에 재동의가 필요합니다.')).toBe('consent');
    expect(classifyLoginFailure('alert', '휴면 회원입니다. 휴면 해제 후 이용해 주세요.')).toBe('dormant');
    expect(loginProblemText('consent')).not.toContain('안양');
  });
  it('로그인은 됐지만 받은 비밀번호 변경 안내는 그 뒤 재로그인을 막지 않는다. 막힌 것은 막는다', () => {
    const at = '2026-12-24T00:00:00Z';
    expect(shouldAutoRelogin({ sessionState: 'expired', loginProblem: { kind: 'password_change', at } })).toBe(true);
    expect(shouldAutoRelogin({ sessionState: 'expired', loginProblem: { kind: 'password_change', at, rule: LOGIN_RULE } })).toBe(false);
    expect(shouldAutoRelogin({ sessionState: 'expired', loginProblem: { kind: 'dormant', at, rule: LOGIN_RULE } })).toBe(false);
  });
});
