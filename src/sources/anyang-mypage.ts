// 안양시 도서관 로그인 후 화면(내 서재) 파서. 순수 함수 — 폰(APK)에서 세션으로 받아 온 HTML 을 읽는다.
// 실제 계정 화면은 저장소에 없다(개인정보). 화면 구조를 모르므로 "머리글 → 값" 으로 표·목록을 일반적으로 읽고,
// 머리글 이름으로 칸을 찾는다. 사이트가 바뀌면 tests/fixtures/mypage-*.html (가짜 이름·번호)을 실제 구조에 맞춰 고친다.
import { dotDate, text } from './html.ts';

export const ANYANG_HOST = 'https://lib.anyang.go.kr';

/** 로그인 후에만 열리는 화면 (docs/VERIFY.md 3차) */
export const ANYANG_MYPAGE = {
  myInfo: `${ANYANG_HOST}/intro/menu/10074/program/30023/mypage/myInfo.do`,
  loans: `${ANYANG_HOST}/intro/menu/10076/program/30024/mypage/loanStatusList.do`,
  reservations: `${ANYANG_HOST}/intro/menu/10077/program/30025/mypage/reservationStatusList.do`,
  interloans: `${ANYANG_HOST}/intro/menu/10083/program/30027/mypage/libraryOneLillStatusList.do`,
  login: `${ANYANG_HOST}/intro/memberLogin.do`,
} as const;

/** 상호대차 신청 팝업 (홈페이지의 fnLibraryOneApplyPop 이 여는 창) */
export const interloanPopupUrl = (bookKey: string, regNo: string) =>
  `${ANYANG_HOST}/mutual/mutualLoanApplyPop.do?bookKey=${encodeURIComponent(bookKey)}&regNo=${encodeURIComponent(regNo)}`;
/** 예약 (홈페이지의 reservationApplyProc 이 보내는 곳, 응답은 JSON {msg}) */
export const RESERVATION_URL = `${ANYANG_HOST}/loan/reservationApplyProc.do`;

/** 세션이 없을 때 오는 응답: alert("로그인 후 이용이 가능합니다.") + memberLogin.do 로 돌려보내는 폼 */
export function isLoginRequired(html: string): boolean {
  // 로그인된 화면엔 머리글에 '로그아웃'이 있다. 그러면 본문 어딘가의 안내 문구 때문에 풀린 것으로 보지 않는다
  if (/로그아웃/.test(html)) return false;
  if (/로그인\s*후\s*이용|로그인이\s*필요/.test(html)) return true;
  if (/name="redirectForm"[^>]*memberLogin\.do|action="\/intro\/memberLogin\.do"/.test(html) && !/로그아웃/.test(html)) return true;
  return false;
}

/** 화면에 뜬 alert 메시지들 */
export function alerts(html: string): string[] {
  return [...html.matchAll(/alert\(\s*(["'])((?:\\.|(?!\1).)*)\1\s*\)/g)].map((m) => m[2]!.replace(/\\n/g, ' ').replace(/\\(.)/g, '$1').trim());
}

export type Row = Record<string, string> & { _html: string };

/**
 * 표(<table>) 또는 목록(<li><span>항목</span> : 값</li>) → 행 목록.
 * 표: 머리글(th) 이름을 키로. 칸이 하나뿐인 행("조회된 자료가 없습니다")은 버린다.
 */
export function parseRows(html: string): Row[] {
  const rows: Row[] = [];
  for (const t of html.matchAll(/<table[\s\S]*?<\/table>/g)) {
    const table = t[0];
    const headRow = table.match(/<thead[\s\S]*?<\/thead>/)?.[0] ?? table.match(/<tr[^>]*>(?:(?!<\/tr>)[\s\S])*?<th[\s\S]*?<\/tr>/)?.[0];
    if (!headRow) continue;
    const heads = [...headRow.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => text(m[1]!));
    const body = table.match(/<tbody[\s\S]*?<\/tbody>/)?.[0] ?? table.replace(headRow, '');
    for (const tr of body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
      const cells = [...tr[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]!);
      if (cells.length < 2) continue;
      const row = { _html: tr[0] } as Row;
      cells.forEach((c, i) => {
        row[heads[i] ?? `col${i}`] = text(c);
      });
      rows.push(row);
    }
  }
  if (rows.length) return rows;
  // 목록형: 책 한 권이 <li> 하나, 안에 "<span>대출일</span> : 2026.12.01"
  for (const li of html.split(/<li[^>]*class="[^"]*(?:bookArea|item|list)[^"]*"[^>]*>|<div class="bookArea">/).slice(1)) {
    const row = { _html: li } as Row;
    const name = li.match(/class="[^"]*book_name[^"]*"[^>]*>([\s\S]*?)<\/a>/)?.[1] ?? li.match(/<strong[^>]*>([\s\S]*?)<\/strong>/)?.[1];
    if (name) row['서명'] = text(name);
    for (const m of li.matchAll(/<span[^>]*>([^<]{1,20})<\/span>\s*:?\s*([\s\S]*?)<\/(?:li|p|dd)>/g)) row[text(m[1]!)] = text(m[2]!).replace(/^:\s*/, '');
    if (Object.keys(row).length > 2) rows.push(row);
  }
  return rows;
}

/** 머리글 이름 후보 중 처음 맞는 칸 값 */
function pick(row: Row, ...patterns: RegExp[]): string | null {
  for (const p of patterns) {
    const key = Object.keys(row).find((k) => k !== '_html' && p.test(k));
    if (key && row[key]) return row[key]!;
  }
  return null;
}

const TITLE = /서명|도서명|자료명|제목|서지/;

export interface LoanItem {
  title: string;
  library: string | null;
  loanDate: string | null;
  dueDate: string | null;
  /** 연체 일수 (칸이 있거나 반납예정일이 지났으면) */
  overdueDays: number;
  status: string | null;
}

export function parseLoans(html: string, todayIso: string): LoanItem[] {
  return parseRows(html)
    .map((r) => {
      const dueDate = dotDate(pick(r, /반납예정|반납기한|반납일/));
      const overdueCell = pick(r, /연체/);
      const fromCell = Number(overdueCell?.match(/(\d+)\s*일?/)?.[1] ?? 0);
      const fromDate = dueDate && dueDate < todayIso ? daysBetween(dueDate, todayIso) : 0;
      return {
        title: pick(r, TITLE) ?? '',
        library: pick(r, /소장|대출관|도서관/),
        loanDate: dotDate(pick(r, /대출일/)),
        dueDate,
        overdueDays: Math.max(fromCell, fromDate),
        status: pick(r, /상태/),
      };
    })
    .filter((l) => l.title && (l.loanDate || l.dueDate));
}

export interface InterloanItem {
  title: string;
  from: string | null;
  to: string | null;
  requestedAt: string | null;
  status: string | null;
  /** 아직 진행 중(신청·발송·도착 대기)인지. 대출로 넘어갔거나 취소·반송·완료면 false */
  active: boolean;
}

/** 상호대차 상태 → 진행 중? 모르는 값은 진행 중으로 본다(한도를 넉넉히 잡지 않도록) */
export function interloanActive(status: string | null): boolean {
  if (!status) return true;
  return !/취소|반송|반납|완료|대출(?!대기)|거절|불가|기간\s*만료|미수령/.test(status);
}

export function parseInterloans(html: string): InterloanItem[] {
  return parseRows(html)
    .map((r) => {
      const status = pick(r, /상태|진행/);
      return {
        title: pick(r, TITLE) ?? '',
        from: pick(r, /제공|소장|요청\s*도서관|빌려주는/),
        to: pick(r, /수령|받는|신청\s*도서관|희망/),
        requestedAt: dotDate(pick(r, /신청일|요청일|신청일자/)),
        status,
        active: interloanActive(status),
      };
    })
    .filter((x) => x.title);
}

export interface ReservationItem {
  title: string;
  library: string | null;
  reservedAt: string | null;
  status: string | null;
  active: boolean;
}

export function parseReservations(html: string): ReservationItem[] {
  return parseRows(html)
    .map((r) => {
      const status = pick(r, /상태/);
      return {
        title: pick(r, TITLE) ?? '',
        library: pick(r, /소장|도서관/),
        reservedAt: dotDate(pick(r, /예약일|신청일/)),
        status,
        active: !status || !/취소|대출(?!대기)|만료|완료/.test(status),
      };
    })
    .filter((x) => x.title);
}

export interface MemberState {
  /** 대출 정지가 풀리는 날 (YYYY-MM-DD). 정지 아니면 null */
  suspendedUntil: string | null;
  /** 화면에 적힌 정지·연체 문구 그대로 */
  notes: string[];
}

/** 나의정보·대출현황 화면에서 "대출정지 … 2027.01.05까지" 같은 문구를 찾는다 */
export function parseMemberState(html: string): MemberState {
  const t = text(html);
  const notes: string[] = [];
  let suspendedUntil: string | null = null;
  for (const m of t.matchAll(/(?:대출\s*정지일?|이용\s*정지|정지\s*해제일?|연체\s*정지)[^가-힣]{0,4}[\s\S]{0,30}?(?=\s(?:이름|회원|주소|전화|이메일|휴대)|$)/g)) {
    const s = m[0].trim();
    notes.push(s);
    const d = [...s.matchAll(/\d{4}[.-]\d{1,2}[.-]\d{1,2}/g)].map((x) => dotDate(x[0].replace(/-/g, '.'))!).sort().pop();
    if (d && (!suspendedUntil || d > suspendedUntil)) suspendedUntil = d;
    if (!d && /정지\s*중|정지\s*상태|대출\s*정지\s*:?\s*[Yy예]/.test(s)) suspendedUntil ??= '9999-12-31';
  }
  // "대출정지일 | 없음/-" 처럼 비어 있으면 정지 아님
  if (suspendedUntil && notes.every((n) => /없음|해당\s*없|-\s*$/.test(n) && !/\d{4}[.-]\d/.test(n))) suspendedUntil = null;
  return { suspendedUntil, notes };
}

// ---------- 상호대차 신청 팝업 (폼) ----------

export interface ApplyForm {
  /** 실제로 보낼 주소 (폼 action 또는 스크립트의 ajax url) */
  submitUrl: string | null;
  method: 'POST' | 'GET';
  /** hidden·text 입력값 */
  fields: Record<string, string>;
  /** 수령 도서관 선택 칸 이름과 보기 */
  pickupField: string | null;
  pickupOptions: Array<{ value: string; label: string }>;
  /** 팝업에 보인 안내·경고 (한도 초과 등) */
  messages: string[];
}

const absolute = (u: string) => (u.startsWith('http') ? u : `${ANYANG_HOST}${u.startsWith('/') ? '' : '/'}${u}`);

/**
 * 상호대차 신청 팝업 HTML → 보낼 폼.
 * 홈페이지는 팝업 안 "신청" 버튼의 스크립트가 폼을 보내거나($.ajax) form.submit 한다. 어느 쪽이든
 * ① 스크립트 속 *Proc.do / *Apply*.do 주소 ② form action 순으로 찾는다.
 */
export function parseApplyForm(html: string): ApplyForm {
  const form = html.match(/<form[^>]*>[\s\S]*?<\/form>/)?.[0] ?? html;
  const formTag = form.match(/<form[^>]*>/)?.[0] ?? '';
  const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1] ?? null;
  const fields: Record<string, string> = {};
  for (const m of form.matchAll(/<input[^>]*>/g)) {
    const tag = m[0];
    const type = (attr(tag, 'type') ?? 'text').toLowerCase();
    const name = attr(tag, 'name');
    if (!name || ['button', 'submit', 'image', 'file', 'password'].includes(type)) continue;
    if ((type === 'checkbox' || type === 'radio') && !/\bchecked\b/.test(tag)) continue;
    fields[name] = attr(tag, 'value') ?? '';
  }
  let pickupField: string | null = null;
  let pickupOptions: ApplyForm['pickupOptions'] = [];
  for (const s of form.matchAll(/<select([^>]*)>([\s\S]*?)<\/select>/g)) {
    const name = attr(s[1]!, 'name') ?? attr(s[1]!, 'id');
    if (!name) continue;
    const opts = [...s[2]!.matchAll(/<option([^>]*)>([\s\S]*?)<\/option>/g)].map((o) => ({ value: attr(o[1]!, 'value') ?? text(o[2]!), label: text(o[2]!), selected: /\bselected\b/.test(o[1]!) }));
    const real = opts.filter((o) => o.value);
    // 도서관 이름이 보기에 있는 select 가 수령처 칸
    if (!pickupField && real.some((o) => /도서관|작은|문고|꿈드림/.test(o.label))) {
      pickupField = name;
      pickupOptions = real.map(({ value, label }) => ({ value, label }));
    } else {
      const sel = opts.find((o) => o.selected) ?? real[0];
      if (sel) fields[name] = sel.value;
    }
  }
  const script = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
  const ajax = script.match(/url\s*:\s*["']([^"']*(?:Proc|Apply|apply|Insert|insert|Save|save)[^"']*\.do[^"']*)["']/)?.[1];
  const assigned = script.match(/\.action\s*=\s*["']([^"']+\.do[^"']*)["']/)?.[1];
  const action = attr(formTag, 'action');
  const submit = ajax ?? assigned ?? (action && action !== '#' ? action : null);
  return {
    submitUrl: submit ? absolute(submit) : null,
    method: (attr(formTag, 'method') ?? 'post').toUpperCase() === 'GET' && !ajax ? 'GET' : 'POST',
    fields,
    pickupField,
    pickupOptions,
    messages: alerts(html),
  };
}

/** 수령처 이름 → 팝업 보기 값. "귀인동(꿈드림)작은도서관" ↔ "귀인동꿈드림작은도서관" 같이 괄호·공백을 무시하고 비교 */
export function matchPickupOption(options: ApplyForm['pickupOptions'], name: string): { value: string; label: string } | null {
  const norm = (s: string) => s.replace(/[\s()（）·.\-]/g, '').replace(/도서관$/, '');
  const n = norm(name);
  return options.find((o) => norm(o.label) === n) ?? options.find((o) => norm(o.label).includes(n) || n.includes(norm(o.label))) ?? null;
}

export interface ApplyResult {
  ok: boolean;
  message: string;
  /** 세션이 끊겨서 실패했는지 */
  loginRequired: boolean;
}

/**
 * 신청 응답 → 성공/실패와 사이트 문구.
 * JSON({msg|message, result|resultCode|success}) 또는 HTML(alert 문구) 모두 받는다. 판단은 문구로 한다.
 */
export function parseApplyResult(body: string): ApplyResult {
  if (isLoginRequired(body)) return { ok: false, message: alerts(body)[0] ?? '로그인이 필요합니다', loginRequired: true };
  let message = '';
  let flag: boolean | null = null;
  try {
    const j = JSON.parse(body) as Record<string, unknown>;
    message = String(j.msg ?? j.message ?? j.resultMsg ?? j.errorMsg ?? '');
    const r = j.result ?? j.resultCode ?? j.success ?? j.status;
    if (typeof r === 'boolean') flag = r;
    else if (r != null) flag = /^(y|ok|success|true|0000|00|1|200)$/i.test(String(r));
  } catch {
    message = alerts(body).join(' / ') || text(body).slice(0, 200);
  }
  const good = /(신청|예약|접수)(이|가)?\s*(완료|되었|됐|처리되었)|정상\s*(적으로)?\s*(처리|신청|접수)/.test(message);
  const bad = /실패|불가|초과|없습니다|할\s*수\s*없|이미|중복|정지|연체|오류|에러|제한|않습니다/.test(message);
  const ok = bad ? false : good ? true : flag ?? false;
  return { ok, message: message || (ok ? '완료' : '응답을 이해하지 못했어요'), loginRequired: false };
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
}
