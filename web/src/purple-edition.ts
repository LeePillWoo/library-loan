import { wcLabel } from '../../src/sources/purple.ts';
// 퍼플 '판 고르기' (APK·미리보기). 같은 책이 도서관에 여러 판(출판사·연도)으로 있을 때 학원(MSC) 책처럼 고른다.
// - 위에 퍼플 원래 책, 아래 판 카드(표지·출판사·연도·소장 칩). 소장은 열 때 판마다 한 번 확인(많아야 4판)
// - '이 판만 보기' → 그 판의 소장만 · '판 상관없음' → 모든 판을 합쳐서 (기본은 자동: 안양에 없을 때만 다른 판 하나 더)
// - 고른 것은 퍼플 책 번호(kplbn)로 purple-picks 에 기억해 다음 주에 같은 책이 와도 그대로 쓴다
// 퍼플 책은 상호대차·자동 신청 대상이 아니라 여기서도 소장만 보여 준다.
import { similarCard, similarChip } from '../../src/core/purple-similar.ts';
import { chooseEdition, editionChoices, editionNote, type PurpleEntry, type PurpleHolding, type PurpleMatch } from '../../src/core/purple.ts';
import { bookCover } from './book-row.ts';
import type { BatchCtx } from './batch-ui.ts';
import { purpleAvailability } from './purple-sync.ts';

function entryOf(ctx: BatchCtx, kplbn: string): PurpleEntry | null {
  for (const w of [...ctx.repo.purpleWeeks()].sort((a, b) => b.week.localeCompare(a.week))) {
    const e = w.entries.find((x) => x.book.kplbn === kplbn);
    if (e) return e;
  }
  return null;
}

function updateEntries(ctx: BatchCtx, kplbn: string, patch: Partial<PurpleEntry>) {
  ctx.repo.savePurpleWeeks(ctx.repo.purpleWeeks().map((w) => ({ ...w, entries: w.entries.map((e) => (e.book.kplbn === kplbn ? { ...e, ...patch } : e)) })));
}

/** 퍼플 카드에 붙일 한 줄 (판이 둘 이상일 때만). purple-ui.ts 가 카드 안에 넣고 bindEditionLinks 로 연결 */
export function editionLinkHtml(esc: (s: unknown) => string, e: PurpleEntry): string {
  const note = editionNote(e.match);
  if (!note) return '';
  return `<small class="meta ped-line">${esc(note)} · <button type="button" class="link inline" data-ped="${esc(e.book.kplbn)}">${e.match?.edition ? '바꾸기' : '판 고르기'}</button></small>`;
}

export function bindEditionLinks(ctx: BatchCtx, view: HTMLElement) {
  view.querySelectorAll<HTMLElement>('[data-ped]').forEach((b) => {
    b.onclick = () => openEditionChoice(ctx, b.dataset.ped ?? '');
  });
}


export function openEditionChoice(ctx: BatchCtx, kplbn: string) {
  const e = entryOf(ctx, kplbn);
  const match = e?.match;
  const eds = editionChoices(match);
  if (!e || !match || !eds.length) return;
  const { esc } = ctx;
  const seen = new Map<string, PurpleHolding[] | 'loading' | 'error'>();
  const myIds = ctx.repo.settings().myLibraryIds ?? [];
  const cur = match.edition === 'one' ? match.isbn13 : null;
  const card = (isbn: string) => {
    const s = eds.find((x) => x.isbn13 === isbn)!;
    const c = similarCard(s);
    const chip = similarChip(seen.get(isbn));
    return `<li><button type="button" class="bcand psim-cand ${isbn === cur ? 'on' : ''}" data-pe="one" data-isbn="${esc(isbn)}">
      ${bookCover(s.thumbnail, esc, 'md', { ref: s })}
      <span>
        <b>${esc(c.title)}${c.vol ? ` <span class="vol">${esc(c.vol)}</span>` : ''}</b>
        ${c.author ? `<small>${esc(c.author)}</small>` : ''}
        <small class="ped-pub">${esc(c.pubLine || '출판 정보 없음')}</small>
        <span class="bchip ${chip.tone}" data-chip="${esc(isbn)}">${esc(chip.text)}</span>
      </span></button></li>`;
  };
  ctx.openSheet(`<h2>판 고르기</h2>
    <div class="psim-orig">${bookCover(e.book.cover, esc, 'md', { ref: { title: e.book.title, authors: e.book.author ? [e.book.author] : [] } })}<span class="psim-orig-text"><small class="psim-label">퍼플 책</small><b>${esc(e.book.title)}</b>${e.book.author ? `<small>${esc(e.book.author)}</small>` : ''}${e.book.wordCount ? `<span class="bbadges"><span class="tag">${wcLabel(e.book.wordCount)}</span></span>` : ''}</span></div>
    <p class="meta">도서관에 이 책이 ${eds.length}가지 판으로 있어요. 학원에서 말한 판이 있으면 그 판만, 아니면 '판 상관없음'으로 모든 판의 소장을 같이 봐요</p>
    <ul class="bcands" id="ped-list">${eds.map((s) => card(s.isbn13)).join('')}</ul>
    <div class="stack"><button type="button" class="btn ${match.edition === 'any' ? 'primary' : ''}" data-pe="any">판 상관없음 (모든 판 합쳐 보기)</button></div>
    <div class="sheet-actions"><button type="button" class="btn" data-sheet="close">닫기</button></div>`, { center: true });
  const box = document.getElementById('ped-list') as HTMLElement | null;
  if (!box) return;
  const paint = (isbn: string) => {
    const el = box.querySelector<HTMLElement>(`[data-chip="${CSS.escape(isbn)}"]`);
    if (!el) return;
    const chip = similarChip(seen.get(isbn));
    el.className = `bchip ${chip.tone}`;
    el.textContent = chip.text;
  };
  // 판마다 소장 한 번 (시트를 닫으면 멈춤)
  void (async () => {
    for (const s of eds) {
      if (!box.isConnected) return;
      seen.set(s.isbn13, 'loading');
      paint(s.isbn13);
      try {
        seen.set(s.isbn13, await purpleAvailability(ctx.api, { isbn13: s.isbn13, title: s.title, authors: s.authors, edition: 'one' }, ctx.pickupId(), myIds));
      } catch {
        seen.set(s.isbn13, 'error');
      }
      paint(s.isbn13);
    }
  })();
  const save = async (next: PurpleMatch) => {
    document.getElementById('sheet')?.querySelectorAll('button').forEach((b) => (b.disabled = true));
    try {
      const known = next.edition === 'one' && next.isbn13 ? seen.get(next.isbn13) : undefined;
      const holdings = Array.isArray(known) ? known : await purpleAvailability(ctx.api, next, ctx.pickupId(), myIds);
      ctx.repo.savePurplePick(kplbn, next);
      updateEntries(ctx, kplbn, { status: 'found', match: next, holdings, note: null, suggestions: undefined });
      ctx.closeSheet();
      ctx.render();
      ctx.toast(next.edition === 'any' ? '모든 판의 소장을 합쳐 넣었어요' : '이 판의 소장만 보여 줄게요');
    } catch (err) {
      document.getElementById('sheet')?.querySelectorAll('button').forEach((b) => (b.disabled = false));
      ctx.toast((err as Error).message);
    }
  };
  document.getElementById('sheet')?.querySelectorAll<HTMLButtonElement>('[data-pe]').forEach((b) => {
    b.onclick = () => {
      if (b.dataset.pe === 'any') return void save(chooseEdition(match, match.isbn13 ?? eds[0]!.isbn13, 'any'));
      void save(chooseEdition(match, b.dataset.isbn ?? '', 'one'));
    };
  });
}
