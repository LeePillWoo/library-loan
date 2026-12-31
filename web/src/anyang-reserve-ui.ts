// 안양 대출예약 시트 (APK). 찾기 결과·책 정보에서 안양 도서관의 '대출중' 줄을 누르면 연다 (의왕 예약 시트와 같은 모양).
// 누구 이름으로(가족 계정 아바타), 남은 예약 수, 반납예정일·먼저 예약한 사람 → '예약 신청'을 한 번 눌러야 보낸다.
// 성공: 신청 기록 + 알림함 + 내 서재 새로 읽기(예약 목록, 도착·찾아갈 기한 알림은 내 서재 예약현황에서). 실패: 이유 + 홈페이지(앱 안 브라우저).
// 읽을 목록 책은 이 칩이 버튼이 아니다 (loanRule.anyangReserve 가 비움). 책 정보 시트의 '다른 방법'에서 사람이 고를 때만 온다.
import { duplicateWarnings, siteName, type ApplyLogEntry, type LibraryAccount } from '../../src/core/account.ts';
import type { AppliedBook } from '../../src/core/notify.ts';
import type { Rules } from '../../src/core/quota.ts';
import type { BookCandidate } from '../../src/core/types.ts';
import { ANYANG_RESERVE_NOTES, reserveAccountRows, reserveCopyOf, reserveFailHelp, type ReserveResult } from '../../src/sources/anyang-reserve.ts';
import type { Availability } from './api.ts';
import type { SessionExpired } from './library.ts';
import { bookLine } from './book-row.ts';
import { mascot } from './mascot.ts';

export interface AyReserveDeps {
  esc: (s: unknown) => string;
  md: (iso: string) => string;
  libName: (id: string) => string;
  today: () => string;
  rules: Rules;
  /** 안양 계정들 (의왕 계정 빼고) */
  accounts: () => LibraryAccount[];
  activeId: () => string | null;
  avatar: (id: string, nickname: string) => string;
  openSheet: (html: string, opts?: { center?: boolean }) => void;
  closeSheet: () => void;
  sheetOpen: () => boolean;
  applyLog: () => ApplyLogEntry[];
  addApplyLog: (e: ApplyLogEntry & { id: string; accountName: string; libraryName: string; pickupName: string | null; message: string; test: boolean; unsure?: boolean }) => void;
  notifyApplied: (items: AppliedBook[]) => void;
  refreshAccount: (id: string) => void;
  setSessionState: (id: string, s: 'ok' | 'expired', e?: SessionExpired) => void;
  send: (acc: LibraryAccount, copy: { bookKey: string; regNo: string }) => Promise<ReserveResult>;
  /** 홈페이지 화면을 앱 안 브라우저로 (로그인한 채로) */
  openSite: (acc: LibraryAccount, url: string) => void;
  /** 안양 계정이 없을 때 계정 추가 화면으로 */
  addAccount: () => void;
  isSessionExpired: (e: unknown) => e is SessionExpired;
  newId: () => string;
}

interface State {
  book: BookCandidate;
  a: Availability;
  libraryId: string;
  accountId: string | null;
  busy: boolean;
  result: (ReserveResult & { help: string | null }) | null;
}

let st: State | null = null;
let deps: AyReserveDeps | null = null;

export function openAnyangReserve(book: BookCandidate, a: Availability, libraryId: string, d: AyReserveDeps) {
  deps = d;
  const accs = d.accounts();
  const act = d.activeId();
  st = { book, a, libraryId, accountId: accs.find((x) => x.id === act)?.id ?? accs[0]?.id ?? null, busy: false, result: null };
  render();
}

function render() {
  const s = st;
  const d = deps;
  if (!s || !d) return;
  const { esc, md } = d;
  const name = d.libName(s.libraryId);
  const accs = d.accounts();
  if (!accs.length) {
    d.openSheet(
      `<div class="sheet-head">${mascot('read', 64)}<div><p class="sheet-kicker">${esc(name)} · 대출예약</p><h2>안양 계정이 필요해요</h2></div></div>
      <p class="note">대출예약은 안양시 도서관 회원으로 신청해요. 안양 계정을 추가하고 로그인하면 앱 안에서 바로 예약할 수 있어요.</p>
      <div class="sheet-actions"><button class="btn" data-sheet="close">닫기</button><button class="btn primary" data-ay-act="add">안양 계정 추가</button></div>`,
      { center: true },
    );
    document.querySelector<HTMLElement>('#sheet [data-ay-act="add"]')!.onclick = () => {
      d.closeSheet();
      d.addAccount();
    };
    return;
  }
  const acc = accs.find((x) => x.id === s.accountId) ?? accs[0]!;
  s.accountId = acc.id;
  const h = s.a.holdings.find((x) => x.libraryId === s.libraryId);
  const copy = reserveCopyOf(h);
  if (s.result) {
    const r = s.result;
    d.openSheet(
      `<div class="sheet-head">${mascot(r.ok ? 'happy' : 'sleepy', 64)}<div><p class="sheet-kicker">${esc(acc.nickname)} · ${esc(name)}</p><h2>${r.ok ? '대출예약 됐어요' : r.why === 'unsure' ? '대출예약 결과를 확인하지 못했어요' : '대출예약이 안 됐어요'}</h2></div></div>
      <p><b>${esc(s.book.title)}</b></p>
      <p class="${r.ok ? 'note' : 'warn-line'}">도서관 안내: ${esc(r.message)}</p>
      ${
        r.ok
          ? `<p class="note">책이 돌아오면 도서관이 문자로 알려 줘요. ${esc(name)}에서 정해진 날까지 빌려요.</p>
             <p class="meta">내 서재의 ${esc(acc.nickname)} 예약 목록에서 볼 수 있고, 도착하면 앱도 찾아갈 기한과 함께 알려 드려요</p>`
          : `${r.help ? `<p class="note">${esc(r.help)}</p>` : ''}${r.why === 'unsure' ? '' : '<p class="meta">홈페이지 화면을 앱 안에서 열면 로그인한 채로 직접 할 수 있어요</p>'}`
      }
      <div class="sheet-actions">${r.ok || r.why === 'unsure' ? '<a class="btn" href="#records" data-sheet="close">내 서재 보기</a>' : '<button class="btn" data-ay-act="site">홈페이지에서 하기</button>'}<button class="btn primary" data-sheet="close">확인</button></div>`,
      { center: true },
    );
    document.querySelector<HTMLElement>('#sheet [data-ay-act="site"]')?.addEventListener('click', () => {
      d.closeSheet();
      d.openSite(acc, s.a.links.anyangSearch);
    });
    return;
  }
  const rows = reserveAccountRows(accs, d.today(), d.rules);
  const mine = rows.find((r) => r.id === acc.id)!;
  const dups = duplicateWarnings(s.book, acc.id, accs, d.applyLog().filter((e) => e.ok));
  const blocks = [...mine.blocks, ...(copy || !h?.items?.length ? [] : ['이 도서관 책엔 예약 버튼이 없어요 (예약불가 자료)'])];
  const leftText = (left: number | null) => (left === null ? '' : left > 0 ? `${left}권 남음` : '다 씀');
  const chips =
    accs.length > 1
      ? `<div class="chips acc-chips" role="radiogroup" aria-label="안양 도서관 계정, 누구 이름으로">${accs
          .map((x) => {
            const r = rows.find((y) => y.id === x.id)!;
            const note = x.sessionState === 'expired' ? '로그인 필요' : leftText(r.left);
            return `<button class="chip ${x.id === acc.id ? 'on' : ''}" role="radio" aria-checked="${x.id === acc.id}" data-ay-acc="${esc(x.id)}">${d.avatar(x.id, x.nickname)}<small class="chip-note">${siteName(x)}</small> ${esc(x.nickname)}${note ? ` <small class="chip-note">${esc(note)}</small>` : ''}</button>`;
          })
          .join('')}</div>`
      : `<p class="meta">계정 ${d.avatar(acc.id, acc.nickname)}${siteName(acc)} · ${esc(acc.nickname)}${acc.sessionState === 'expired' ? ' · 로그인이 풀려 있어 신청할 때 다시 로그인해요' : ''}</p>`;
  const waiting = copy?.reservations ?? h?.waiting;
  const due = copy?.dueDate ?? h?.earliestDue ?? null;
  const canSend = !s.busy && !blocks.length && (!!copy || !h?.items?.length);
  d.openSheet(`<div class="sheet-head">${mascot('read', 64)}<div><p class="sheet-kicker">안양 ${esc(name)}</p><h2>대출예약 신청</h2></div></div>
    <p>${bookLine(s.book, esc)}</p>
    ${accs.length > 1 ? '<p class="meta">누구 이름으로 예약할까요?</p>' : ''}
    ${chips}
    <dl class="confirm">
      <div><dt>도서관</dt><dd>${esc(name)}${copy?.callNo ? ` <span class="spine">${esc(copy.callNo)}</span>` : ''}</dd></div>
      ${due ? `<div><dt>반납예정</dt><dd>${md(due)}${due < d.today() ? ' (연체 중)' : ''}${waiting != null ? ` · 먼저 예약 ${waiting}명` : ''}</dd></div>` : ''}
      <div><dt>남은 예약</dt><dd>${mine.left === null ? '내 서재를 아직 안 읽어서 몰라요' : `${mine.left}권 (1인 ${d.rules.reservationMax}권)`}</dd></div>
      <div><dt>빌리는 곳</dt><dd>${esc(name)} (예약한 책은 책이 있는 도서관에서 빌려요)</dd></div>
    </dl>
    ${blocks.map((b) => `<p class="block-line">${esc(b)}</p>`).join('')}
    ${blocks.length && rows.some((r) => r.id !== acc.id && (r.left ?? 1) > 0 && !r.blocks.length) ? '<p class="meta">다른 가족 이름을 골라 예약할 수 있어요</p>' : ''}
    ${dups.map((x) => `<p class="warn-line">${esc(x)}</p>`).join('')}
    ${!copy && !h?.items?.length ? '<p class="meta">이 도서관 책의 등록번호를 몰라서 홈페이지 화면으로 예약해요</p>' : ''}
    <p class="meta">${ANYANG_RESERVE_NOTES.map(esc).join(' · ')}</p>
    <div class="sheet-actions"><button class="btn" data-sheet="close">닫기</button>${
      copy
        ? `<button class="btn primary" data-ay-act="send" ${canSend ? '' : 'disabled'}>${s.busy ? '신청하는 중' : `예약 신청 · ${esc(name.replace(/도서관$/, ''))}`}</button>`
        : `<button class="btn primary" data-ay-act="site" ${canSend ? '' : 'disabled'}>홈페이지에서 예약</button>`
    }</div>`);
  const sheet = document.querySelector<HTMLElement>('#sheet')!;
  // 고른 가족이 칩 줄 밖(가로 스크롤)에 있으면 보이게
  sheet.querySelector<HTMLElement>('.chip.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  sheet.querySelectorAll<HTMLElement>('[data-ay-acc]').forEach((b) => {
    b.onclick = () => {
      s.accountId = b.dataset.ayAcc!;
      render();
    };
  });
  sheet.querySelector<HTMLElement>('[data-ay-act="send"]')?.addEventListener('click', () => void send());
  sheet.querySelector<HTMLElement>('[data-ay-act="site"]')?.addEventListener('click', () => {
    d.closeSheet();
    d.openSite(acc, s.a.links.anyangSearch);
  });
}

async function send() {
  const s = st;
  const d = deps;
  if (!s || !d || s.busy) return;
  const acc = d.accounts().find((x) => x.id === s.accountId);
  const copy = reserveCopyOf(s.a.holdings.find((x) => x.libraryId === s.libraryId));
  if (!acc || !copy) return;
  s.busy = true;
  render();
  let r: ReserveResult;
  try {
    r = await d.send(acc, copy);
    d.setSessionState(acc.id, 'ok');
  } catch (e) {
    if (d.isSessionExpired(e)) {
      d.setSessionState(acc.id, 'expired', e);
      r = { ok: false, message: `로그인이 안 됐어요 (${e.autoLoginFailed ?? '로그인이 풀렸어요'})`, why: 'login', loginRequired: true };
    } else r = { ok: false, message: (e as Error).message || '보내지 못했어요', why: 'server', loginRequired: false };
  }
  s.result = { ...r, help: r.ok ? null : reserveFailHelp(r.why, d.rules.reservationMax) };
  const name = d.libName(s.libraryId);
  d.addApplyLog({
    id: d.newId(),
    accountId: acc.id,
    accountName: acc.nickname,
    title: s.book.title,
    isbn13: s.book.isbn13,
    at: new Date().toISOString(),
    ok: r.ok,
    kind: 'reservation',
    libraryName: name,
    pickupName: null,
    message: r.message,
    test: false,
    ...(r.why === 'unsure' && { unsure: true }),
  });
  if (r.ok) {
    d.notifyApplied([{ title: s.book.title, who: acc.nickname, from: null, to: name, arrival: null, kind: 'reservation' }]);
    d.refreshAccount(acc.id);
  } else if (r.why === 'unsure') d.refreshAccount(acc.id);
  s.busy = false;
  if (d.sheetOpen() && st === s) render();
}
