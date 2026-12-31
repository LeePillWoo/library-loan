// 앱 업데이트 뒤 도서관 로그인 다시 확인. 순수 함수.
// 업데이트하면 앱이 새로 켜지면서 도서관 세션(쿠키)은 대개 끊겨 있다. 계정·로그인 유지 정보는 그대로라
// 앱이 묻지 않고 다시 로그인하면 되고, 그래도 안 된 계정만 사용자에게 한 번 알린다.
import type { LibraryAccount } from './account.ts';
import { shouldAutoRelogin } from './login-failure.ts';

/**
 * 앱 버전이 바뀌었는지. 이 값을 처음 적는 판(prev 없음)은 계정이 있으면 업데이트로 본다
 * (그 전 판에서 올라온 사용자도 한 번 다시 확인·안내를 받게).
 */
export function versionChanged(prev: string | null | undefined, cur: string | null, hasAccounts: boolean): boolean {
  if (!cur) return false;
  if (!prev) return hasAccounts;
  return prev !== cur;
}

/** 업데이트 뒤 다시 확인할 계정: 로그인돼 있었거나 로그인 유지가 켜진 계정 (처음부터 로그인 안 한 계정은 뺀다) */
export function accountsToRecheck(accounts: LibraryAccount[]): LibraryAccount[] {
  return accounts.filter((a) => a.sessionState === 'ok' || !!a.autoLogin);
}

export interface LoginNotice {
  title: string;
  body: string;
  ids: string[];
}

/** 다시 확인한 계정 중 그래도 로그인이 안 된 계정이 있으면 한 번 보여 줄 안내 */
export function updateLoginNotice(checkedIds: string[], after: LibraryAccount[]): LoginNotice | null {
  const lost = after.filter((a) => checkedIds.includes(a.id) && a.sessionState === 'expired');
  if (!lost.length) return null;
  const names = lost.map((a) => a.nickname).join(', ');
  return {
    title: '업데이트로 로그인이 풀렸어요',
    body: `${names} 계정은 다시 로그인해 주세요. 한 번만 하면 돼요. 아이디·비밀번호는 이 폰 안에만 둬요.`,
    ids: lost.map((a) => a.id),
  };
}

/**
 * '로그인' 단추를 눌렀을 때: 저장된 아이디·비밀번호가 있으면 묻지 않고 그걸로 바로 로그인한다.
 * 저장된 게 없거나, 사이트가 틀렸다고 했거나(비밀번호·잠김·보안문자·변경·약관), 이유 모를 거절이 이어져 멈춘 계정만 입력 창을 연다.
 */
export function useSavedLogin(account: Pick<LibraryAccount, 'sessionState' | 'loginProblem' | 'site'>, credentialsSaved: boolean, stopped = false): boolean {
  return credentialsSaved && !stopped && shouldAutoRelogin(account);
}

/** 앱을 열거나 돌아왔을 때 묻지 않고 다시 확인할 계정: 로그인이 풀린 채 남은 자동 로그인 계정 (사람이 손대야 하는 계정은 뺀다) */
export function accountsToRevive(accounts: LibraryAccount[]): LibraryAccount[] {
  return accounts.filter((a) => a.sessionState === 'expired' && !!a.autoLogin && shouldAutoRelogin(a));
}

// ---------- 로그인 상태 (로그인 관리 화면) ----------
// 도서관 계정: sessionState(예전 그대로) + loginProblem(비밀번호 틀림·변경·보안문자, login-failure.ts) + loginFail·loginCheckedAt(새 칸).

/** 화면에 보이는 로그인 상태 */
export type LoginStatus = 'ok' | 'off' | 'expired' | 'needPassword' | 'checking' | 'none';
/** 사람이 손대야 하는지: 비밀번호 확인(틀림·변경·저장 안 됨) / 그냥 풀림(앱이 다시 해 볼 수 있음) */
export type LoginIssue = 'needPassword' | 'expired';

export const LOGIN_STATUS_LABEL: Record<LoginStatus, string> = {
  ok: '로그인 유지',
  off: '로그인됨 · 유지 꺼짐',
  expired: '로그인 풀림',
  needPassword: '비밀번호 확인 필요',
  checking: '확인 중',
  none: '아직 로그인 안 함',
};

/** 도서관 계정 상태 */
export function accountLoginStatus(a: Pick<LibraryAccount, 'sessionState' | 'autoLogin' | 'loginProblem'>, checking = false): LoginStatus {
  if (checking) return 'checking';
  // 로그인은 됐는데 '비밀번호 바꿀 때' 안내만 있으면 로그인 상태 그대로 (배너가 따로 알림)
  if (a.sessionState === 'ok') return a.autoLogin ? 'ok' : 'off';
  if (a.sessionState === 'expired') return a.loginProblem ? 'needPassword' : 'expired';
  return 'none';
}

/** 퍼플 실패 글 → 로그인 문제인지 (아니면 null: 인터넷·서버 문제라 로그인과 상관없음) */
export function purpleLoginIssue(message: string | null | undefined): LoginIssue | null {
  if (!message) return null;
  if (message === 'need-password' || /비밀번호가 (맞지 않아요|필요해요)|아이디(나 비밀번호)?를? 다시 넣어|아이디나 비밀번호/.test(message)) return 'needPassword';
  if (/로그인이 풀렸어요/.test(message)) return 'expired';
  return null;
}

/** 퍼플 실패를 도서관 계정과 같은 말로: 알림 제목·본문 + 저장할 글 */
export function purpleFailNotice(message: string, who: string): { title: string; text: string; issue: LoginIssue | null } {
  const issue = purpleLoginIssue(message);
  if (issue === 'needPassword')
    return { title: `${who}퍼플 · 앱 열어 로그인해 주세요`, text: message === 'need-password' ? '로그인 유지가 꺼져 있어 비밀번호가 필요해요' : message, issue };
  if (issue === 'expired') return { title: `${who}퍼플 · 앱 열어 로그인해 주세요`, text: message, issue };
  return { title: `${who}퍼플 추천도서를 못 가져왔어요`, text: message, issue: null };
}

/** 퍼플 계정 상태 */
export function purpleLoginStatus(a: { autoLogin: boolean; lastFetchedAt?: string | null; lastError?: string | null }, checking = false): LoginStatus {
  if (checking) return 'checking';
  const issue = purpleLoginIssue(a.lastError);
  if (issue) return issue;
  if (!a.lastFetchedAt) return 'none';
  return a.autoLogin ? 'ok' : 'off';
}

/** 마지막 확인 시각 → '오늘 14:03' / '어제 09:10' / '12/3 14:03' / '확인 전' */
export function checkedText(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return '확인 전';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '확인 전';
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const day = (x: Date) => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
  if (day(d) === day(now)) return `오늘 ${hm}`;
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  if (day(d) === day(y)) return `어제 ${hm}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}
