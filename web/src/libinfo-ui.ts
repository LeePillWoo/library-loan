// 도서관 목록의 '오늘 열었는지' 배지와 도서관 정보 시트(운영 시간·휴관일·주소·전화·공지·길찾기).
// 값은 config 도서관 + 서버 자동 갱신(/api/libinfo, src/core/libinfo.ts). 화면 규칙: 짧은 정보라 가운데 다이얼로그(길면 안에서 스크롤, 닫기 고정).
import { closuresAhead, dayLabel, mapLink, noticesFor, todayStatus, type LibInfo, type LibInfoDoc, type TodayStatus } from '../../src/core/libinfo.ts';
import { toIsoDate } from '../../src/core/libraries.ts';
import type { Library } from '../../src/core/types.ts';

type Esc = (s: unknown) => string;
type Icon = (name: string, cls?: string) => string;

/** 배지 색: 영업중 민트, 곧 닫음 레몬, 휴관 코랄, 열기 전·마감 회색 */
export function statusChip(st: TodayStatus | null, esc: Esc): string {
  if (!st) return '';
  return `<span class="open-chip ${st.state}">${esc(st.label)}</span>`;
}

/** 임시 휴관 글에서 '임시 휴관' 말을 뺀 이유·기간 ("임시휴관(임시자료실 운영 종료), 2027년 재개관 예정" → "임시자료실 운영 종료, 2027년 재개관 예정"). 없으면 '' */
export function closureReason(note: string | null | undefined): string {
  return (note ?? '')
    .replace(/임시\s*휴관(일)?/g, '')
    .replace(/^\s*\(([^)]*)\)/, '$1')
    .replace(/^[\s,·:()\-]+|[\s,·:()\-]+$/g, '')
    .trim();
}

/** 배지 옆·목록에 붙일 설명: 배지와 같은 말이면 빼고, 임시 휴관이면 이유만 */
export function statusDetail(st: TodayStatus | null, lib: Library): string {
  if (!st) return '';
  if (st.state === 'closed' && st.label === '임시 휴관') {
    const why = closureReason(lib.temporaryClosure?.note ?? st.detail);
    return [why, lib.temporaryClosure?.until && !why.includes(lib.temporaryClosure.until.slice(0, 4)) ? `~${lib.temporaryClosure.until}` : ''].filter(Boolean).join(' ');
  }
  return st.detail.replace(/\s+/g, '') === st.label.replace(/\s+/g, '') ? '' : st.detail;
}

/** 목록 한 줄 아래 작은 글: "21:00까지 · 다음 휴관 12/21(월)" */
export function statusLine(lib: Library, info: LibInfo | undefined, st: TodayStatus | null, now: Date): string {
  const parts: string[] = [];
  const detail = statusDetail(st, lib);
  if (detail) parts.push(detail);
  else {
    const next = closuresAhead(lib, info, toIsoDate(now), 8).find((c) => c.date !== toIsoDate(now));
    if (next) parts.push(`다음 휴관 ${dayLabel(next.date)}`);
  }
  return parts.join(' · ');
}

const telHref = (tel: string) => `tel:${tel.split(/[,~]/)[0]!.trim()}`;

/** 운영 시간 글을 줄로: "[열람실] … [관외대출실] …" / "평일 … / 주말 …" */
export function hoursLines(hours: string): string[] {
  return hours
    .split(/\s(?=\[)|\s\/\s(?=-|\S+\s*:)/)
    .map((s) => s.replace(/^-\s*/, '').trim())
    .filter(Boolean);
}

export interface InfoSheetOpts {
  esc: Esc;
  icon: Icon;
  native: boolean;
  now: Date;
  /** 받는 곳 칸 (main.ts 가 그림: 기본으로·자주 쓰는 곳 버튼) */
  pickupHtml: string;
  /** "12/19 10:00" 같은 마지막 갱신 */
  updatedLabel: string | null;
}

export function libInfoSheetHtml(lib: Library, doc: LibInfoDoc | null, o: InfoSheetOpts): string {
  const { esc, icon } = o;
  const info = doc?.libs[lib.id];
  const st = todayStatus(lib, info, o.now);
  const map = mapLink(lib, info, o.native);
  const webMap = o.native ? mapLink(lib, info, false) : null;
  const ahead = closuresAhead(lib, info, toIsoDate(o.now), 21);
  const notices = noticesFor(lib, doc);
  const row = (label: string, v: string) => `<div><dt>${label}</dt><dd>${v}</dd></div>`;
  const unknown = '<span class="meta">확인 전</span>';
  return `<h2>${esc(lib.name)}</h2>
    <p class="open-line">${statusChip(st, esc) || '<span class="open-chip after">운영 시간 모름</span>'}${statusDetail(st, lib) ? ` <span class="meta">${esc(statusDetail(st, lib))}</span>` : ''}</p>
    <div class="lib-actions">
      ${map ? `<a class="btn primary" href="${esc(map)}" data-map="1">${icon('pin')}길찾기</a>` : ''}
      ${lib.tel ? `<a class="btn" href="${esc(telHref(lib.tel))}">${icon('phone')}전화</a>` : ''}
    </div>
    ${webMap ? `<p class="meta map-help">지도 앱이 안 열리면 <a href="${esc(webMap)}" target="_blank" rel="noopener">카카오맵 웹으로 보기</a></p>` : ''}
    <dl class="info">
      ${row('운영 시간', lib.hours ? hoursLines(lib.hours).map((l) => `<span class="hline">${esc(l)}</span>`).join('') : unknown)}
      ${row('휴관일', lib.closedText ? esc(lib.closedText) : lib.closedDays?.length ? `매주 ${esc(lib.closedDays.join('·'))}요일` : unknown)}
      ${lib.temporaryClosure && st?.label !== '임시 휴관' && closureReason(lib.temporaryClosure.note) ? row('임시 휴관', esc(closureReason(lib.temporaryClosure.note) + (lib.temporaryClosure.until ? ` (~${lib.temporaryClosure.until})` : ''))) : ''}
      ${row('주소', lib.address ? esc(lib.address) : unknown)}
      ${row('전화', lib.tel ? `<a href="${esc(telHref(lib.tel))}">${esc(lib.tel)}</a>` : unknown)}
      ${row('받는 곳', o.pickupHtml)}
    </dl>
    ${
      ahead.length && !lib.temporaryClosure
        ? `<h3 class="sheet-sub">다가오는 휴관</h3><ul class="closure-list">${ahead
            .slice(0, 6)
            .map((c) => `<li class="${c.regular ? '' : 'special'}"><b class="num">${esc(dayLabel(c.date))}</b><span>${esc(c.note)}${c.room ? ' · 열람실만 열어요' : ''}</span></li>`)
            .join('')}</ul>`
        : ''
    }
    ${
      notices.length
        ? `<h3 class="sheet-sub">공지</h3><ul class="lib-notices">${notices
            .map((n) => `<li><a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a><span class="meta">${esc(n.date.slice(5).replace('-', '/'))}${n.libs.length ? '' : ' · 공통'}</span></li>`)
            .join('')}</ul>`
        : ''
    }
    <p class="meta">${o.updatedLabel ? `${esc(o.updatedLabel)}에 도서관 홈페이지에서 확인한 정보예요.` : '처음 모은 정보예요.'} ${lib.sources?.length ? `<a href="${esc(lib.sources[0])}" target="_blank" rel="noopener">홈페이지</a>` : ''}</p>
    <div class="sheet-actions one"><button class="btn" data-sheet="close">닫기</button></div>`;
}
