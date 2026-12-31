// 안양 대출예약 (앱 안에서, 순수 함수). 대출중인 안양 도서관 줄을 누르면 쓰는 값들.
//
// 조사 (2026-12-19, 로그인 없이 공개 화면만, 실제 예약은 보내지 않음):
// - 소장정보 표의 '대출예약' 버튼: onclick="reservationApplyProc('bookKey','regNo')" (권마다, 대출중·상호대차중 권에만 있음.
//   스마트도서관 "대출중 (예약불가)" 권에는 버튼 없음)
// - 검색 결과 화면 스크립트: confirm("대출예약을 하시겠습니까?") → $.ajax POST /loan/reservationApplyProc.do
//   data { bookKey, regNo }, dataType json → alert(data.msg) 뒤 새로고침. 팝업·수령처·가족회원 칸은 없다
//   (예약한 책은 그 책이 있는 도서관에서 빌린다. 가족 이름으로 하려면 그 가족 계정으로 로그인해서 보낸다)
// - 규정 (이용안내 > 대출/반납/예약): 1인 2권, 대출중인 책만 (대출가능 도서는 예약 불가),
//   가족회원은 가족 구성원이 대출중인 책은 예약 불가. 예약 현황·취소는 내 서재 예약현황(reservationStatusList.do).
// 응답 문구는 실제로 보내 봐야 안다 → 문구로 성공/실패와 이유를 가르고, 디버그 기록엔 구조(키·판단·길이)만 남긴다.
import { accountQuota, unreadList, type LibraryAccount } from '../core/account.ts';
import { libraryById } from '../core/libraries.ts';
import { RULES, type Rules } from '../core/quota.ts';
import type { CopyRef, LibraryHolding } from '../core/types.ts';
import { ANYANG_HOST, RESERVATION_URL, parseApplyResult } from './anyang-mypage.ts';

export const ANYANG_RESERVE_URL = RESERVATION_URL;
/** 홈페이지 검색 결과 화면 (예약 버튼이 있는 곳) */
export const ANYANG_RESERVE_REFERER = `${ANYANG_HOST}/intro/menu/10003/program/30001/searchResultList.do`;

/** 대출/반납/예약 안내의 예약 규정 (권수는 config/rules.json 의 reservationMax) */
export const ANYANG_RESERVE_NOTES = ['대출중인 책만 예약돼요', '가족이 빌리고 있는 책은 예약이 안 돼요', '책이 돌아오면 도서관이 문자로 알려 줘요'];

const isAnyang = (id: string) => {
  const l = libraryById(id);
  return l ? l.city === 'anyang' : !id.startsWith('unlisted:') && !id.startsWith('uiwang');
};

/** 그 도서관에서 예약할 권: 예약 버튼이 있는 대출중 권 중 먼저 예약한 사람이 적고 반납예정일이 이른 것 */
export function reserveCopyOf(h: LibraryHolding | undefined): CopyRef | null {
  const items = (h?.items ?? []).filter((c) => c.state === 'onLoan' && c.reserve && c.bookKey && c.regNo);
  if (!items.length) return null;
  return [...items].sort((a, b) => (a.reservations ?? 0) - (b.reservations ?? 0) || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))[0]!;
}

/**
 * 대출예약 칩을 버튼으로 만들 안양 도서관: 대출중(그 도서관에 대출가능한 권 없음)이고 예약 버튼이 있는 권이 있다.
 * 스마트도서관 "대출중 (예약불가)" 처럼 버튼이 없는 곳은 뺀다 (권 식별자가 없으면 앱이 보낼 수도 없다).
 */
export function anyangReservableIds(holdings: LibraryHolding[]): string[] {
  return holdings.filter((h) => h.state === 'onLoan' && isAnyang(h.libraryId) && !!reserveCopyOf(h)).map((h) => h.libraryId);
}

export interface ReservePlan {
  url: string;
  method: 'POST';
  fields: { bookKey: string; regNo: string };
  referer: string;
}

/** 홈페이지 버튼과 같은 요청 */
export function anyangReservePlan(copy: Pick<CopyRef, 'bookKey' | 'regNo'>): ReservePlan {
  return { url: ANYANG_RESERVE_URL, method: 'POST', fields: { bookKey: copy.bookKey, regNo: copy.regNo }, referer: ANYANG_RESERVE_REFERER };
}

/** 실패 이유 갈래 (사람 말 안내를 고르는 데만 쓴다) */
export type ReserveWhy = 'done' | 'limit' | 'already' | 'available' | 'family' | 'suspended' | 'notAllowed' | 'login' | 'server' | /** 보냈는데 들어갔는지 모름 */ 'unsure' | 'unknown';

export interface ReserveResult {
  ok: boolean;
  /** 도서관이 준 문구 (화면에만, 디버그 기록엔 넣지 않음) */
  message: string;
  why: ReserveWhy;
  loginRequired: boolean;
}

/** 도서관 문구 → 갈래 */
export function classifyReserve(message: string, ok: boolean): ReserveWhy {
  if (ok) return 'done';
  const m = message.replace(/\s+/g, ' ');
  if (/로그인/.test(m)) return 'login';
  if (/가족/.test(m)) return 'family';
  if (/이미|중복|기\s*예약|예약\s*중인|신청\s*한\s*자료/.test(m)) return 'already';
  if (/초과|권수|한도|\d\s*권\s*까지|더\s*이상/.test(m)) return 'limit';
  if (/대출\s*가능|비치\s*중|대출가능한/.test(m)) return 'available';
  if (/정지|연체/.test(m)) return 'suspended';
  if (/불가|할\s*수\s*없|없는\s*자료|제한/.test(m)) return 'notAllowed';
  if (/오류|에러|error|exception/i.test(m)) return 'server';
  return 'unknown';
}

/** 응답 (JSON {msg} 또는 alert 가 든 HTML) → 결과 */
export function parseReserveResult(body: string, status = 200): ReserveResult {
  // 5xx 나 문구 없는 응답은 신청이 들어갔는지 알 수 없다
  if (status >= 400) return { ok: false, message: `도서관 서버 오류 (HTTP ${status})`, why: status >= 500 ? 'unsure' : 'server', loginRequired: false };
  const r = parseApplyResult(body);
  if (r.loginRequired) return { ok: false, message: r.message, why: 'login', loginRequired: true };
  return { ok: r.ok, message: r.message, why: r.unclear ? 'unsure' : classifyReserve(r.message, r.ok), loginRequired: false };
}

/** 실패했을 때 무엇을 하면 되는지 (가족이 읽을 쉬운 말) */
export function reserveFailHelp(why: ReserveWhy, max: number): string {
  switch (why) {
    case 'limit':
      return `예약은 한 사람에 ${max}권까지예요. 내 서재에서 다른 예약을 취소하거나 다른 가족 이름으로 해 보세요.`;
    case 'already':
      return '이미 예약했거나 빌린 책이에요. 내 서재의 예약 목록을 확인해 보세요.';
    case 'available':
      return '그사이 책이 돌아와 대출가능해졌어요. 다시 찾아서 상호대차를 신청하거나 직접 빌리러 가요.';
    case 'family':
      return '가족이 빌리고 있는 책은 예약할 수 없어요.';
    case 'suspended':
      return '연체·대출 정지 중에는 예약이 안 돼요. 책을 먼저 반납해요.';
    case 'login':
      return '로그인이 풀렸어요. 다시 로그인한 뒤 해 보세요.';
    case 'unsure':
      return '예약이 들어갔는지 알 수 없어요. 또 누르기 전에 내 서재의 예약 목록을 먼저 확인해 주세요.';
    case 'server':
      return '도서관 홈페이지가 응답하지 않았어요. 잠시 뒤 다시 해 보거나 홈페이지에서 해 보세요.';
    default:
      return '홈페이지 화면을 앱 안에서 열면 로그인한 채로 직접 예약할 수 있어요.';
  }
}

/** 디버그 기록용 응답 구조 (문구·개인 값 없이): "json 키 msg · 판단 실패(limit) · 문구 23자" */
export function reserveResultShape(body: string, r: ReserveResult): string {
  let form = 'html';
  try {
    const j = JSON.parse(body) as unknown;
    form = j && typeof j === 'object' ? `json 키 ${Object.keys(j as object).sort().join(',') || '없음'}` : 'json 값';
  } catch {
    if (!/<[a-z]/i.test(body)) form = 'text';
  }
  return `${form} · 판단 ${r.ok ? '성공' : `실패(${r.why})`} · 문구 ${r.message.length}자 · 응답 ${body.length}자`;
}

/** 계정 한 명의 예약 가능 여부 (시트의 '누구 이름으로' 칩 옆) */
export interface ReserveAccountRow {
  id: string;
  nickname: string;
  /** 남은 예약 수. 내 서재를 아직 못 읽었으면 null */
  left: number | null;
  /** 지금 이 계정으로 못 하는 이유 */
  blocks: string[];
}

/** 안양 계정마다 남은 예약 수와 막는 이유 (규정 rules.reservationMax, 연체·정지) */
export function reserveAccountRows(accounts: LibraryAccount[], today: string, rules: Rules = RULES): ReserveAccountRow[] {
  return accounts.map((a) => {
    if (!a.status) return { id: a.id, nickname: a.nickname, left: null, blocks: [] };
    const q = accountQuota(a.status, today, rules);
    return { id: a.id, nickname: a.nickname, left: unreadList(a.status, 'reservations') ? null : q.reservationLeft, blocks: q.reservationBlocks };
  });
}

/** 검색 결과 화면 스크립트의 reservationApplyProc → 보내는 주소·칸 이름 (사이트가 바뀌었는지 테스트로 확인) */
export function parseReserveScript(html: string): { url: string; fields: string[]; confirm: string | null } | null {
  const fn = html.match(/function\s+reservationApplyProc\s*\([^)]*\)\s*\{([\s\S]*?)\n\s*\}\s*\n/)?.[1] ?? html.match(/function\s+reservationApplyProc[\s\S]{0,1200}/)?.[0];
  if (!fn) return null;
  const url = fn.match(/url\s*:\s*["']([^"']+\.do)["']/)?.[1];
  if (!url) return null;
  const data = fn.match(/data\s*:\s*\{([\s\S]*?)\}/)?.[1] ?? '';
  const fields = [...data.matchAll(/["']?(\w+)["']?\s*:/g)].map((m) => m[1]!);
  return { url: url.startsWith('http') ? url : `${ANYANG_HOST}${url}`, fields, confirm: fn.match(/confirm\(\s*["']([^"']+)["']/)?.[1] ?? null };
}
