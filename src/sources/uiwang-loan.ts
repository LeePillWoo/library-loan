// 의왕시 도서관(www.uwlib.or.kr) 무인예약대출·도서예약 — 순수 함수 (폰이 받아 온 HTML 을 읽는다).
// 조사 기록: docs/VERIFY.md '의왕 무인예약대출'. 공개 화면(로그인 전)으로 확인한 것:
// - 검색 결과의 fnCollectionBookList(bookKey, recKey, publishFormCode, libCode, isbn, setYn) 가
//   POST /jungang/search/include/collectionBookList.do 로 권별 표(도서관·상태·청구기호·등록번호·반납예정일·서비스)를 받는다.
// - 표의 줄 class = 도서관 관리코드(MA 중앙, MB 내손글마루, MC 글로벌 …) + loanY(대출가능)/loanN.
// - 서비스 칸: 글로벌·내손 대출가능 권엔 '무인예약신청', 대출중 권엔 '도서예약신청' 버튼. 로그인 전엔 alert('로그인 후 …')만 있다.
// - 로그인 뒤 버튼(사이트 스크립트 kolaseek.js): fnUnmannedApplyPop(manageCode, regNo) → /unmanned/unmannedApplyPop.do 팝업,
//   fnLoanReservationApply(regCode, regNo, manageCode, publishFormCode) → POST /loan/reservationApplyProc.do (JSON {msg}).
// 로그인 뒤 실제 버튼·팝업 구조는 아직 못 봤다 → 버튼은 onclick 함수 이름으로, 팝업은 일반 폼으로 읽고 구조는 디버그 기록에 남긴다.
import { dotDate, text } from './html.ts';
import { closureOn, type LibInfo } from '../core/libinfo.ts';
import { libraryById } from '../core/libraries.ts';
import { UIWANG_RULES } from '../core/quota.ts';
import { buildAction, type ActionKind, type BuiltAction } from './anyang-actions.ts';
import { isRefusal, resultFlag } from './anyang-mypage.ts';

export const UW_HOST = 'https://www.uwlib.or.kr';

export const UW_PAGES = {
  login: `${UW_HOST}/intro/program/memberLogin.do`,
  myInfo: `${UW_HOST}/jungang/menu/10129/program/30022/mypage/myInfo.do`,
  loans: `${UW_HOST}/jungang/menu/10131/program/30023/mypage/loanStatusList.do`,
  reservations: `${UW_HOST}/jungang/menu/10132/program/30024/mypage/reservationStatusList.do`,
  /** 지난 대출 이력 (메뉴 '대출이력', 안양과 같은 솔루션) */
  loanHistory: `${UW_HOST}/jungang/menu/10133/program/30025/mypage/loanHistoryList.do`,
  collection: `${UW_HOST}/jungang/search/include/collectionBookList.do`,
  search: `${UW_HOST}/jungang/program/searchResultList.do`,
  unmannedGuideGlobal: `${UW_HOST}/global/menu/10354/contents/40077/contents.do`,
  unmannedGuideNaeson: `${UW_HOST}/naeson/menu/10214/contents/40061/contents.do`,
} as const;

/** 로그인 화면 주소 (로그인 뒤 내 정보로 돌아오게) */
export const uwLoginUrl = () => `${UW_PAGES.login}?returnUrl=${encodeURIComponent(btoa('/jungang/program/mypage/myInfo.do'))}`;

export const isUiwangUrl = (url: string) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (u.host === 'www.uwlib.or.kr' || u.host === 'uwlib.or.kr');
  } catch {
    return false;
  }
};

/** 무인예약대출 기기가 있는 도서관 (관리코드 → 앱 도서관 id) */
export const UNMANNED: Record<string, { libraryId: string; short: string; machine: string; guide: string }> = {
  MB: { libraryId: 'uiwang-naeson', short: '내손', machine: '내손도서관 현관 앞 (내손초등학교 쪽)', guide: UW_PAGES.unmannedGuideNaeson },
  MC: { libraryId: 'uiwang-global', short: '글로벌', machine: '글로벌도서관 1층 입구', guide: UW_PAGES.unmannedGuideGlobal },
};
export const unmannedByLibrary = (libraryId: string) => Object.entries(UNMANNED).find(([, v]) => v.libraryId === libraryId)?.[0] ?? null;

/** 의왕 관리코드 → 앱 도서관 id (설정에 있는 곳만) */
export const UW_MANAGE: Record<string, string> = {
  MA: 'uiwang-jungang',
  MB: 'uiwang-naeson',
  MC: 'uiwang-global',
  MD: 'uiwang-ojeon',
  ME: 'uiwang-bugok',
  MF: 'uiwang-naeson-chaek',
  MG: 'uiwang-cheonggye-cham',
  MH: 'uiwang-cheonggye-sup',
  MJ: 'uiwang-poil',
  MK: 'uiwang-baegun',
  ML: 'uiwang-wangsong',
  NH: 'uiwang-oktalsaem',
};
export const manageCodeOf = (libraryId: string) => Object.entries(UW_MANAGE).find(([, id]) => id === libraryId)?.[0] ?? null;

/** 무인예약대출 규정 (안내 화면, 2026-12-19). 권수·대출 일수는 config/rules.json 의 uiwang 칸 */
export const UNMANNED_RULES = {
  max: UIWANG_RULES.unmannedMax!,
  /** 전날 17시 ~ 오늘 17시 신청분을 17시에 넣고, 다음 날 17시까지 보관 */
  loadHour: 17,
  noShowBan: '3개월 안에 3번 안 찾아가면 90일 동안 못 써요 (가족 포함)',
  loanDays: UIWANG_RULES.loanDays,
};
/** 의왕 도서예약 규정 (config/rules.json 의 uiwang 칸) */
export const UW_RESERVE_RULES = { max: UIWANG_RULES.reservationMax, perBook: UIWANG_RULES.reservationPerBook!, keepOpenDays: UIWANG_RULES.reservationKeepOpenDays! };

/** 검색 결과 한 권의 권별 표를 받을 값 (fnCollectionBookList 인자) */
export interface UwRef {
  bookKey: string;
  recKey: string;
  publishFormCode: string;
  libCode: string;
  isbn: string;
  setYn: string;
}

/** 검색 결과 조각에서 fnCollectionBookList('…', …) 인자를 읽는다 */
export function parseUwRef(html: string): UwRef | null {
  const m = html.match(/fnCollectionBookList\(\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'\s*\)/);
  if (!m) return null;
  return { bookKey: m[1]!, recKey: m[2]!, publishFormCode: m[3]!, libCode: m[4]!, isbn: m[5]!, setYn: m[6]! };
}

export const collectionForm = (r: UwRef): Record<string, string> => ({ recKey: r.recKey, publishFormCode: r.publishFormCode, libCode: r.libCode, isbn: r.isbn, setYn: r.setYn });

export type UwService =
  | { kind: 'unmanned'; manageCode: string; regNo: string }
  | { kind: 'reserve'; fn: string; regCode: string; regNo: string; manageCode: string; publishFormCode: string }
  | { kind: 'login'; label: string }
  | { kind: 'other'; label: string }
  | { kind: 'none' };

export interface UwRow {
  manageCode: string;
  libraryId: string | null;
  library: string;
  room: string;
  loanable: boolean;
  statusText: string;
  callNo: string;
  regNo: string;
  dueDate: string | null;
  reservations: number | null;
  reservationMax: number | null;
  service: UwService;
}

const args = (s: string) => [...s.matchAll(/'([^']*)'|(-?\d+)/g)].map((m) => m[1] ?? m[2]!);

/** 서비스 칸 → 무인예약/예약 버튼 (로그인 뒤엔 함수 이름, 전엔 로그인 안내) */
export function parseService(cell: string): UwService {
  const btn = cell.match(/<button[^>]*onclick="([^"]*)"[^>]*>([\s\S]*?)<\/button>/);
  if (!btn) return { kind: 'none' };
  const onclick = btn[1]!;
  const label = text(btn[2]!);
  const un = onclick.match(/fnUnmanned\w*\(([^)]*)\)/);
  if (un) {
    const [manageCode, regNo] = args(un[1]!);
    if (manageCode && regNo) return { kind: 'unmanned', manageCode, regNo };
  }
  const rv = onclick.match(/(fn\w*Reservation\w*)\(([^)]*)\)/);
  if (rv) {
    const [regCode, regNo, manageCode, publishFormCode] = args(rv[2]!);
    if (regNo && manageCode) return { kind: 'reserve', fn: rv[1]!, regCode: regCode ?? '', regNo, manageCode, publishFormCode: publishFormCode ?? 'BO' };
  }
  if (/로그인/.test(onclick)) return { kind: 'login', label };
  return { kind: 'other', label };
}

/** 권별 표 (collectionBookList.do 응답) */
export function parseUiwangCollection(html: string): UwRow[] {
  const out: UwRow[] = [];
  for (const m of html.matchAll(/<tr class="([A-Z]{2})\s+loan([YN])"[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cells = [...m[3]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1]!);
    if (cells.length < 7) continue;
    const libCell = cells[0]!;
    const library = text(libCell.match(/<strong>([\s\S]*?)<\/strong>/)?.[1] ?? '').replace(/^\[|\]$/g, '');
    const room = text(libCell.replace(/<strong>[\s\S]*?<\/strong>/, '')).replace(/^\[[^\]]*\]/, '').trim();
    const status = text(cells[1]!);
    const rv = status.match(/예약\s*:\s*(\d+)\s*명\s*\/\s*(\d+)\s*명/);
    out.push({
      manageCode: m[1]!,
      libraryId: UW_MANAGE[m[1]!] ?? null,
      library,
      room,
      loanable: m[2] === 'Y',
      statusText: status.replace(/예약\s*:.*$/, '').trim(),
      callNo: text(cells[2]!.replace(/<button[\s\S]*?<\/button>/g, '')),
      regNo: text(cells[3]!),
      dueDate: dotDate(text(cells[5]!).replace(/-/g, '.')) ?? null,
      reservations: rv ? Number(rv[1]) : null,
      reservationMax: rv ? Number(rv[2]) : null,
      service: parseService(cells[6]!),
    });
  }
  return out;
}

/** 무인예약할 권: 그 기기 도서관의 대출가능 권 중 무인예약 버튼이 있는 첫 권 */
export function unmannedCopy(rows: UwRow[], manageCode: string): UwRow | null {
  return rows.find((r) => r.manageCode === manageCode && r.loanable && r.service.kind === 'unmanned') ?? null;
}
/** 예약할 권: 그 도서관 대출중 권 중 예약 버튼이 있고 예약 자리가 남은 권 (반납예정일 빠른 순) */
export function reserveCopy(rows: UwRow[], manageCode: string): UwRow | null {
  return (
    rows
      .filter((r) => r.manageCode === manageCode && !r.loanable && r.service.kind === 'reserve')
      .filter((r) => r.reservations == null || r.reservationMax == null || r.reservations < r.reservationMax)
      .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))[0] ?? null
  );
}
/** 표에 로그인 안내 버튼만 있으면 = 로그인 안 된 상태로 받은 것 */
export const collectionLoggedOut = (rows: UwRow[]) => rows.some((r) => r.service.kind === 'login') && !rows.some((r) => r.service.kind === 'unmanned' || r.service.kind === 'reserve');

export const unmannedPopupUrl = (manageCode: string, regNo: string) =>
  `${UW_HOST}/unmanned/unmannedApplyPop.do?regNo=${encodeURIComponent(regNo)}&manageCode=${encodeURIComponent(manageCode)}`;
export const UW_RESERVE_URL = `${UW_HOST}/loan/reservationApplyProc.do`;
export const UW_RESERVE_URL2 = `${UW_HOST}/loan/loanReservationApplyProc.do`;

/** 팝업 폼을 일반적으로 읽는다 (구조를 모름). 보낼 주소·숨은 값·고를 칸·동의 칸·안내 글 */
export interface UwForm {
  action: string | null;
  method: 'GET' | 'POST';
  fields: Record<string, string>;
  /** 값을 사람이 골라야 하는 칸 (기본값 없는 select·radio) */
  choices: Array<{ name: string; options: Array<{ value: string; label: string }> }>;
  /** 동의 체크 칸 (켜서 보낸다: 사용자가 확인 화면에서 안내를 보고 '신청'을 누름) */
  agrees: string[];
  /** 화면 안내 (alert·보관 기간 등) */
  messages: string[];
  /** 폼을 보내는 스크립트 함수 이름 (예: fnUnmannedApplyProc) */
  submitFn: string | null;
}

export function parseUwForm(html: string, base = UW_HOST): UwForm {
  const formM = html.match(/<form\b([^>]*)>([\s\S]*?)<\/form>/i);
  const attrs = formM?.[1] ?? '';
  const body = formM?.[2] ?? html;
  const attr = (s: string, n: string) => s.match(new RegExp(`\\b${n}\\s*=\\s*"([^"]*)"`, 'i'))?.[1] ?? s.match(new RegExp(`\\b${n}\\s*=\\s*'([^']*)'`, 'i'))?.[1] ?? null;
  const fields: Record<string, string> = {};
  const agrees: string[] = [];
  const radios = new Map<string, Array<{ value: string; label: string; checked: boolean }>>();
  for (const m of body.matchAll(/<input\b([^>]*)>/gi)) {
    const a = m[1]!;
    const name = attr(a, 'name');
    if (!name) continue;
    const type = (attr(a, 'type') ?? 'text').toLowerCase();
    const value = attr(a, 'value') ?? '';
    if (type === 'checkbox') {
      if (/agree|동의|chk/i.test(name)) agrees.push(name);
      else if (/\bchecked\b/i.test(a)) fields[name] = value || 'on';
    } else if (type === 'radio') {
      const list = radios.get(name) ?? [];
      list.push({ value, label: value, checked: /\bchecked\b/i.test(a) });
      radios.set(name, list);
    } else if (type !== 'button' && type !== 'submit' && type !== 'image') fields[name] = value;
  }
  const choices: UwForm['choices'] = [];
  for (const [name, list] of radios) {
    const on = list.find((r) => r.checked);
    if (on) fields[name] = on.value;
    else if (list.length === 1) fields[name] = list[0]!.value;
    else choices.push({ name, options: list.map(({ value, label }) => ({ value, label })) });
  }
  for (const m of body.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/gi)) {
    const name = attr(m[1]!, 'name');
    if (!name) continue;
    const opts = [...m[2]!.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)].map((o) => ({ value: attr(o[1]!, 'value') ?? text(o[2]!), label: text(o[2]!), selected: /\bselected\b/i.test(o[1]!) }));
    const real = opts.filter((o) => o.value);
    const sel = opts.find((o) => o.selected && o.value);
    if (sel) fields[name] = sel.value;
    else if (real.length === 1) fields[name] = real[0]!.value;
    else if (real.length) choices.push({ name, options: real.map(({ value, label }) => ({ value, label })) });
  }
  for (const m of body.matchAll(/<textarea\b([^>]*)>([\s\S]*?)<\/textarea>/gi)) {
    const name = attr(m[1]!, 'name');
    if (name) fields[name] = text(m[2]!);
  }
  // 보내는 곳: form action, 없으면 스크립트의 form.action = "…" / url: "…Proc.do"
  let action = attr(attrs, 'action');
  const scriptAction = html.match(/\.action\s*=\s*["']([^"']+)["']/)?.[1] ?? html.match(/url\s*:\s*["']([^"']*(?:Proc|Apply)[^"']*\.do)["']/)?.[1] ?? null;
  if (!action || action === '#' || /^javascript:/i.test(action)) action = scriptAction;
  const abs = action ? new URL(action, base).toString() : null;
  const method = ((attr(attrs, 'method') ?? 'post').toUpperCase() === 'GET' ? 'GET' : 'POST') as 'GET' | 'POST';
  const messages = [...html.matchAll(/alert\(\s*["']([^"']{2,160})["']\s*\)/g)].map((m) => m[1]!.replace(/\\n/g, ' ').trim());
  const plain = text(html.replace(/<script[\s\S]*?<\/script>/gi, ''));
  for (const s of plain.split(/(?<=[.다요])\s+/)) if (/보관|17시|신청\s*가능|초과|불가|정지|이미|미수령/.test(s) && s.length < 160) messages.push(s.trim());
  const submitFn = html.match(/onclick="\s*(fn\w*(?:Proc|Apply|Submit|Save)\w*)\s*\(/i)?.[1] ?? null;
  return { action: abs, method, fields, choices, agrees, messages: [...new Set(messages)].slice(0, 8), submitFn };
}

/** 팝업이 바로 안내만 띄우고 닫히는 경우 (예: 신청 불가) 그 안내 */
export function popupBlock(html: string): string | null {
  const a = [...html.matchAll(/alert\(\s*["']([^"']{2,160})["']\s*\)/g)].map((m) => m[1]!.replace(/\\n/g, ' ').trim());
  const closes = /self\.close\(\)|window\.close\(\)|history\.back\(\)/.test(html);
  const hasForm = /<form\b/i.test(html) && /<input\b/i.test(html);
  if (a.length && (closes || !hasForm)) return a[0]!;
  return null;
}

/** 신청 결과: JSON {msg} 또는 alert 글. 성공/실패 판단 */
export function parseUwResult(body: string): { ok: boolean; message: string; loginRequired: boolean; unclear?: boolean } {
  let msg = '';
  let told = true;
  let flag: boolean | null = null;
  try {
    const j = JSON.parse(body) as { msg?: string; message?: string; result?: string | boolean; success?: boolean };
    msg = String(j.msg ?? j.message ?? '');
    if (typeof j.success === 'boolean' && !msg) return { ok: j.success, message: j.success ? '신청됐어요' : '신청이 안 됐어요', loginRequired: false };
    flag = resultFlag(j.result ?? j.success);
  } catch {
    const said = [...body.matchAll(/alert\(\s*["']([^"']{2,200})["']\s*\)/g)].map((m) => m[1]!.replace(/\\n/g, ' ')).join(' / ');
    msg = said || text(body).slice(0, 200);
    told = !!said;
  }
  msg = msg.trim();
  const loginRequired = /로그인\s*후|로그인이\s*필요/.test(msg);
  // 문장마다 본다 (안양 parseApplyResult 와 같음): '신청이 완료되었습니다. 찾아가지 않으면 이용이 제한됩니다' 는 된 것
  const first = msg
    .split(/[.!\n]+|\s\/\s/)
    .map((m) => {
      if (/실패|불가|없습니다|초과|이미|정지|제한|오류|에러|않|못|로그인/.test(m)) return 'bad';
      return /신청(이)?\s*(완료|되었|됐)|예약(이)?\s*(완료|되었|됐)|접수|정상\s*처리|완료되었/.test(m) ? 'good' : '';
    })
    .find(Boolean);
  const ok = first === 'good';
  // 문구 없이 화면만 왔거나 모르는 문구면 됐는지 알 수 없다 → 실패라고 하지 않는다
  const unclear = !ok && !loginRequired && flag !== false && (!told || (!first && !isRefusal(msg)));
  return { ok, message: msg || '도서관이 아무 말도 하지 않았어요', loginRequired, ...(unclear && { unclear }) };
}

// ---------- 내 서재 (예약 현황에 무인예약도 나온다고 보고 일반적으로 읽는다) ----------

export type UnmannedState = 'requested' | 'loaded' | 'done' | 'cancelled';

/** 예약·무인예약 줄의 상태 글 → 단계. 모르면 requested */
export function unmannedState(status: string | null): UnmannedState {
  const s = status ?? '';
  if (/취소|거절|반려|미수령|만료/.test(s)) return 'cancelled';
  if (/대출완료|대출됨|수령완료|대출\s*처리/.test(s)) return 'done';
  if (/투입|보관|대출\s*대기|도착|비치|수령\s*대기|찾아/.test(s)) return 'loaded';
  return 'requested';
}

/** 무인예약 기기에 들어간 날 17시 → 다음 날 17시까지. 들어간 날을 모르면 오늘 */
export function unmannedPickupUntil(loadedOn: string): string {
  const [y, m, d] = loadedOn.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + 1)).toISOString().slice(0, 10);
}

/** 무인예약 신청 시각 → 기기에 들어가는 날 (17시 전이면 그날, 뒤면 다음 날. 휴관일은 다음 개관일). libraryId 를 주면 그 도서관 휴관일을 건너뛴다 */
export function unmannedLoadDay(at: Date, libraryId?: string | null, info?: LibInfo): string {
  const kst = new Date(at.getTime() + 9 * 3600_000);
  const lib = libraryId ? libraryById(libraryId) : undefined;
  const after = kst.getUTCHours() < UNMANNED_RULES.loadHour ? 0 : 1;
  const day = (n: number) => new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate() + n)).toISOString().slice(0, 10);
  for (let n = after; lib && n < after + 14; n++) if (!closureOn(lib, info, day(n))) return day(n);
  return day(after);
}

// ---------- 내 서재 버튼: 반납연기·예약 취소·무인예약 취소 (앱 안에서) ----------
// 조사(2026-12-19, 공개 안내 화면): '홈페이지 내서재 > 대출현황의 반납연기 버튼으로 연장'(권당 1회 7일, 대출 당일·연체·예약된 책 안 됨).
// 예약·무인예약은 '예약현황' 한 화면(마이페이지에 무인예약 현황 메뉴가 따로 없음). 무인예약은 기기에 넣기 전에만 취소된다.
// 로그인 뒤 화면은 아직 못 봤다 → 안양과 같은 솔루션으로 보고 같은 읽기(anyang-actions.ts buildAction)를 의왕 주소로만 쓴다.
// 확실히 못 채우면 보내지 않고 그 화면을 앱 안에서 연다. 가짜 fixture: tests/fixtures/uiwang-actions-*.html

/** 의왕에서 앱이 하는 내 서재 동작 (상호대차는 앱에서 안 함) */
export const UW_ACTION_KINDS: ActionKind[] = ['renew', 'cancelReservation', 'cancelUnmanned'];

/** 동작별로 버튼이 있는 의왕 내 서재 화면 */
export const UW_ACTION_PAGES: Record<ActionKind, string> = {
  renew: UW_PAGES.loans,
  cancelInterloan: UW_PAGES.reservations,
  cancelReservation: UW_PAGES.reservations,
  cancelUnmanned: UW_PAGES.reservations,
};

/** 의왕 화면 HTML → 보낼 요청. 의왕 주소(www.uwlib.or.kr, https)로만 */
export function buildUwAction(html: string, row: string | number, kind: ActionKind): BuiltAction {
  if (!UW_ACTION_KINDS.includes(kind)) return { ok: false, reason: '의왕 계정은 앱에서 상호대차를 하지 않아요' };
  return buildAction(html, row, kind, UW_ACTION_PAGES[kind], { allowUrl: (u) => isUiwangUrl(u) && u.startsWith(`${UW_HOST}/`) });
}
