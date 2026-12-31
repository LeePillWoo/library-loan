// 도서관 정보 페이지 파서 (순수 함수, 픽스처: tests/fixtures/libinfo). 요청은 libinfo-refresh.ts 가 한다.
// 사이트 화면이 바뀌어 깨지면: 실제 페이지를 한 번 받아 fixture 를 바꾸고 tests/libinfo.test.ts 부터 고친다.
import { text } from './html.ts';

export const ANYANG_BASE = 'https://lib.anyang.go.kr';
export const UIWANG_BASE = 'https://www.uwlib.or.kr';

const stripComments = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '');

// ---------- 휴관 달력 (안양·의왕 같은 솔루션) ----------

export interface CalendarDay {
  date: string;
  note: string;
  /** 열람실만 열거나 자료실만 휴관 → 책은 못 빌림 */
  room: boolean;
}

/**
 * 도서관 일정 달력 → 휴관일. 날짜 칸은 fnSearchDay('YYYY-MM-DD') 로 시작하고,
 * 그 칸 안의 <p class="pin ico-holiday">(전체 휴관) / ico-dataholiday·ico-holidayData(자료실 휴관) 를 읽는다.
 */
export function parseCalendar(html: string): CalendarDay[] {
  const src = stripComments(html);
  const marks = [...src.matchAll(/fnSearchDay\('(\d{4}-\d{2}-\d{2})'\)/g)];
  const out: CalendarDay[] = [];
  marks.forEach((m, i) => {
    const end = marks[i + 1]?.index ?? src.length;
    const cell = src.slice(m.index!, end);
    for (const p of cell.matchAll(/class="pin (ico-holiday|ico-dataholiday|ico-holidayData)"[^>]*>([\s\S]*?)<\/p>/g)) {
      const raw = text(p[2]!.replace(/<br\s*\/?>/gi, ' '));
      // "휴관일 -정기휴관일" → "정기휴관일", "자료실휴관일(성탄절)" 그대로
      const note = raw.replace(/^휴관일\s*-\s*/, '').replace(/^열람실개방\s*-\s*/, '').trim() || '휴관일';
      out.push({ date: m[1]!, note, room: p[1] !== 'ico-holiday' || /열람실개방/.test(raw) });
      break;
    }
  });
  return out;
}

/** 달력 페이지가 맞는지 (빈 달과 다른 화면을 가르려고) */
export const isCalendarPage = (html: string) => /fnSearchDay\('\d{4}-\d{2}-\d{2}'\)/.test(html);

// ---------- 안양 소개 첫 화면 (도서관별 주소·이용시간·휴관일·전화, 임시휴관 표시) ----------

export interface SiteLibInfo {
  name: string;
  hours: string | null;
  closed: string | null;
  addr: string | null;
  tel: string | null;
  /** 임시 휴관 안내 (없으면 null) */
  temp: string | null;
  geo?: [number, number];
  code?: string;
}

export function parseAnyangIndex(html: string): SiteLibInfo[] {
  const src = stripComments(html);
  // 탭: <a href="#seoksuLib" id="seoksuTab">석수도서관</a> / 안양어린이도서관(임시휴관)
  const tabs = new Map<string, string>();
  for (const m of src.matchAll(/<a href="#(\w+Lib)"[^>]*>([^<]+)<\/a>/g)) tabs.set(m[1]!, text(m[2]!));
  const out: SiteLibInfo[] = [];
  for (const [id, tabName] of tabs) {
    const start = src.indexOf(`<div id="${id}"`);
    if (start < 0) continue;
    const next = src.slice(start + 10).search(/<div id="\w+Lib"/);
    const block = src.slice(start, next >= 0 ? start + 10 + next : start + 4000);
    const field = (cls: string) => {
      const m = block.match(new RegExp(`<li class="${cls}">[\\s\\S]*?<span class="txt">([\\s\\S]*?)</span>`));
      return m ? text(m[1]!.replace(/<br\s*\/?>/gi, ' ')) || null : null;
    };
    const refs = [...block.matchAll(/<p class="ref">([\s\S]*?)<\/p>/g)].map((m) => text(m[1]!)).filter(Boolean);
    const marked = /임시\s*휴관/.test(tabName);
    out.push({
      name: tabName.replace(/\(.*?\)/g, '').trim(),
      hours: field('time'),
      closed: field('holi'),
      addr: field('location'),
      tel: field('tel'),
      temp: marked ? refs.join(', ') || '임시 휴관' : null,
    });
  }
  return out;
}

// ---------- 의왕 도서관 지도 (공공·작은도서관): var positions = eval('[...]') ----------

interface UiwangPosition {
  closedDay?: string;
  lng?: string;
  lat?: string;
  libNm: string;
  addr?: string;
  openTime?: string;
  idx: string;
}

export function parseUiwangMap(html: string): SiteLibInfo[] {
  const m = html.match(/var positions = eval\('(\[[\s\S]*?\])'\);/);
  if (!m) return [];
  let rows: UiwangPosition[];
  try {
    rows = JSON.parse(m[1]!.replace(/\\'/g, "'")) as UiwangPosition[];
  } catch {
    return [];
  }
  // 연락처는 아래 목록에: <div class="libName">이름</div> ... <span>연락처 : 031-...</span>
  const tels = new Map<string, string>();
  for (const t of html.matchAll(/<div class="libName">\s*([^<]+?)\s*<\/div>[\s\S]*?연락처\s*:\s*([0-9-]+)/g)) tels.set(t[1]!.trim(), t[2]!);
  return rows.map((r) => {
    const lat = Number(r.lat);
    const lng = Number(r.lng);
    const closed = r.closedDay && r.closedDay.length > 2 ? r.closedDay.trim() : null;
    return {
      name: r.libNm.trim(),
      code: r.idx,
      hours: r.openTime ? text(r.openTime.replace(/<br\s*\/?>/gi, ' / ')) || null : null,
      closed,
      addr: r.addr?.trim() || null,
      tel: tels.get(r.libNm.trim()) ?? null,
      temp: null,
      geo: Number.isFinite(lat) && Number.isFinite(lng) && lat && lng ? [Math.round(lat * 1e5) / 1e5, Math.round(lng * 1e5) / 1e5] : undefined,
    };
  });
}

// ---------- 공지 목록 ----------

export interface NoticeRow {
  /** 머리말 (박달, 공통, 내손 …) */
  tag: string;
  title: string;
  date: string;
  postIdx: string;
}

/** 안양·의왕 공지사항 목록 (fnDetail('번호'), 도서관 머리말, 날짜) */
export function parseNoticeList(html: string): NoticeRow[] {
  const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? '';
  const out: NoticeRow[] = [];
  for (const tr of body.split(/<tr\b/).slice(1)) {
    const idx = tr.match(/fnDetail\('(\d+)'\)/)?.[1];
    const title = tr.match(/fnDetail\('\d+'\)[^>]*>([\s\S]*?)<\/a>/)?.[1];
    const tag = tr.match(/class="lib[^"]*">([\s\S]*?)<\/(?:i|span)>/)?.[1];
    const date = tr.match(/(\d{4})[-.](\d{2})[-.](\d{2})/);
    if (!idx || !title || !date) continue;
    out.push({ tag: text(tag ?? ''), title: text(title), date: `${date[1]}-${date[2]}-${date[3]}`, postIdx: idx });
  }
  return out;
}

/** 휴관·운영 시간, 상호대차 같은 서비스가 멈추거나 늦어지는 공지만 (특강·채용 등은 뺌) */
export const CLOSURE_WORDS = /휴관|휴실|휴무|임시|운영\s*시간|단축|중단|재개관|공사|폐관|점검|정전|이전\s*(개관|안내)|연장\s*개방|(상호\s*대차|배송|대출|반납|예약).*(중지|지연|미실시|불가)/;
const NOT_CLOSURE = /채용|모집|합격|특강|프로그램|강좌|선정|결과/;
export const isClosureNotice = (title: string) => CLOSURE_WORDS.test(title) && !NOT_CLOSURE.test(title);

export const anyangNoticeUrl = (postIdx: string) => `${ANYANG_BASE}/intro/menu/10037/bbs/20001/bbsPostDetail.do?postIdx=${postIdx}`;
export const uiwangNoticeUrl = (postIdx: string) => `${UIWANG_BASE}/jungang/menu/10118/bbs/20001/bbsPostDetail.do?postIdx=${postIdx}`;

