// 퍼플 '비슷한 책 찾기' (APK·미리보기). 자동으로 못 찾은 책을 사람이 도서관 후보에서 고른다.
// - 처음엔 가져올 때 남겨 둔 후보를 보여 주고, 검색어를 바꿔 안양 + 의왕에서 다시 찾을 수 있다
// - 고르면 소장을 찾아 그 책 카드에 넣고, 퍼플 책 번호(kplbn)로 기억해 다음 주에 같은 책이 와도 그대로 쓴다
// 순수 부분은 src/core/purple-match.ts, 검색·소장은 purple-sync.ts.
import { scorePurple, toSuggestion, uiwangQuery } from '../../src/core/purple-match.ts';
import type { PurpleEntry, PurpleMatch, PurpleSuggestion } from '../../src/core/purple.ts';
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

const meta = (s: PurpleSuggestion) => [s.authors[0], s.publisher, s.year].filter(Boolean).join(' · ');

function listHtml(ctx: BatchCtx, list: PurpleSuggestion[], current: string | null): string {
  if (!list.length) return '<p class="meta">비슷한 책이 없어요. 검색어를 줄이거나(시리즈 이름·권 제목만) 바꿔서 다시 찾아 보세요</p>';
  return `<ul class="bcands">${list
    .map(
      (s) => `<li><button type="button" class="bcand ${s.isbn13 === current ? 'on' : ''}" data-ps="pick" data-isbn="${ctx.esc(s.isbn13)}">
        <span><b>${ctx.esc(s.title)}</b><small>${ctx.esc(meta(s))}</small></span></button></li>`,
    )
    .join('')}</ul>`;
}

export function openSimilar(ctx: BatchCtx, kplbn: string) {
  const e = entryOf(ctx, kplbn);
  if (!e) return;
  const { esc } = ctx;
  const q = { title: e.book.title, surname: e.book.surname };
  let list: PurpleSuggestion[] = e.suggestions ?? [];
  const current = e.match?.picked ? e.match.isbn13 : null;
  ctx.openSheet(`<h2>비슷한 책 찾기</h2>
    <p class="meta"><b>${esc(e.book.title)}</b>${e.book.author ? ` · ${esc(e.book.author)}` : ''}<br />도서관 목록에선 제목이 조금 달라요(시리즈 이름이 앞에 붙는 등). 같은 책을 고르면 기억해 둘게요</p>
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
  };
  const choose = async (s: PurpleSuggestion | undefined) => {
    if (!s) return;
    box.querySelectorAll('button').forEach((b) => (b.disabled = true));
    const match: PurpleMatch = { isbn13: s.isbn13, title: s.title, authors: s.authors, picked: true };
    try {
      const holdings = await purpleAvailability(ctx.api, match, ctx.pickupId(), ctx.repo.settings().myLibraryIds ?? []);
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

