// 학원 커리큘럼 안내문 사진 → 주별 책 목록 (폰 안 글자 인식 결과의 줄 위치로 표를 되살린다).
// MSC 초등과정 양식: 열 = 수업일(토~금 날짜) | 과목 | 책(제목 / 저자·출판사·범위) | 비고 | Project, 행 = 1주.
// 사진이 조금 기울거나 왼쪽이 잘려도(첫 날짜 '1/2' 가 '2' 로) 버티게: 날짜는 그 줄의 가장 늦은 날(금)에서 6일을 빼 토요일을 구한다.
// 순수 함수. 사진은 폰 밖으로 나가지 않는다.

export interface OcrBox {
  t: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CurriculumRow {
  /** 수업 주 시작일(토) */
  classDate: string;
  subject: string | null;
  title: string;
  author: string | null;
  publisher: string | null;
  range: string | null;
  note: string | null;
  /** '(1/2)' 같은 나눠 읽기 표시 */
  part: { i: number; n: number } | null;
  /** 인식이 애매한 칸 (화면에서 노랗게) */
  unsure: Array<'title' | 'author' | 'publisher' | 'date'>;
}

export interface CurriculumBook {
  title: string;
  author: string | null;
  publisher: string | null;
  /** 다른 출판사 책도 허용 (비고: '다른 출판사에서 출간된 책을 읽어도 좋습니다') */
  anyEdition: boolean;
  /** 비고에 나온 대체 출판사 ('웅진주니어에서 출간된 책을 읽는 경우') */
  altPublishers: string[];
  /** 첫 수업일 = 책이 필요한 날 */
  classDate: string;
  /** 이 책을 쓰는 모든 수업일 */
  classDates: string[];
  range: string | null;
  note: string | null;
  subject: string | null;
  unsure: CurriculumRow['unsure'];
}

const DATE = /(\d{1,2})\s*\/\s*(\d{1,2})/g;
const RANGE = /(전체\s*\(\s*\d+\s*쪽\s*\)|pp?\.?\s*\d+\s*[~\-]\s*\d+)/i;
const SKIP_ROW = /테스트|휴강|방학|오리엔테이션|발표회/;

const cy = (b: OcrBox) => b.y + b.h / 2;
const cx = (b: OcrBox) => b.x + b.w / 2;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : 0;
};

function iso(y: number, m: number, d: number): string {
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
}
function addDays(s: string, n: number): string {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
}

/** 연도가 없는 m/d → 오늘에서 가장 가까운 앞날(최대 2달 전까지는 올해로 본다) */
export function resolveYear(m: number, d: number, todayIso: string): string {
  const ty = Number(todayIso.slice(0, 4));
  const cands = [ty - 1, ty, ty + 1].map((y) => iso(y, m, d));
  const floor = addDays(todayIso, -60);
  return cands.find((c) => c >= floor) ?? cands[2]!;
}

/** 열 경계: 머리글('수업일','책','비고','Project')이 보이면 그 위치로, 아니면 이 양식의 보통 비율로 */
function columns(boxes: OcrBox[], width: number) {
  const find = (re: RegExp) => boxes.find((b) => re.test(b.t.replace(/\s/g, '')));
  const book = find(/^책$/);
  const note = find(/^비고$/);
  const proj = find(/^project$/i);
  const subjEnd = book ? book.x - (note ? (note.x - book.x) * 0.2 : width * 0.08) : width * 0.31;
  return {
    dateEnd: width * 0.235,
    subjEnd: Math.max(width * 0.25, Math.min(subjEnd, width * 0.33)),
    bookEnd: note ? note.x - (note.w > 0 ? Math.min(note.w * 2, width * 0.06) : width * 0.04) : width * 0.725,
    noteEnd: proj ? proj.x - width * 0.01 : width * 0.86,
  };
}

/**
 * 인식 줄(위치 포함) → 주별 행. 날짜 줄(m/d 가 3개 이상)을 기준으로 행을 나눈다.
 * 표 모양을 못 찾으면 null (화면은 줄 목록으로 대신 보여 준다).
 */
export function parseCurriculum(boxes: OcrBox[], todayIso: string, size?: { width: number; height: number }): CurriculumRow[] | null {
  if (!boxes.length) return null;
  const width = size?.width ?? Math.max(...boxes.map((b) => b.x + b.w));
  const col = columns(boxes, width);
  // 1) 날짜 줄: 날짜 칸 쪽(왼쪽)에서 m/d 가 여럿인 줄. 같은 높이의 조각들은 합친다
  const dateBoxes = boxes.filter((b) => b.x < col.dateEnd + width * 0.05 && [...b.t.matchAll(DATE)].length >= 1);
  const rowH0 = median(boxes.map((b) => b.h)) || 20;
  const anchors: Array<{ y: number; dates: Array<[number, number]> }> = [];
  for (const b of [...dateBoxes].sort((a, b) => cy(a) - cy(b))) {
    const ds = [...b.t.matchAll(DATE)].map((m) => [Number(m[1]), Number(m[2])] as [number, number]).filter(([m, d]) => m >= 1 && m <= 12 && d >= 1 && d <= 31);
    if (!ds.length) continue;
    const near = anchors.find((a) => Math.abs(a.y - cy(b)) < rowH0 * 0.9);
    if (near) near.dates.push(...ds);
    else anchors.push({ y: cy(b), dates: ds });
  }
  const weeks = anchors.filter((a) => a.dates.length >= 3).sort((a, b) => a.y - b.y);
  if (weeks.length < 2) return null;
  const gaps = weeks.slice(1).map((w, i) => w.y - weeks[i]!.y);
  const rowH = median(gaps);
  // 기울어짐: 날짜 줄은 왼쪽, 제목은 가운데라 사진이 기울면 같은 행도 y 가 조금 다르다 → 행 경계에 여유
  // 날짜 줄은 행의 위쪽(요일 줄 바로 아래), 저자·출판사 줄은 행의 아래쪽(날짜 줄보다 반 행쯤 아래)에 있다
  const top = (i: number) => weeks[i]!.y - rowH * 0.4;
  const bottom = (i: number) => (i === weeks.length - 1 ? weeks[i]!.y + rowH * 0.65 : weeks[i + 1]!.y - rowH * 0.4);

  const HEADER = /^(비고|책|수업일|과목|project|범위|저자|출판사)$/i;
  boxes = boxes.filter((b) => !HEADER.test(b.t.replace(/\s/g, '')));
  const rows: CurriculumRow[] = [];
  weeks.forEach((w, i) => {
    const unsure: CurriculumRow['unsure'] = [];
    // 수업 주 시작(토) = 그 줄의 가장 늦은 날(금) - 6. 연도를 붙여 토요일인지 확인
    const latest = w.dates.map(([m, d]) => resolveYear(m, d, todayIso)).sort().pop()!;
    let classDate = addDays(latest, -6);
    if (new Date(classDate).getUTCDay() !== 6) {
      unsure.push('date');
      // 7개가 다 안 잡혔으면 토요일로 맞춘다
      const back = (new Date(classDate).getUTCDay() + 1) % 7;
      classDate = addDays(classDate, -back);
    }
    const inRow = boxes.filter((b) => cy(b) >= top(i) && cy(b) < bottom(i));
    const subject = inRow.filter((b) => cx(b) >= col.dateEnd && cx(b) < col.subjEnd).map((b) => b.t.trim()).join(' ') || null;
    const bookCells = inRow.filter((b) => cx(b) >= col.subjEnd && cx(b) < col.bookEnd).sort((a, b) => a.y - b.y || a.x - b.x);
    const note = boxes
      .filter((b) => cx(b) >= col.bookEnd && cx(b) < col.noteEnd && cy(b) >= top(i) && cy(b) < bottom(i))
      .sort((a, b) => a.y - b.y)
      .map((b) => b.t.trim())
      .join(' ') || null;
    if (!bookCells.length) return;
    // 제목 = 가장 큰 글자 줄 (같은 높이면 위쪽). 나머지는 저자·출판사·범위
    const tallest = Math.max(...bookCells.map((b) => b.h));
    const titleBoxes = bookCells.filter((b) => b.h >= tallest * 0.8);
    const titleY = Math.min(...titleBoxes.map((b) => b.y));
    const titleLine = titleBoxes.filter((b) => Math.abs(b.y - titleY) < tallest * 0.8).sort((a, b) => a.x - b.x);
    let title = titleLine.map((b) => b.t.trim()).join(' ').replace(/\s+/g, ' ').trim();
    const subs = bookCells.filter((b) => !titleLine.includes(b) && b.y > titleY).sort((a, b) => a.x - b.x);
    if (SKIP_ROW.test(`${subject ?? ''} ${title}`) && !subs.length) return;
    if (/테스트/.test(subject ?? '') || /정기\s*테스트/.test(title)) return;
    let parts: string[] = subs.map((b) => b.t.trim()).filter(Boolean);
    // 한 줄로 합쳐져 나왔으면: 끝의 범위를 떼고 공백 두 칸 이상(또는 마지막 공백)으로 나눈다
    let range: string | null = null;
    const joined = parts.join(' ');
    const rm = joined.match(RANGE);
    if (rm) {
      range = rm[1]!.replace(/\s+/g, '');
      parts = parts.map((p) => p.replace(RANGE, '').trim()).filter(Boolean);
    }
    if (parts.length === 1) {
      const split = parts[0]!.split(/\s{2,}|\s+\|\s+/);
      if (split.length >= 2) parts = split;
      else {
        const sp = parts[0]!.split(/\s+/);
        if (sp.length >= 2) parts = [sp.slice(0, -1).join(' '), sp[sp.length - 1]!];
        else unsure.push('publisher');
      }
    }
    const author = parts[0] ?? null;
    const publisher = parts[1] ?? null;
    if (!author) unsure.push('author');
    if (!publisher) unsure.push('publisher');
    // '(1/3)' 나눠 읽기
    let part: CurriculumRow['part'] = null;
    const pm = title.match(/\(\s*(\d)\s*\/\s*(\d)\s*\)\s*$/);
    if (pm) {
      part = { i: Number(pm[1]), n: Number(pm[2]) };
      title = title.replace(pm[0], '').trim();
    }
    if (title.length < 2) unsure.push('title');
    rows.push({ classDate, subject, title, author, publisher, range, note, part, unsure });
  });
  return rows.length ? rows : null;
}

const key = (t: string) => t.replace(/[\s·.,:;!?'"()\-]/g, '').toLowerCase();

/** 행 → 책 (같은 책 여러 주는 하나로 묶고 수업일을 이어 붙인다) */
export function curriculumBooks(rows: CurriculumRow[]): CurriculumBook[] {
  const out: CurriculumBook[] = [];
  for (const r of rows) {
    const same = out.find((b) => key(b.title) === key(r.title));
    if (same) {
      same.classDates.push(r.classDate);
      if (r.note && !same.note?.includes(r.note)) same.note = [same.note, r.note].filter(Boolean).join(' / ');
      continue;
    }
    const alt = [...(r.note ?? '').matchAll(/([가-힣A-Za-z]{2,12}?)(?:에서|출판사에서)\s*출간된\s*책\s*을\s*읽는\s*경우/g)].map((m) => m[1]!);
    out.push({
      title: r.title,
      author: r.author,
      publisher: r.publisher,
      anyEdition: /다른\s*출판사/.test(r.note ?? ''),
      altPublishers: alt,
      classDate: r.classDate,
      classDates: [r.classDate],
      range: r.range,
      note: r.note,
      subject: r.subject,
      unsure: r.unsure,
    });
  }
  return out;
}
