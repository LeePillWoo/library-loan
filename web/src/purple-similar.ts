// 퍼플 '비슷한 책 찾기' (APK·미리보기). 자동으로 못 찾은 책을 사람이 도서관 후보에서 고른다.
// - 처음엔 가져올 때 남겨 둔 후보를 보여 주고, 검색어를 바꿔 안양 + 의왕에서 다시 찾을 수 있다
// - 위에 퍼플 원래 책(표지), 아래 후보 카드(표지·시리즈·권호·저자·출판사·연도·소장 칩). 소장은 위쪽 4권만 열 때 확인
// - 고르면 소장을 찾아 그 책 카드에 넣고, 퍼플 책 번호(kplbn)로 기억해 다음 주에 같은 책이 와도 그대로 쓴다
// 순수 부분은 src/core/purple-match.ts, 검색·소장은 purple-sync.ts.
import { scorePurple, toSuggestion, uiwangQuery } from '../../src/core/purple-match.ts';
import { similarCard, similarChip } from '../../src/core/purple-similar.ts';
import type { PurpleEntry, PurpleHolding, PurpleMatch, PurpleSuggestion } from '../../src/core/purple.ts';
import { purpleBadges } from '../../src/sources/purple.ts';
import { mascot } from './mascot.ts';
import type { BookCandidate } from '../../src/core/types.ts';
import type { BatchCtx } from './batch-ui.ts';
import { purpleAvailability } from './purple-sync.ts';

/** 저장된 주들에서 이 책(kplbn)의 가장 최근 항목 */
function entryOf(ctx: BatchCtx, kplbn: string): PurpleEntry | null {
  for (const w of [...ctx.repo.purpleWeeks()].sort((a, b) => b.week.localeCompare(a.week))) {
    const e = w.entries.find((x) => x.book.kplbn === kplbn);
    if (e) return e;
  }
  return null;
}

/** 이 책(kplbn)이 들어 있는 모든 주의 항목을 바꾼다 */
function updateEntries(ctx: BatchCtx, kplbn: string, patch: Partial<PurpleEntry>) {
  ctx.repo.savePurpleWeeks(ctx.repo.purpleWeeks().map((w) => ({ ...w, entries: w.entries.map((e) => (e.book.kplbn === kplbn ? { ...e, ...patch } : e)) })));
}

/** 이 화면을 여는 동안 확인한 소장 (같은 ISBN 은 다시 묻지 않음) */
const seenHoldings = new Map<string, PurpleHolding[] | 'loading' | 'error'>();
/** 열자마자 소장을 확인할 후보 수 (도서관 사이트 요청을 적게) */
const AUTO_CHECK = 4;

function coverHtml(ctx: BatchCtx, src: string | null | undefined, cls = 'bcover'): string {
  return src
    ? `<img class="${cls}" src="${ctx.esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" />`
    : `<span class="${cls} blank" aria-hidden="true">${mascot('read', 40)}</span>`;
}

/** 위: 퍼플 원래 책 (표지·제목·저자·칩) — 아래 후보와 견주어 고른다 */
function origHtml(ctx: BatchCtx, e: PurpleEntry): string {
  const { esc } = ctx;
  const b = e.book;
  return `<div class="psim-orig">
    ${coverHtml(ctx, b.cover)}
    <span class="psim-orig-text"><small class="psim-label">퍼플 책</small><b>${esc(b.title)}</b>
      ${b.author ? `<small>${esc(b.author)}</small>` : ''}
      ${b.series.length ? `<small>${esc(b.series.join(', '))}</small>` : ''}
      <span class="bbadges">${purpleBadges(b).map((x) => `<span class="tag">${esc(x)}</span>`).join('')}</span></span>
  </div>`;
}

function cardHtml(ctx: BatchCtx, s: PurpleSuggestion, current: string | null): string {
  const { esc } = ctx;
  const c = similarCard(s);
  const chip = similarChip(seenHoldings.get(s.isbn13));
  return `<li><button type="button" class="bcand psim-cand ${s.isbn13 === current ? 'on' : ''}" data-ps="pick" data-isbn="${esc(s.isbn13)}">
    ${coverHtml(ctx, s.thumbnail)}
    <span>
      ${c.series ? `<small class="psim-series">${esc(c.series)}${c.vol ? ` <span class="vol">${esc(c.vol)}</span>` : ''}</small>` : ''}
      <b>${esc(c.title)}${!c.series && c.vol ? ` <span class="vol">${esc(c.vol)}</span>` : ''}</b>
      ${c.author ? `<small>${esc(c.author)}</small>` : ''}
      ${c.pubLine ? `<small>${esc(c.pubLine)}</small>` : ''}
      <span class="bchip ${chip.tone}" data-chip="${esc(s.isbn13)}">${esc(chip.text)}</span>
    </span></button></li>`;
}

function listHtml(ctx: BatchCtx, list: PurpleSuggestion[], current: string | null): string {
  if (!list.length) return '<p class="meta">비슷한 책이 없어요. 검색어를 줄이거나(시리즈 이름·권 제목만) 바꿔서 다시 찾아 보세요</p>';
  return `<p class="psim-head">도서관 후보 ${list.length}권</p><ul class="bcands">${list.map((s) => cardHtml(ctx, s, current)).join('')}</ul>`;
}

export function openSimilar(ctx: BatchCtx, kplbn: string) {
  const e = entryOf(ctx, kplbn);
  if (!e) return;
  seenHoldings.clear();
  const { esc } = ctx;
  const q = { title: e.book.title, surname: e.book.surname };
  let list: PurpleSuggestion[] = e.suggestions ?? [];
  const current = e.match?.picked ? e.match.isbn13 : null;
  ctx.openSheet(`<h2>비슷한 책 찾기</h2>
    ${origHtml(ctx, e)}
    <p class="meta">도서관 목록에선 제목이 조금 달라요(시리즈 이름이 앞에 붙는 등). 표지를 견주어 같은 책을 고르면 기억해 둘게요</p>
    <form class="bresearch" id="psim-form"><input name="q" value="${esc(uiwangQuery(e.book.title))}" aria-label="찾을 제목" autocapitalize="off" spellcheck="false" /><button class="btn small">다시 찾기</button></form>
    <div id="psim-list">${listHtml(ctx, list, current)}</div>
    <div class="sheet-actions"><button type="button" class="btn" data-sheet="close">닫기</button></div>`);
  const box = document.getElementById('psim-list') as HTMLElement;
  const form = document.getElementById('psim-form') as HTMLFormElement;
  const bind = () =>
    box.querySelectorAll<HTMLButtonElement>('[data-ps="pick"]').forEach((b) => {
      b.onclick = () => void choose(list.find((s) => s.isbn13 === b.dataset.isbn));
    });
  bind();
  const myIds = ctx.repo.settings().myLibraryIds ?? [];
  // 위쪽 몇 권만 소장을 차례로 확인해 칩을 바꾼다 (시트를 닫으면 멈춤)
  const checkTop = async () => {
    for (const s of list.slice(0, AUTO_CHECK)) {
      if (!box.isConnected) return;
      if (seenHoldings.has(s.isbn13)) continue;
      seenHoldings.set(s.isbn13, 'loading');
      paintChip(s.isbn13);
      try {
        seenHoldings.set(s.isbn13, await purpleAvailability(ctx.api, { isbn13: s.isbn13, title: s.title, authors: s.authors }, ctx.pickupId(), myIds));
      } catch {
        seenHoldings.set(s.isbn13, 'error');
      }
      paintChip(s.isbn13);
    }
  };
  const paintChip = (isbn: string) => {
    const el = box.querySelector<HTMLElement>(`[data-chip="${CSS.escape(isbn)}"]`);
    if (!el) return;
    const chip = similarChip(seenHoldings.get(isbn));
    el.className = `bchip ${chip.tone}`;
    el.textContent = chip.text;
  };
  void checkTop();
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const text = String(new FormData(form).get('q') ?? '').trim();
    if (text.length < 2) return;
    box.innerHTML = '<p class="meta">찾는 중</p>';
    const all: BookCandidate[] = [];
    for (const src of [undefined, 'uiwang'] as const) {
      try {
        all.push(...(await ctx.api.search(text, src)).candidates);
      } catch (err) {
        if (!src) ctx.toast((err as Error).message);
      }
    }
    // 점수 순 (저자 성이 같은 책 먼저), ISBN 있는 것만 10권
    const seen = new Set<string>();
    list = all
      .filter((c) => c.isbn13 && !seen.has(c.isbn13) && seen.add(c.isbn13))
      .map((c) => scorePurple(q, c))
      .sort((a, b) => b.score - a.score)
      .slice(0, 10)
      .map((r) => toSuggestion(r.book));
    box.innerHTML = listHtml(ctx, list, current);
    bind();
    void checkTop();
  };
  const choose = async (s: PurpleSuggestion | undefined) => {
    if (!s) return;
    box.querySelectorAll('button').forEach((b) => (b.disabled = true));
    const match: PurpleMatch = { isbn13: s.isbn13, title: s.title, authors: s.authors, picked: true };
    try {
      const known = seenHoldings.get(s.isbn13);
      const holdings = Array.isArray(known) ? known : await purpleAvailability(ctx.api, match, ctx.pickupId(), myIds);
      ctx.repo.savePurplePick(kplbn, match);
      updateEntries(ctx, kplbn, { status: 'found', match, holdings, note: null, suggestions: undefined });
      ctx.closeSheet();
      ctx.render();
      ctx.toast(holdings.length ? '골랐어요. 도서관 소장을 넣었어요' : '골랐어요. 지금은 안양·의왕 글로벌에 없어요');
    } catch (err) {
      box.querySelectorAll('button').forEach((b) => (b.disabled = false));
      ctx.toast((err as Error).message);
    }
  };
}

