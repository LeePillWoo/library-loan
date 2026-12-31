import { parseDetailRef, type UiwangDetailRef } from './uiwang.ts';
import { toIsbn13 } from '../core/urls.ts';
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
  /** 지난 대출 이력 (메뉴 '대출이력'). 로그인 뒤 화면 구조는 아직 모름 → parseLoanHistory 가 머리글 이름으로 읽음 */
  loanHistory: `${ANYANG_HOST}/intro/menu/10078/program/30026/mypage/loanHistoryList.do`,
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

/**
 * 로그인 판정 (근거 포함). 로그인된 도서관 화면에는 머리글에 '로그아웃'(또는 memberLogout 링크)이 있다.
 * - out: '로그인 후 이용' 안내, 로그인 화면으로 보내는 폼
 * - in: 로그아웃 표시가 있음
 * - unknown: 둘 다 없음 (손님 화면일 수도, 짧은 조각일 수도)
 */
export function loginEvidence(html: string): { state: 'in' | 'out' | 'unknown'; why: string } {
  if (/로그아웃|memberLogout|logout\.do/i.test(html)) return { state: 'in', why: '로그아웃 표시 있음' };
  if (/로그인\s*후\s*이용|로그인이\s*필요/.test(html)) return { state: 'out', why: '로그인 후 이용 안내' };
  if (/name="redirectForm"[^>]*memberLogin\.do|action="\/intro\/memberLogin\.do"/.test(html)) return { state: 'out', why: '로그인 화면으로 보내는 폼' };
  if (/id="login_id"|name="login_pwd"|memberLoginProc/.test(html)) return { state: 'out', why: '로그인 입력 칸' };
  return { state: 'unknown', why: '로그아웃 표시 없음' };
}

/** 목록 화면을 읽을 수 있었는지: 줄이 있거나 '없습니다' 안내가 있으면 읽은 것 */
export function listReadable(html: string, count = parseRows(html).length): boolean {
  if (count) return true;
  const total = text(html).match(/(?:대출\s*중인\s*도서|대출\s*이력|예약(?:\s*중인)?\s*도서|예약\s*현황)\s*[:：]?\s*([\d,]+)\s*건/);
  if (total) return Number(total[1]!.replaceAll(',', '')) === 0;
  return /(내역|자료|목록|정보|도서)(이|가)?\s*없습니다|조회된\s*(자료|내역|결과)가\s*없|검색\s*결과가\s*없/.test(text(html));
}

/**
 * 목록 영역 구조 요약 (디버그용, 값 없음): 반복되는 항목(tr·li·div)의 태그·class, 항목 수, 첫 항목의 라벨 글자.
 * 라벨은 짧은 글자(숫자 없음, 12자 이하)만 남기고 이름·번호는 가린다.
 */
export function listStructure(html: string): string[] {
  const out: string[] = [];
  const body = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<header[\s\S]*?<\/header>|<footer[\s\S]*?<\/footer>/gi, '');
  const labelsOf = (chunk: string) =>
    [...new Set([...chunk.matchAll(/<(th|dt|span|em|strong|label|b)[^>]*>([^<]{1,14})<\/\1>/g)].map((m) => m[2]!.trim()).filter((t) => t && !/\d/.test(t) && !/[가-힣]{2,4}\s*(님|씨)$/.test(t)))]
      .slice(0, 12)
      .map((t) => maskNames(t));
  // 표
  [...body.matchAll(/<table([^>]*)>([\s\S]*?)<\/table>/gi)].forEach((t, i) => {
    const cls = t[1]!.match(/class="([^"]*)"/)?.[1] ?? '';
    const heads = [...t[2]!.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => text(m[1]!)).filter((x) => x && x.length <= 14).slice(0, 10);
    const trs = [...t[2]!.matchAll(/<tr[\s>]/g)].length;
    out.push(`표${i + 1}${cls ? `.${cls}` : ''}: 줄 ${trs}, 머리글 ${heads.join('/') || '없음'}`);
  });
  // 반복되는 li·div (같은 class 가 2번 이상, 또는 목록 쪽 class)
  const counts = new Map<string, number>();
  for (const m of body.matchAll(/<(li|div|dl|article)\s[^>]*class="([^"]+)"/g)) {
    const key = `${m[1]}.${m[2]!.trim().split(/\s+/)[0]}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const [key, n] of counts) {
    if (n < 2 && !/book|list|item|lill|loan|resv|reserv|mutual/i.test(key)) continue;
    if (/menu|gnb|lnb|nav|snb|footer|banner|quick|sitemap|util|tab/i.test(key)) continue;
    const [tag, cls] = key.split('.') as [string, string];
    const first = body.split(new RegExp(`<${tag}\\s[^>]*class="${cls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s"]`))[1]?.slice(0, 1500) ?? '';
    out.push(`${key}: ${n}개, 라벨 ${labelsOf(first).join('/') || '없음'}`);
    if (out.length > 14) break;
  }
  // class 없는 항목(li·dd)까지: 목록을 못 읽을 때 어떤 항목 이름이 있는지 보려고 (값은 빼고)
  const lists = [...body.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(ul|ol|dl)\b([^>]*)>/gi)].map((m) => m[2]!.match(/class="([^"]*)"/)?.[1]?.trim().split(/\s+/)[0] ?? '(class 없음)').filter((c) => !/menu|gnb|lnb|nav|snb|footer|banner|quick|sitemap|util|tab|sns/i.test(c));
  if (lists.length) out.push(`목록: ${[...new Set(lists)].slice(0, 8).join('/')}`);
  const fields = [...new Set([...text(body.replace(/<\/?(?:li|p|div|dd|dt|td|th|strong|span)\b[^>]*>/gi, ' ▏ ')).matchAll(/▏\s*([가-힣]{2,4}\s?[가-힣]{0,5})\s*▏?\s*[:：]/g)].map((m) => m[1]!.trim()).filter((t) => /일|일자|상태|도서관|서명|도서|제목|기한|번호|저자|처$/.test(t)))];
  if (fields.length) out.push(`항목 이름: ${fields.slice(0, 14).join('/')}`);
  const empty = text(body).match(/[^.。]{0,20}(없습니다|없어요|않습니다)/)?.[0];
  if (empty) out.push(`안내: ${maskNames(empty.trim())}`);
  return out.length ? out : ['목록 영역 못 찾음'];
}

/**
 * 같은 이름 쿠키가 여러 개면 첫 번째만 (CookieManager 는 경로가 긴 것=그 주소에 맞는 것을 먼저 준다).
 * 전부 같은 경로로 다시 심으면 뒤의 것이 앞의 것을 덮어 엉뚱한 세션이 남는다.
 */
export function firstOfEachName(list: string[]): string[] {
  const seen = new Set<string>();
  return list.filter((c) => {
    const name = c.split('=')[0]!.trim();
    if (!name || seen.has(name)) return false;
    seen.add(name);
    return true;
  });
}

/** 화면에 뜬 alert 메시지들 */
export function alerts(html: string): string[] {
  return [...html.matchAll(/alert\(\s*(["'])((?:\\.|(?!\1).)*)\1\s*\)/g)].map((m) => m[2]!.replace(/\\n/g, ' ').replace(/\\(.)/g, '$1').trim());
}

export type Row = Record<string, string> & { _html: string };

// 두 사이트의 board.css: .article-list > li 안에 제목, 상세 목록, 상태·버튼.
// 안쪽 li와 바깥 책을 구분해야 옆 책의 연장·취소 버튼을 가져오지 않는다.
function articleRows(html: string): Row[] {
  const rows: Row[] = [];
  const body = html.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  let depth = 0;
  let start = -1;
  for (const tag of body.matchAll(/<(\/?)(ul|ol|li)\b[^>]*>/gi)) {
    const closing = !!tag[1];
    if (tag[2]!.toLowerCase() !== 'li') {
      if (depth) depth += closing ? -1 : 1;
      else if (!closing && /\bclass\s*=\s*["'][^"']*\barticle-list\b/i.test(tag[0])) depth = 1;
      if (!depth) start = -1;
      continue;
    }
    if (depth !== 1) continue;
    if (!closing) {
      start = tag.index!;
      continue;
    }
    if (start < 0) continue;
    const item = body.slice(start, tag.index! + tag[0].length);
    start = -1;
    const row: Row = { _html: item };
    const title = item.match(/<(\w+)\b[^>]*class=["'](?:[^"']*\s)?(?:title|tit|book_name|subject)(?:\s[^"']*)?["'][^>]*>([\s\S]*?)<\/\1>/i)?.[2];
    const fields = text(item.replace(/<\/(?:li|p|div|dd)>|<br\s*\/?>/gi, ' ▏ '));
    const labels = /(?:^|\s)(서명|저자|발행처|도서관|소장도서관|자료실|등록번호|ISBN(?:13)?|반납연기|대출일|반납예정일|반납일|예약일|신청일|예약상태|상태|수령기한|예약만기일|대출가능기한)\s*[:：]\s*/g;
    const matches = [...fields.matchAll(labels)];
    matches.forEach((m, i) => {
      row[m[1]!] = fields.slice(m.index! + m[0].length, matches[i + 1]?.index).split('▏', 1)[0]!.trim();
    });
    const state = item.match(/<(\w+)\b[^>]*class=["'](?:state|status-txt|status)\b[^"']*["'][^>]*>([\s\S]*?)<\/\1>/i)?.[2];
    if (state) row['상태'] ??= text(state);
    if (title) row['서명'] = text(title).replace(/^서명\s*[:：]\s*/, '');
    if (row['서명'] && (row['대출일'] || row['반납예정일'] || row['예약일'] || row['신청일'] || row['도서관'])) rows.push(row);
  }
  return rows;
}

/**
 * 표(<table>) 또는 목록(<li><span>항목</span> : 값</li>) → 행 목록.
 * 표: 머리글(th) 이름을 키로. 칸이 하나뿐인 행("조회된 자료가 없습니다")은 버린다.
 */
export function parseRows(html: string): Row[] {
  const cards = articleRows(html);
  if (cards.length) return cards;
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
export function pick(row: Row, ...patterns: RegExp[]): string | null {
  for (const p of patterns) {
    const key = Object.keys(row).find((k) => k !== '_html' && p.test(k));
    if (key && row[key]) return row[key]!;
  }
  return null;
}

export const TITLE = /서명|도서명|자료명|제목|서지/;

export interface LoanItem {
  isbn13?: string;
  regNo?: string;
  detail?: UiwangDetailRef;
  authors?: string[];
  renewReason?: string;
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
      const isbn13 = toIsbn13(pick(r, /^ISBN/i) ?? '');
      const regNo = pick(r, /^등록번호$/)?.match(/^[A-Za-z0-9-]{4,24}$/)?.[0];
      const detail = parseDetailRef(r._html);
      const author = pick(r, /^저자|^지은이/);
      const reason = [pick(r, /반납연기|연장/), pick(r, /상태/)].find((v) => v && /불가|할 수 없|이미|연장완료|연기완료|예약자/.test(v));
      const overdueCell = pick(r, /연체/);
      const fromCell = Number(overdueCell?.match(/(\d+)\s*일?/)?.[1] ?? 0);
      const fromDate = dueDate && dueDate < todayIso ? daysBetween(dueDate, todayIso) : 0;
      return {
        title: pick(r, TITLE) ?? '',
        library: pick(r, /소장|대출관|도서관/),
        loanDate: dotDate(pick(r, /대출일/)),
        dueDate,
        ...(isbn13 && { isbn13 }),
        ...(regNo && { regNo }),
        ...(detail && { detail }),
        ...(author && { authors: [author] }),
        ...(reason && { renewReason: reason }),
        overdueDays: Math.max(fromCell, fromDate),
        status: pick(r, /상태/),
      };
    })
    .filter((l) => l.title && (l.loanDate || l.dueDate));
}

/** 지난 대출 (내 서재 '대출이력' 화면 한 줄) */
export interface PastLoan {
  title: string;
  library: string | null;
  loanDate: string | null;
  /** 실제 반납한 날 (칸이 있으면) */
  returnDate: string | null;
  dueDate: string | null;
}

/**
 * 대출이력 화면 → 지난 대출. 실제 화면을 아직 못 봐서 머리글 이름으로 일반적으로 읽는다
 * (서명·도서명 / 대출일 / 반납일·반납일자 / 반납예정일 / 소장처·도서관). 다르면 디버그 기록의 '목록 구조'를 보고 고친다.
 */
export function parseLoanHistory(html: string): PastLoan[] {
  return parseRows(html)
    .map((r) => {
      const returned = Object.keys(r).find((k) => k !== '_html' && /반납/.test(k) && !/예정|기한|연기/.test(k));
      return {
        title: pick(r, TITLE) ?? '',
        library: pick(r, /소장|대출관|도서관|대출처/),
        loanDate: dotDate(pick(r, /대출일/)),
        returnDate: returned ? dotDate(r[returned]) : null,
        dueDate: dotDate(pick(r, /반납예정|반납기한/)),
      };
    })
    .filter((l) => l.title && l.loanDate);
}

export interface InterloanItem {
  title: string;
  from: string | null;
  to: string | null;
  requestedAt: string | null;
  status: string | null;
  /** 아직 진행 중(신청·발송·도착 대기)인지. 대출로 넘어갔거나 취소·반송·완료면 false */
  active: boolean;
  /** 찾아갈 마지막 날 (화면에 칸이 있을 때만) */
  pickupBy?: string | null;
}

/** 찾아갈 기한 칸 (수령기한·보관기한·대출가능기한 …) */
const PICKUP_BY = /수령\s*기한|보관\s*기한|대출\s*가능\s*기한|대출\s*대기\s*기한|찾아갈|수령\s*마감|예약\s*만기|만기일/;

/** 상호대차 상태 → 진행 중? 모르는 값은 진행 중으로 본다(한도를 넉넉히 잡지 않도록) */
export function interloanActive(status: string | null): boolean {
  if (!status) return true;
  return !/취소|반송|반납|완료|대출(?!대기)|거절|불가|기간\s*만료|미수령/.test(status);
}

/**
 * 상호대차 조회가 표도 .article-list 모양도 아닐 때: 목록(ul·ol) 항목이나 묶음(div·dl)에서 "항목 : 값" 을 있는 대로 모은다.
 * 실제 화면(2026-12, 로그인한 폰의 구조 기록)에는 표가 없고 '없습니다' 안내도 없이 목록을 못 읽었다.
 * 제목과, 신청일·상태·도서관 중 하나가 있는 항목만 책으로 본다.
 */
function interloanCards(html: string): Row[] {
  const body = html.replace(/<!--[\s\S]*?-->|<(script|style|header|footer|nav|select)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  const rows: Row[] = [];
  const label = /(?:^|▏)\s*([가-힣][가-힣 ]{1,9}?)\s*(?:[:：]|▏)\s*([^▏]+)/g;
  const read = (item: string) => {
    const row = { _html: item } as Row;
    const lines = text(item.replace(/<\/?(?:li|p|div|dd|dt|dl|ul|ol|strong|a|span|em|h\d)\b[^>]*>|<br\s*\/?>/gi, ' ▏ ').replace(/[▏\s]*▏[▏\s]*[:：]/g, ' :')).replace(/(▏\s*)+/g, '▏ ');
    for (const m of lines.matchAll(label)) row[m[1]!.trim()] ??= m[2]!.trim();
    const name = item.match(/<(\w+)\b[^>]*class=["'][^"']*(?:title|tit|book_?name|subject)[^"']*["'][^>]*>([\s\S]*?)<\/\1>/i)?.[2] ?? item.match(/<(strong|a|h\d)\b[^>]*>([\s\S]*?)<\/\1>/i)?.[2];
    if (!pick(row, TITLE) && name) row['서명'] = text(name);
    if (!pick(row, TITLE)) return;
    if (dotDate(pick(row, REQUESTED)) || (pick(row, /상태/) && pick(row, /도서관/))) rows.push(row);
  };
  // 가장 안쪽 목록부터가 아니라 바깥 항목 단위로: 같은 깊이의 li 를 짝 맞춰 자른다
  let depth = 0;
  let start = -1;
  for (const t of body.matchAll(/<(\/?)li\b[^>]*>/gi)) {
    if (!t[1]) {
      if (depth++ === 0) start = t.index!;
    } else if (depth && --depth === 0) read(body.slice(start, t.index!));
  }
  return rows;
}
const REQUESTED = /신청\s*일|요청\s*일|접수\s*일/;

export function parseInterloans(html: string): InterloanItem[] {
  const known = parseRows(html);
  return (known.length ? known : interloanCards(html))
    .map((r) => {
      const status = pick(r, /상태|진행/);
      return {
        title: pick(r, TITLE) ?? '',
        from: pick(r, /제공|소장|요청\s*도서관|빌려주는/),
        to: pick(r, /수령|받는|신청\s*도서관|희망/),
        requestedAt: dotDate(pick(r, REQUESTED)),
        status,
        active: interloanActive(status),
        pickupBy: dotDate(pick(r, PICKUP_BY)),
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
  /** 찾아갈 마지막 날 (칸이 있을 때만) */
  pickupBy?: string | null;
  /** 의왕 무인예약 줄 (구분 칸이나 글자에 '무인'이 있음) */
  unmanned?: boolean;
}

export function parseReservations(html: string): ReservationItem[] {
  return parseRows(html)
    .map((r) => {
      const status = pick(r, /상태/);
      const unmanned = /무인/.test(r._html);
      // 의왕 무인예약: '투입완료'·'보관' 은 기기에 들어가 찾아갈 차례 (끝난 것 아님). 취소·대출·수령 끝만 끝으로 본다 (uiwang-loan.ts unmannedState 와 같은 글자)
      const done = unmanned ? /취소|거절|반려|미수령|만료|대출완료|대출됨|수령완료|대출\s*처리/ : /취소|대출(?!대기)|만료|완료/;
      return {
        title: pick(r, TITLE) ?? '',
        library: pick(r, /소장|도서관/),
        reservedAt: dotDate(pick(r, /예약일|신청일/)),
        status,
        active: !status || !done.test(status),
        pickupBy: dotDate(pick(r, PICKUP_BY)),
        unmanned,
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
  /** 수령 도서관 선택 칸 이름과 보기 (select 또는 radio) */
  pickupField: string | null;
  pickupOptions: Array<{ value: string; label: string }>;
  /** 수령처 칸 종류. 'select' 인데 보기가 없으면 스크립트(AJAX)가 목록을 채우는 구조 */
  pickupKind: 'select' | 'radio' | null;
  /** 공공도서관/작은도서관 같은 구분 칸 (먼저 골라야 수령처 목록이 바뀌는 구조) */
  groupField: string | null;
  groupOptions: Array<{ value: string; label: string }>;
  /** 가족회원 신청: 누구 이름으로 신청할지 고르는 칸 (보기 글자는 사람 이름 → 화면에만, 기록·복사엔 가림) */
  memberField: string | null;
  memberOptions: Array<{ value: string; label: string; selected: boolean }>;
  /** 스크립트가 보내기 전에 다른 칸 값을 옮겨 담는 짝 (받는 칸 → 읽는 칸) */
  copies: Record<string, string>;
  /** 팝업에 보인 안내·경고 (한도 초과 등) */
  messages: string[];
}

const absolute = (u: string) => (u.startsWith('http') ? u : `${ANYANG_HOST}${u.startsWith('/') ? '' : '/'}${u}`);
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1] ?? null;

/** 칸 이름·id 가 수령처를 뜻하는지 */
const PICKUP_NAME = /recei|recv|rcv|pickup|pick_up|take|hope|getlib|arrival|dest|수령/i;
/** 보기 글자가 도서관 이름인지 */
const LIB_LABEL = /도서관|작은|문고|꿈드림|센터/;

/** <label for="id">글</label> 과, 같은 표 줄의 <th>글</th> → 칸 설명 */
function labelsOf(html: string): { byId: Map<string, string>; rowOf: (pos: number) => string } {
  const byId = new Map<string, string>();
  for (const m of html.matchAll(/<label[^>]*\bfor\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/label>/gi)) byId.set(m[1]!, text(m[2]!));
  const rows = [...html.matchAll(/<tr[^>]*>[\s\S]*?<\/tr>/gi)].map((m) => ({ start: m.index!, end: m.index! + m[0].length, th: text(m[0].match(/<th[^>]*>([\s\S]*?)<\/th>/i)?.[1] ?? '') }));
  return { byId, rowOf: (pos) => rows.find((r) => pos >= r.start && pos < r.end)?.th ?? '' };
}

interface RawChoice {
  kind: 'select' | 'radio';
  name: string;
  id: string | null;
  /** 칸 설명 (label·th) */
  label: string;
  options: Array<{ value: string; label: string; selected: boolean }>;
}

/** 폼 안의 select 와 radio 묶음 */
function choicesOf(form: string): RawChoice[] {
  const { byId, rowOf } = labelsOf(form);
  const out: RawChoice[] = [];
  for (const s of form.matchAll(/<select([^>]*)>([\s\S]*?)<\/select>/gi)) {
    const name = attr(s[1]!, 'name') ?? attr(s[1]!, 'id');
    if (!name) continue;
    const id = attr(s[1]!, 'id');
    const options = [...s[2]!.matchAll(/<option([^>]*)>([\s\S]*?)<\/option>/gi)].map((o) => ({ value: attr(o[1]!, 'value') ?? text(o[2]!), label: text(o[2]!), selected: /\bselected\b/i.test(o[1]!) }));
    out.push({ kind: 'select', name, id, label: (id && byId.get(id)) || rowOf(s.index!) || attr(s[1]!, 'title') || '', options });
  }
  const radios = new Map<string, RawChoice>();
  for (const m of form.matchAll(/<input([^>]*)>/gi)) {
    const tag = m[1]!;
    if ((attr(tag, 'type') ?? '').toLowerCase() !== 'radio') continue;
    const name = attr(tag, 'name');
    if (!name) continue;
    const id = attr(tag, 'id');
    // 보기 글: <label for=id>, 아니면 바로 뒤 글자
    const after = text(form.slice(m.index! + m[0].length).split(/<input|<\/td>|<br|<\/li>|<\/label>/i)[0] ?? '');
    const label = (id && byId.get(id)) || after;
    const g = radios.get(name) ?? { kind: 'radio' as const, name, id: null, label: rowOf(m.index!), options: [] };
    g.options.push({ value: attr(tag, 'value') ?? '', label, selected: /\bchecked\b/i.test(tag) });
    radios.set(name, g);
  }
  return [...out, ...radios.values()];
}

/**
 * 상호대차 신청 팝업 HTML → 보낼 폼.
 * 홈페이지는 팝업 안 "신청" 버튼의 스크립트가 폼을 보내거나($.ajax) form.submit 한다. 어느 쪽이든
 * ① 스크립트 속 *Proc.do / *Apply*.do 주소 ② form action 순으로 찾는다.
 * 수령처 칸: 이름·id·설명(label/th)이 수령처를 뜻하거나, 보기가 도서관 이름인 select/radio.
 * 보기가 비어 있으면(스크립트가 채움) 보기 없이 돌려주고, 신청은 홈페이지 화면으로 넘긴다.
 */
export function parseApplyForm(html: string): ApplyForm {
  const form = html.match(/<form[^>]*>[\s\S]*?<\/form>/i)?.[0] ?? html;
  const formTag = form.match(/<form[^>]*>/i)?.[0] ?? '';
  const fields: Record<string, string> = {};
  for (const m of form.matchAll(/<input[^>]*>/gi)) {
    const tag = m[0];
    const type = (attr(tag, 'type') ?? 'text').toLowerCase();
    const name = attr(tag, 'name');
    if (!name || ['button', 'submit', 'image', 'file', 'password'].includes(type)) continue;
    if ((type === 'checkbox' || type === 'radio') && !/\bchecked\b/i.test(tag)) continue;
    fields[name] = attr(tag, 'value') ?? '';
  }
  const choices = choicesOf(form);
  const isPickup = (c: RawChoice) => PICKUP_NAME.test(c.name) || PICKUP_NAME.test(c.id ?? '') || /수령|받으실|받을|희망\s*도서관/.test(c.label);
  const libLike = (c: RawChoice) => c.options.filter((o) => o.value && LIB_LABEL.test(o.label)).length >= 2;
  // 공공/작은도서관 구분: 보기에 '작은' 과 '공공'(또는 '시립') 이 같이 있고 보기 수가 적다
  const isGroup = (c: RawChoice) => c.options.length <= 4 && c.options.some((o) => /작은/.test(o.label)) && c.options.some((o) => /공공|시립|일반/.test(o.label));
  const group = choices.find(isGroup) ?? null;
  const pickup = choices.find((c) => c !== group && libLike(c)) ?? choices.find((c) => c !== group && isPickup(c)) ?? null;
  const member = choices.find((c) => c !== group && c !== pickup && isMemberChoice(c)) ?? null;
  for (const c of choices) {
    if (c === pickup || c === group) continue;
    if (c.kind === 'radio') continue; // 체크된 radio 는 위에서 이미 넣음
    const sel = c.options.find((o) => o.selected) ?? c.options.find((o) => o.value);
    if (sel) fields[c.name] = sel.value;
  }
  if (pickup) delete fields[pickup.name];
  if (group) delete fields[group.name];
  const script = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join('\n');
  const ajax = script.match(/url\s*:\s*["']([^"']*(?:Proc|Apply|apply|Insert|insert|Save|save)[^"']*\.do[^"']*)["']/)?.[1];
  const assigned = script.match(/\.action\s*=\s*["']([^"']+\.do[^"']*)["']/)?.[1];
  const action = attr(formTag, 'action');
  const submit = ajax ?? assigned ?? (action && action !== '#' ? action : null);
  const opts = (c: RawChoice | null) => (c ? c.options.filter((o) => o.value).map(({ value, label }) => ({ value, label })) : []);
  // id → name (스크립트는 보통 $("#id") 로 칸을 부른다)
  const idToName = new Map<string, string>();
  for (const m of form.matchAll(/<(?:input|select|textarea)([^>]*)>/gi)) {
    const id = attr(m[1]!, 'id');
    const name = attr(m[1]!, 'name');
    if (id && name) idToName.set(id, name);
  }
  const copies: Record<string, string> = {};
  for (const [to, from] of Object.entries(scriptCopies(script))) copies[idToName.get(to) ?? to] = idToName.get(from) ?? from;
  return {
    submitUrl: submit ? absolute(submit) : null,
    method: (attr(formTag, 'method') ?? 'post').toUpperCase() === 'GET' && !ajax ? 'GET' : 'POST',
    fields,
    pickupField: pickup?.name ?? null,
    pickupOptions: opts(pickup),
    pickupKind: pickup?.kind ?? null,
    groupField: group?.name ?? null,
    groupOptions: opts(group),
    memberField: member?.name ?? null,
    memberOptions: member ? member.options.filter((o) => o.value) : [],
    copies,
    messages: alerts(html),
  };
}

/** 가족회원 칸: 이름이 user/member/family 쪽이거나 설명이 '가족', 보기가 사람 이름처럼 보임 */
function isMemberChoice(c: RawChoice): boolean {
  if (/user|member|family|mem_?no/i.test(c.name) || /가족|회원/.test(c.label)) return true;
  const real = c.options.filter((o) => o.value);
  return real.length > 0 && real.every((o) => looksLikePerson(o.label));
}

/** 사람 이름처럼 보이는 글자 (한글 2~4자, 도서관·기관 말이 없음) */
export const looksLikePerson = (s: string) => /^[가-힣]{2,4}(\s*\(.{0,12}\))?$/.test(s.trim()) && !LIB_LABEL.test(s) && !/전체|선택|본인|없음|신청|부록/.test(s);

/**
 * 스크립트가 보내기 전에 칸 값을 옮기는 곳 → { 받는 칸: 읽는 칸 }.
 * $("#a").val($("#b").val()) · $("[name=a]").val(...) · document.getElementById("a").value = …("b").value · f.a.value = f.b.value
 * · $.ajax data: { a: $("#b").val() }
 */
export function scriptCopies(script: string): Record<string, string> {
  const out: Record<string, string> = {};
  const sel = String.raw`\$\(\s*["'](?:#([\w-]+)|(?:input|select)?\[name\s*=\s*['"]?([\w-]+)['"]?\])(?:\s+option:selected)?["']\s*\)`;
  const getEl = String.raw`document\.getElementById\(\s*["']([\w-]+)["']\s*\)`;
  const re1 = new RegExp(`${sel}\\.val\\(\\s*${sel}\\.val\\(\\s*\\)\\s*\\)`, 'g');
  for (const m of script.matchAll(re1)) out[m[1] ?? m[2]!] = m[3] ?? m[4]!;
  const re2 = new RegExp(`${getEl}\\.value\\s*=\\s*${getEl}\\.value`, 'g');
  for (const m of script.matchAll(re2)) out[m[1]!] = m[2]!;
  for (const m of script.matchAll(/\b\w+\.([\w-]+)\.value\s*=\s*\w+\.([\w-]+)\.value/g)) out[m[1]!] = m[2]!;
  const data = script.match(/data\s*:\s*\{([\s\S]*?)\}/)?.[1];
  if (data) {
    const re3 = new RegExp(`["']?([\\w-]+)["']?\\s*:\\s*${sel}\\.val\\(\\s*\\)`, 'g');
    for (const m of data.matchAll(re3)) {
      const from = m[2] ?? m[3]!;
      if (from !== m[1]) out[m[1]!] = from;
    }
  }
  return out;
}

/** 수령처 이름 → 팝업 보기 값. "귀인동(꿈드림)작은도서관" ↔ "귀인동꿈드림작은도서관" 같이 괄호·공백을 무시하고 비교 */
export function matchPickupOption(options: ApplyForm['pickupOptions'], name: string): { value: string; label: string } | null {
  const norm = (s: string) => s.replace(/[\s()（）·.\-[\]]/g, '').replace(/도서관$/, '');
  const n = norm(name);
  const exact = options.filter((o) => norm(o.label) === n);
  if (exact.length === 1) return exact[0]!;
  const near = options.filter((o) => norm(o.label) && (norm(o.label).includes(n) || n.includes(norm(o.label))));
  // 두 곳 이상 걸리면 애매하다 → 맞추지 않음
  return near.length === 1 ? near[0]! : null;
}

/** 수령처를 앱이 확실히 채울 수 있나. 아니면 이유 (→ 홈페이지 신청 화면을 앱 안에서 연다) */
export function pickupPlan(form: ApplyForm, pickupName: string): { fields: Record<string, string>; label: string } | { reason: string } {
  if (!form.pickupField) return { reason: '신청 화면에서 수령처 칸을 찾지 못했어요' };
  if (!form.pickupOptions.length) return { reason: '수령처 목록을 홈페이지가 나중에 불러오는 구조예요' };
  const opt = matchPickupOption(form.pickupOptions, pickupName);
  if (!opt) return { reason: `수령처 목록에서 '${pickupName}'을(를) 하나로 찾지 못했어요` };
  const fields: Record<string, string> = { [form.pickupField]: opt.value };
  // 스크립트가 수령처 값을 옮겨 담는 칸 (예: takeLibrary → aplLibCode)
  for (const [to, from] of Object.entries(form.copies)) if (from === form.pickupField) fields[to] = opt.value;
  // 스크립트를 못 읽었을 때: 비어 있는 숨은 칸 중 이름이 '받는/신청 도서관 코드' 쪽이면 같이 채운다 (보내는 도서관 칸은 건드리지 않음)
  for (const [k, v] of Object.entries(form.fields)) if (!v && /apl|take|recv|recei|pickup|arriv/i.test(k) && !/give|send|own|hold/i.test(k)) fields[k] = opt.value;
  if (form.groupField) {
    const small = /작은|문고|꿈드림/.test(pickupName);
    const g = form.groupOptions.find((o) => (small ? /작은/.test(o.label) : /공공|시립|일반/.test(o.label)));
    if (!g) return { reason: '공공·작은도서관 구분 칸을 고르지 못했어요' };
    fields[form.groupField] = g.value;
  }
  return { fields, label: opt.label };
}

// ---------- 폼 구조 보기 (디버그·문제 내용 복사) ----------

/** 값을 가리는 칸: 회원 정보 (이름·번호·연락처·생년월일·주소·비밀번호) */
const PERSONAL = /user|member|mem_?no|name|_nm$|^nm|tel|phone|hp|mobile|email|mail|birth|addr|card|pass|pwd|jumin|ssn|cust/i;
export const maskValue = (name: string, value: string) => (PERSONAL.test(name) && value ? `(가림 ${value.length}자)` : value);

/** 글 속 사람 이름·긴 번호 가리기: "홍길동님" → "(이름)님", 5자리 넘는 숫자 → (번호) */
export const maskNames = (s: string) => s.replace(/[가-힣]{2,4}(?=\s*(?:님|씨))/g, '(이름)').replace(/\d{5,}/g, '(번호)');

/** 스크립트 문자열 속 개인 값 가리기: 따옴표 안 사람 이름·긴 숫자·전화·메일 */
export function maskScript(s: string): string {
  return s
    .replace(/(["'])([^"'\n]{0,80})\1/g, (all, q: string, v: string) => {
      if (/\.do\b|^[#.\[]|^\w+$/.test(v) && !/^\d{5,}$/.test(v)) return all; // 주소·선택자·칸 이름
      if (looksLikePerson(v) || /\d{5,}|\d{2,4}-\d{3,4}-\d{4}|@/.test(v)) return `${q}(가림)${q}`;
      return all;
    })
    .replace(/\b\d{6,}\b/g, '(번호)')
    .replace(/[가-힣]{2,4}(?=\s*(?:님|씨))/g, '(이름)');
}

/** 사람 이름이 보기로 들어간 칸(가족회원 등)은 '가족회원 1~n' 으로, 값(회원번호)도 가린다 */
export function maskChoice<T extends { name: string; label: string; options: Array<{ value: string; label: string; selected: boolean }> }>(c: T): T {
  const personal = /user|member|family|mem_?no/i.test(c.name) || /가족|회원/.test(c.label) || c.options.some((o) => o.value && looksLikePerson(o.label));
  if (!personal) return c;
  let n = 0;
  return { ...c, options: c.options.map((o) => (o.value ? { value: `(가림 ${o.value.length}자)`, label: `가족회원 ${++n}`, selected: o.selected } : o)) };
}

export interface FormStructure {
  forms: Array<{ name: string | null; id: string | null; action: string | null; method: string | null }>;
  inputs: Array<{ name: string; type: string; value: string }>;
  choices: Array<{ kind: 'select' | 'radio'; name: string; id: string | null; label: string; options: Array<{ value: string; label: string; selected: boolean }> }>;
  /** 스크립트 속 함수 이름 */
  functions: string[];
  /** 스크립트·폼 속 .do 주소 */
  urls: string[];
  alerts: string[];
  /** 보내기·확인과 관련된 스크립트 함수 본문 (개인 값 가림) */
  sendScripts: string[];
  /** 표 머리글·목록 모양 요약 (내 서재 화면 확인용) */
  tables: string[];
}

/** function 이름(...) { ... } 본문 (중괄호 짝 맞추기) */
function functionBodies(script: string): Array<{ name: string; body: string }> {
  const out: Array<{ name: string; body: string }> = [];
  for (const m of script.matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/g)) {
    let depth = 0;
    let i = m.index! + m[0].length - 1;
    for (; i < script.length; i++) {
      if (script[i] === '{') depth++;
      else if (script[i] === '}' && --depth === 0) break;
    }
    out.push({ name: m[1]!, body: script.slice(m.index!, i + 1) });
  }
  return out;
}

/** 화면의 폼 구조 (회원 정보 값은 가림, 도서관 이름·코드·책 정보는 그대로) */
export function describeForm(html: string): FormStructure {
  const forms = [...html.matchAll(/<form([^>]*)>/gi)].map((m) => ({ name: attr(m[1]!, 'name'), id: attr(m[1]!, 'id'), action: attr(m[1]!, 'action'), method: attr(m[1]!, 'method') }));
  const inputs = [...html.matchAll(/<input([^>]*)>/gi)]
    .map((m) => ({ name: attr(m[1]!, 'name') ?? attr(m[1]!, 'id') ?? '', type: (attr(m[1]!, 'type') ?? 'text').toLowerCase(), value: attr(m[1]!, 'value') ?? '' }))
    .filter((i) => i.name && i.type !== 'radio')
    .map((i) => ({ ...i, value: i.type === 'password' ? '' : maskValue(i.name, i.value) }));
  const script = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join('\n');
  const functions = [...new Set([...script.matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\(/g)].map((m) => m[1]!))];
  const urls = [...new Set([...html.matchAll(/["'(]((?:https?:\/\/[^"'\s)]+)?\/[\w\-./]+\.do)(?:\?[^"'\s)]*)?/g)].map((m) => m[1]!))];
  const sendScripts = functionBodies(script)
    .filter((f) => /\.do|ajax|submit|\.val\(|\.value/.test(f.body))
    .map((f) => maskScript(f.body).slice(0, 2500))
    .slice(0, 6);
  const tables = [...html.matchAll(/<table[\s\S]*?<\/table>/gi)].map((t, i) => {
    const heads = [...t[0].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((m) => text(m[1]!)).filter(Boolean);
    const rows = (t[0].match(/<tr[\s>]/gi) ?? []).length;
    return `표${i + 1}: 머리글 [${heads.join(' | ') || '없음'}] 줄 ${rows}`;
  });
  const listClasses = [...new Set([...html.matchAll(/<(?:li|div|dl)[^>]*class="([^"]*(?:book|list|item|loan|info)[^"]*)"/gi)].map((m) => m[1]!))].slice(0, 12);
  if (listClasses.length) tables.push(`목록 class: ${listClasses.join(', ')}`);
  return { forms, inputs, choices: choicesOf(html).map(maskChoice), functions, urls, alerts: alerts(html).map(maskNames), sendScripts, tables };
}

export function formStructureText(step: string, s: FormStructure): string {
  const lines = [`[폼 구조: ${step}]`];
  for (const f of s.forms) lines.push(`form name=${f.name ?? '-'} id=${f.id ?? '-'} action=${f.action ?? '-'} method=${f.method ?? '-'}`);
  for (const i of s.inputs) lines.push(`input ${i.type} ${i.name}=${i.value}`);
  for (const c of s.choices) {
    lines.push(`${c.kind} ${c.name}${c.id ? `#${c.id}` : ''}${c.label ? ` (${c.label})` : ''}: ${c.options.length ? '' : '보기 없음'}`);
    for (const o of c.options.slice(0, 60)) lines.push(`  ${o.selected ? '*' : '-'} ${o.value} = ${o.label}`);
  }
  if (s.functions.length) lines.push(`함수: ${s.functions.join(', ')}`);
  if (s.urls.length) lines.push(`주소: ${s.urls.join(', ')}`);
  if (s.alerts.length) lines.push(`알림창: ${s.alerts.join(' / ')}`);
  for (const t of s.tables) lines.push(t);
  for (const f of s.sendScripts) lines.push(`스크립트:\n${f}`);
  return lines.join('\n');
}

export interface ApplyResult {
  ok: boolean;
  message: string;
  /** 세션이 끊겨서 실패했는지 */
  loginRequired: boolean;
  /** 됐는지 안 됐는지 알 수 없음 (문구 없는 응답, 모르는 문구, 서버 오류) → 신청 내역으로 확인 */
  unclear?: boolean;
}

/**
 * 됨/안 됨 낱말은 없지만 분명한 거절인 문구: 중지·점검, 자격('…만 가능합니다'), 권수('3권까지'), 골라야 할 것을 안 고름.
 * 여기에도 없는 문구는 실패라고 하지 않고 '모름'으로 둔다 (안양·의왕 공용)
 */
const REFUSED =
  /중지|중단|점검|거부|거절|반려|아닙니다|잘못|만\s*(신청|예약|이용|대출)?\s*가능|\d\s*(권|건|회)\s*까지|(선택|입력|지정|동의)(을\s*)?\s*(하세요|하십시오|하시기|(해|하여)\s*주(세요|십시오|시기))|(신청|예약)\s*(한|하신|중인)\s*(자료|도서)입니다|대출\s*가능(한|\s*상태).{0,6}입니다/;
export const isRefusal = (message: string): boolean => REFUSED.test(message);

/** JSON 의 결과 값 → 됨/안 됨. 모르는 코드는 null (안 됨으로 보지 않는다) */
export function resultFlag(v: unknown): boolean | null {
  if (typeof v === 'boolean') return v;
  if (v == null) return null;
  const s = String(v).trim();
  if (/^(y|ok|success|true|0000|00|1|200)$/i.test(s)) return true;
  return /^(n|no|f|ng|false|fail(ed|ure)?|error|0|-\d+)$/i.test(s) ? false : null;
}

/**
 * 신청 응답 → 성공/실패와 사이트 문구.
 * JSON({msg|message, result|resultCode|success}) 또는 HTML(alert 문구) 모두 받는다. 판단은 문구로 한다.
 */
export function parseApplyResult(body: string): ApplyResult {
  if (isLoginRequired(body)) return { ok: false, message: alerts(body)[0] ?? '로그인이 필요합니다', loginRequired: true };
  let message = '';
  let flag: boolean | null = null;
  let told = true;
  try {
    const j = JSON.parse(body) as Record<string, unknown>;
    message = String(j.msg ?? j.message ?? j.resultMsg ?? j.errorMsg ?? '');
    flag = resultFlag(j.result ?? j.resultCode ?? j.success ?? j.status);
  } catch {
    const said = alerts(body).join(' / ');
    message = said || text(body).slice(0, 200);
    told = !!said || !/<[a-z!]/i.test(body);
  }
  // 문장마다 본다: '신청이 완료되었습니다. 3일 안에 대출하지 않으면 이용이 제한됩니다' 는 된 것
  const verdicts = message.split(/[.!\n]+|\s\/\s/).map((m) => {
    if (/실패|불가|초과|없습니다|수\s*없|이미|중복|정지|연체|오류|에러|제한|않(습|았|은|아)|못\s*했|취소/.test(m)) return 'bad';
    const good = /(신청|예약|접수|처리)(이|가|을|를)?\s*((정상|성공)(적으로)?\s*)?(완료|되었|됐|처리\s*(완료|되었)|하였습니다|했습니다)|(정상|성공)(적으로)?\s*(처리|신청|접수)/.test(m);
    return good ? 'good' : '';
  });
  const first = verdicts.find(Boolean);
  const ok = first ? first === 'good' : flag ?? false;
  // 됐다는 말도 안 된다는 말도 아니면 실패라고 하지 않는다. 알림창 없이 화면만 온 것도 (메뉴 글자를 거절로 읽지 않게)
  const unclear = !ok && flag === null && (!told || (!first && !isRefusal(message)));
  return { ok, message: message || (ok ? '완료' : '응답을 이해하지 못했어요'), loginRequired: false, ...(unclear && { unclear }) };
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
}
