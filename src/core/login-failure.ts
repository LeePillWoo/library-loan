// 자동 로그인이 실패했을 때 '왜'를 가르는 순수 함수.
// 비밀번호 틀림·정기 변경 요구·보안문자·잠금은 다시 해 봐야 소용없고(계정 잠김 위험), 사람이 손대야 한다.
// 그때는 그 계정에만 '비밀번호가 바뀌었거나 변경이 필요해요' 안내(알림 + 앱 안 배너)를 띄운다.
// 네이티브(LoginSession.java)가 돌려주는 reason·message 를 받는다. message 는 사이트 알림창 문구나 화면 문구(가린 뒤).
import type { LibraryAccount } from './account.ts';

export type LoginProblemKind = 'password' | 'password_change' | 'captcha' | 'locked' | 'consent' | 'dormant';

/** 계정에 남기는 로그인 문제 (사람이 다시 로그인하면 지움). 값은 문구 종류와 시각, 비밀번호 변경 화면 주소(쿼리 없음)뿐 */
export interface LoginProblem {
  kind: LoginProblemKind;
  at: string;
  /** 비밀번호 변경 화면 (도서관 사이트, https·쿼리 없음). 있으면 앱 안 브라우저로 연다 */
  url?: string | null;
  /** 어느 판별 규칙으로 정했는지. 없으면 예전 규칙(알림창에 '확인해 주'·'잘못'만 있어도 비밀번호 틀림으로 봄) → 한 번 더 해 볼 수 있다 */
  rule?: number;
}

/** 지금 판별 규칙 번호 (LoginProblem.rule) */
export const LOGIN_RULE = 3;

/**
 * 안양의 예전 '비밀번호 틀림'은 잘못 본 것일 수 있다: 규칙 2 까지는 통합로그인이 비밀번호를 받아 준 뒤의 실패도 거절로 세어
 * 세 번이면 비밀번호를 다시 물었다. 규칙 번호가 없는 '잠김'(0.3.147 까지)은 '5회 이상 실패 시 잠김'이라는 미리 알림을 잠긴 것으로 읽은 것일 수 있다 → 저장된 정보로 한 번 더 해 본다 (정말 틀렸으면 그 결과가 새 규칙으로 적혀 멈춘다).
 */
export const oldGuess = (p: LoginProblem, site: 'anyang' | 'uiwang'): boolean => site === 'anyang' && ((p.kind === 'password' && (p.rule ?? 1) < LOGIN_RULE) || (p.kind === 'locked' && !p.rule));

const PW_CHANGE = /비밀번호\s*변경\s*화면|비밀번호.{0,30}(변경.{0,12}(필요|하셔야|해\s*주|바랍|권장|안내|하시기|하세요|대상)|경과|지났|만료)|\d+\s*(개월|일)\s*(이상|동안|이)?.{0,20}(변경|경과)/;
const CAPTCHA = /보안\s*문자|자동\s*입력\s*방지|captcha|\[보안문자\]/i;
const LOCKED = /잠금|잠겼|잠김|횟수.{0,10}초과|\d+\s*회\s*(이상\s*)?(실패|틀)/;
/** '5회이상 로그인 실패시 … 잠김상태로 변경됩니다' 는 잠겼다는 말이 아니라 미리 알리는 말 (안양 통합로그인의 비밀번호 틀림 알림창) */
const LOCK_WARNING = /\d+\s*회\s*이상[^.]{0,20}실패\s*시[^.]*/g;
const WRONG = /올바르지|일치하지|틀렸|틀립|잘못|확인해\s*주|가입된\s*회원이\s*아닙|존재하지\s*않|등록되지\s*않|비밀번호.{0,6}(오류|실패)/;
/** 회원 약관·개인정보 재동의, 휴면 계정 (비밀번호는 맞음 → 도서관 화면에서 풀고 저장된 정보로 다시) */
const CONSENT = /재동의|다시\s*동의|(약관|개인정보).{0,30}동의/;
const DORMANT = /휴면/;
/** 비밀번호 이야기가 맞는지. '잘못된 접근' 같은 사이트 오류를 비밀번호 틀림으로 보면 자동 로그인이 계속 막힌다 */
const ABOUT_LOGIN = /비밀번호|아이디|회원|로그인\s*정보/;
/** 사이트 쪽 잠깐의 오류 (다시 하면 될 수 있음): 안양 통합로그인 '정상적인 접근 경로가 아닙니다', '세션이 만료', '인증 서버 시스템 오류' */
const TRANSIENT = /정상적인\s*접근|세션이?\s*만료|시스템\s*오류|잠시\s*후/;

/** 비밀번호 변경 화면 주소처럼 보이는지 (경로만 본다) */
export function isPasswordChangeUrl(url: string): boolean {
  try {
    return /(pw|pwd|passw(or)?d)[^?]*(chg|change|modify|update|expire)|(chg|change|modify|update|expire)[^?]*(pw|pwd|passw(or)?d)/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

/**
 * 자동 로그인 결과 → 사람이 손대야 하는 문제 종류 (아니면 null: 잠깐의 오류·화면 모양 등).
 * reason: 네이티브 결과 이유 (alert, login_failed, password_change, ...), message: 알림창·화면 문구
 */
export function classifyLoginFailure(reason: string, message?: string | null): LoginProblemKind | null {
  const m = message ?? '';
  if (reason === 'password_change') return 'password_change';
  if (reason === 'consent') return 'consent';
  if (reason === 'wrong_password') return 'password';
  if (reason !== 'alert' && reason !== 'login_failed' && reason !== 'not_logged_in') return null;
  // 잠금·보안문자가 먼저 (같은 문구에 '비밀번호'가 같이 있어도)
  if (LOCKED.test(m.replace(LOCK_WARNING, ''))) return 'locked';
  if (CAPTCHA.test(m)) return 'captcha';
  if (PW_CHANGE.test(m)) return 'password_change';
  if (transientAlert(reason, m)) return null;
  if (DORMANT.test(m)) return 'dormant';
  if (CONSENT.test(m)) return 'consent';
  if (WRONG.test(m) && ABOUT_LOGIN.test(m)) return 'password';
  // 로그인 버튼 뒤 뜬 알림창은 대개 아이디·비밀번호 오류
  if (reason === 'alert' && ABOUT_LOGIN.test(m)) return 'password';
  return null;
}

/** 알림창이 사이트 쪽 잠깐의 오류인지 (쿠키를 비우고 다시 해 볼 만함) */
export function transientAlert(reason: string, message?: string | null): boolean {
  const m = message ?? '';
  return reason === 'alert' && TRANSIENT.test(m) && !LOCKED.test(m.replace(LOCK_WARNING, '')) && !/비밀번호|아이디/.test(m);
}

/** 도서관이 로그인을 받아 주지 않은 횟수가 이만큼 이어지면, 이유를 몰라도 앱이 스스로는 더 해 보지 않는다 (안양은 5번 틀리면 잠김) */
export const MAX_REJECTS = 3;
/** 아이디·비밀번호를 실제로 보냈는데 로그인이 안 된 결과인지 (이어진 횟수를 센다) */
export const isReject = (reason: string, submitted: boolean): boolean => submitted && ['alert', 'login_failed', 'not_logged_in', 'wrong_password'].includes(reason);

/** 네이티브가 로그인은 됐다고 하면서 '비밀번호 바꿀 때가 됐어요' 안내를 같이 돌려줬는지 (message 가 pw_notice: 로 시작) */
export const passwordNoticeOnSuccess = (message?: string | null): boolean => !!message && message.startsWith('pw_notice:');

/** 다시 해 봐도 소용없는 실패인지 (재시도하지 않음: 계정 잠김 방지) */
export const needsPerson = (kind: LoginProblemKind | null): boolean => kind != null;

/** 알림·배너 제목 (계정 이름과 함께) */
export function loginProblemTitle(nickname: string, kind?: LoginProblemKind): string {
  if (kind === 'consent') return `${nickname} · 도서관 약관 동의가 필요해요`;
  if (kind === 'dormant') return `${nickname} · 도서관 휴면 계정이에요`;
  return `${nickname} · 비밀번호가 바뀌었거나 변경이 필요해요`;
}

/** 알림·배너 본문 */
export function loginProblemText(kind: LoginProblemKind): string {
  if (kind === 'consent') return '도서관 회원 약관에 다시 동의해야 로그인할 수 있어요. 도서관 화면을 열어 동의해 주세요';
  if (kind === 'dormant') return '오래 쓰지 않아 휴면 계정이 됐어요. 도서관 화면을 열어 휴면을 풀어 주세요';
  const base = '비밀번호가 바뀌었거나 변경이 필요해요. 다시 로그인해 주세요';
  if (kind === 'password_change') return `${base}. 도서관이 비밀번호를 바꾸라고 해요 (정기 변경)`;
  if (kind === 'captcha') return `${base}. 보안문자 입력이 필요해서 앱이 대신 못 했어요`;
  if (kind === 'locked') return `${base}. 여러 번 틀려 잠겼을 수 있어요. 도서관 홈페이지에서 먼저 풀어 주세요`;
  return base;
}

/** 배너에 보일 계정: 로그인 문제가 남아 있는 계정만 */
export function accountsWithLoginProblem<T extends Pick<LibraryAccount, 'id' | 'nickname'> & { loginProblem?: LoginProblem | null }>(accounts: T[]): T[] {
  return accounts.filter((a) => !!a.loginProblem);
}

/** 사이트별 비밀번호 변경 화면 (로그인한 채로 연다). 모르면 null → 로그인 화면만 */
export function passwordChangePage(site: 'anyang' | 'uiwang', found?: string | null): string | null {
  if (found && isLibraryHost(found)) return found;
  if (site === 'uiwang') return 'https://www.uwlib.or.kr/intro/menu/10009/program/30039/memberPwdModifyCheck.do';
  return null;
}

/** 도서관 홈페이지에서 풀어야 하는 문제 (비밀번호는 그대로) */
export const solvedOnSite = (kind: LoginProblemKind): boolean => kind === 'consent' || kind === 'dormant';

/** 앱 안 브라우저로 열어도 되는 도서관 사이트 주소 (https, 안양시·의왕시 도서관) */
export function isLibraryHost(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    return u.host === 'anyang.go.kr' || u.host.endsWith('.anyang.go.kr') || u.host === 'www.uwlib.or.kr' || u.host === 'uwlib.or.kr';
  } catch {
    return false;
  }
}

/** 보관함 열쇠 (계정별, 사이트와 상관없이 계정 id 로만). 바꾸면 업데이트 때 로그인이 풀린다 */
export const vaultKeys = (accountId: string) => ({ cookies: `cookies:${accountId}`, credentials: `cred:${accountId}` });

/**
 * 내 서재 읽기 뒤 계정에 남길 로그인 문제.
 * - fresh: 이번에 자동 로그인을 해서 알게 된 값 (null = 문제 없음, undefined = 이번엔 로그인 안 함)
 * - 로그인이 살아 있고 이번에 로그인을 안 했으면: '비밀번호 바꿀 때' 안내(로그인은 됨)는 사용자가 닫을 때까지 두고, 나머지는 지운다
 * - 로그인이 풀렸는데 이유를 모르면 예전 문제를 그대로 둔다
 */
export function nextLoginProblem(prev: LoginProblem | null | undefined, outcome: 'ok' | 'expired', fresh: LoginProblem | null | undefined): LoginProblem | null {
  if (fresh !== undefined) return fresh;
  if (outcome === 'ok') return prev?.kind === 'password_change' ? prev : null;
  return prev ?? null;
}

/**
 * 앱이 조용히 다시 로그인해도 되는지. 비밀번호 틀림·변경·보안문자로 막힌 계정은 사람이 다시 로그인할 때까지 하지 않는다
 * (틀린 비밀번호로 자꾸 시도하면 도서관이 계정을 잠근다). 로그인은 되는데 '바꿀 때가 됐다'는 안내만 있으면 해도 된다.
 */
export function shouldAutoRelogin(account: Pick<LibraryAccount, 'sessionState' | 'site'> & { loginProblem?: LoginProblem | null }): boolean {
  const p = account.loginProblem;
  if (!p || account.sessionState !== 'expired') return true;
  if (oldGuess(p, account.site === 'uiwang' ? 'uiwang' : 'anyang')) return true;
  // 예전 규칙이 비밀번호 틀림으로 적어 둔 것은 잘못 본 것일 수 있다 → 한 번 더 (그 결과는 새 규칙으로 다시 적힌다)
  // 규칙 번호 없는 '비밀번호 변경'은 로그인은 된 채 받은 안내다. 그 뒤 세션이 끊겼다고 막지 않는다
  return (p.kind === 'password' || p.kind === 'password_change') && !p.rule;
}

/** 그 계정에만 보낼 알림 (하루 한 번: key 에 날짜). 누르면 그 계정 로그인 화면 */
export function loginProblemNotice(account: Pick<LibraryAccount, 'id' | 'nickname'>, problem: LoginProblem, day: string): { key: string; at: string; title: string; text: string; target: string } {
  return { key: `login-problem:${account.id}:${day}`, at: day, title: loginProblemTitle(account.nickname, problem.kind), text: loginProblemText(problem.kind), target: `login:${account.id}` };
}
