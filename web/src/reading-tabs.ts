// 읽을 목록 학원 카드의 [MSC | 퍼플]: 버튼 줄 대신 카드 위에 붙은 책갈피(인덱스) 탭.
// 고른 탭은 아래 내용 칸과 같은 색으로 이어지고, 안 고른 탭은 옅게. 탭마다 색(MSC 민트, 퍼플 라벤더).
// 키보드: 왼쪽·오른쪽 화살표로 옮기고 Enter·Space 로 고른다 (role=tablist).
export interface BookmarkTab {
  id: string;
  name: string;
  /** 색 이름 (reading-tabs.css: mint · lilac) */
  tone: string;
}

export function bookmarkTabsHtml(o: { label: string; tabs: BookmarkTab[]; current: string; attr: string; panelId: string; body: string; esc: (s: unknown) => string }): string {
  const { esc } = o;
  const cur = o.tabs.find((t) => t.id === o.current) ?? o.tabs[0]!;
  const tabs = o.tabs
    .map((t) => {
      const on = t.id === cur.id;
      return `<button type="button" role="tab" id="${esc(o.panelId)}-tab-${esc(t.id)}" class="btab tone-${esc(t.tone)}${on ? ' on' : ''}" aria-selected="${on}" aria-controls="${esc(o.panelId)}" tabindex="${on ? 0 : -1}" data-${o.attr}="${esc(t.id)}">${esc(t.name)}</button>`;
    })
    .join('');
  return `<div class="btabs" role="tablist" aria-label="${esc(o.label)}">${tabs}</div>
    <div id="${esc(o.panelId)}" class="btab-panel tone-${esc(cur.tone)}${cur.id === o.tabs[0]!.id ? ' first' : ''}" role="tabpanel" aria-labelledby="${esc(o.panelId)}-tab-${esc(cur.id)}">${o.body}</div>`;
}

/** 화살표 키로 탭 옮기기 (누르면 그 탭을 고른다) */
export function bindBookmarkTabs(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('.btabs').forEach((list) => {
    list.onkeydown = (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const tabs = [...list.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
      const i = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
      const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      e.preventDefault();
      next?.click();
      requestAnimationFrame(() => document.getElementById(next?.id ?? '')?.focus());
    };
  });
}
