// 앱 업데이트 뒤 도서관 로그인 다시 확인. 순수 함수.
// 업데이트하면 앱이 새로 켜지면서 도서관 세션(쿠키)은 대개 끊겨 있다. 계정·로그인 유지 정보는 그대로라
// 앱이 묻지 않고 다시 로그인하면 되고, 그래도 안 된 계정만 사용자에게 한 번 알린다.
import type { LibraryAccount } from './account.ts';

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
 * '도서관 로그인'을 눌렀을 때 비밀번호를 묻기 전에 저장된 로그인 정보로 먼저 조용히 해 볼지.
 * 로그인 유지가 켜져 있고 정보가 남아 있으면 먼저 해 본다 (업데이트·잠깐의 오류로 풀린 경우 다시 묻지 않게).
 */
export function trySilentFirst(account: Pick<LibraryAccount, 'autoLogin'>, credentialsSaved: boolean): boolean {
  return !!account.autoLogin && credentialsSaved;
}
