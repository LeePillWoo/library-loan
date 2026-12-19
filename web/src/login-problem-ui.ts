// 비밀번호 틀림·정기 변경·보안문자로 자동 로그인이 막힌 계정 안내 (앱 안 배너).
// 그 계정에만 보인다. 누르면 그 계정 로그인 화면(아이디는 저장된 값으로 채움)으로,
// 도서관이 비밀번호를 바꾸라고 하면 '비밀번호 바꾸기'로 그 화면을 앱 안 브라우저에서 열고, 닫으면 새 비밀번호를 다시 저장하게 한다.
// 판단은 src/core/login-failure.ts, 화면 연결은 main.ts 가 여기 함수만 부른다.
import { loginProblemText, passwordChangePage, type LoginProblem } from '../../src/core/login-failure.ts';
import type { LibraryAccount } from '../../src/core/account.ts';

type Esc = (s: unknown) => string;

export interface LoginProblemHooks {
  esc: Esc;
  /** 그 계정 로그인 화면 (비밀번호 입력, 아이디 채움) */
  login: (id: string) => void;
  /** 도서관 비밀번호 변경 화면을 앱 안 브라우저로 열고 닫힐 때까지 */
  openChange: (account: LibraryAccount, url: string) => Promise<void>;
  /** 안내 닫기 (로그인은 되는데 '바꿀 때가 됐다'는 안내만 있을 때) */
  dismiss: (id: string) => void;
}

const site = (a: LibraryAccount) => (a.site === 'uiwang' ? 'uiwang' : 'anyang');

/** 배너에 보일 계정과 문제 */
export function problemAccounts(accounts: LibraryAccount[]): Array<{ account: LibraryAccount; problem: LoginProblem }> {
  return accounts.filter((a) => !!a.loginProblem).map((a) => ({ account: a, problem: a.loginProblem! }));
}

/** 배너 html (문제 있는 계정이 없으면 빈 글) */
export function loginProblemBannerHtml(accounts: LibraryAccount[], esc: Esc): string {
  const list = problemAccounts(accounts);
  if (!list.length) return '';
  return `<section class="login-problem" aria-live="polite">${list
    .map(({ account: a, problem: p }) => {
      const soft = a.sessionState !== 'expired' && p.kind === 'password_change';
      const change = passwordChangePage(site(a), p.url);
      const text = soft ? '도서관이 비밀번호를 바꾸라고 해요. 바꾼 뒤 앱에도 새 비밀번호를 넣어 주세요' : loginProblemText(p.kind);
      return `<div class="login-problem-item" data-lp-id="${esc(a.id)}">
        <p><b>${esc(a.nickname)}</b>${a.site === 'uiwang' ? ' <small class="chip-note">의왕</small>' : ''}<br>${esc(text)}</p>
        <div class="login-problem-actions">
          ${change && p.kind === 'password_change' ? `<button class="btn" data-lp="change">비밀번호 바꾸기</button>` : ''}
          ${soft ? '<button class="btn ghost" data-lp="dismiss">나중에</button>' : '<button class="btn primary" data-lp="login">다시 로그인</button>'}
        </div>
      </div>`;
    })
    .join('')}</section>`;
}

/** 화면 머리 아래에 배너를 붙이고 버튼을 잇는다 */
export function mountLoginProblemBanner(view: HTMLElement, accounts: LibraryAccount[], h: LoginProblemHooks) {
  view.querySelector('.login-problem')?.remove();
  const html = loginProblemBannerHtml(accounts, h.esc);
  if (!html) return;
  // 화면 머리(민트 배너) 바로 아래에 둔다
  const head = view.querySelector(':scope > .page-head, :scope > .hero');
  if (head) head.insertAdjacentHTML('afterend', html);
  else view.insertAdjacentHTML('afterbegin', html);
  view.querySelectorAll<HTMLElement>('.login-problem-item').forEach((el) => {
    const id = el.dataset.lpId!;
    const acc = accounts.find((a) => a.id === id);
    if (!acc) return;
    el.querySelector<HTMLElement>('[data-lp="login"]')?.addEventListener('click', () => h.login(id));
    el.querySelector<HTMLElement>('[data-lp="dismiss"]')?.addEventListener('click', () => h.dismiss(id));
    el.querySelector<HTMLElement>('[data-lp="change"]')?.addEventListener('click', () => void changePassword(acc, h));
  });
}

/** 비밀번호 바꾸기: 도서관 변경 화면을 앱 안에서 열고, 닫으면 새 비밀번호를 앱에 다시 저장하는 로그인 화면 */
export async function changePassword(acc: LibraryAccount, h: LoginProblemHooks) {
  const url = passwordChangePage(site(acc), acc.loginProblem?.url);
  if (url) {
    try {
      await h.openChange(acc, url);
    } catch {
      /* 못 열면 로그인 화면으로 바로 */
    }
  }
  h.login(acc.id);
}
