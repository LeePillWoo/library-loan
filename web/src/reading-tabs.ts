// 읽을 목록 학원 카드의 [MSC | 퍼플] 탭. 예전 알약형 두 칸 토글을 아주 조금만 바꿨다:
// 고른 쪽만 민트로 채우고, 안 고른 쪽은 글자만 옅게, 고른 쪽 아래 짧은 밑줄로 탭인 걸 알린다. 내용 칸은 흰 바탕 그대로.
// 키보드: 왼쪽·오른쪽 화살표로 옮긴다 (role=tablist).
export interface SegTab {
  id: string;
  name: string;
}

export function segTabsHtml(o: { label: string; tabs: SegTab[]; current: string; attr: string; panelId: string; body: string; esc: (s: unknown) => string }): string {
  const { esc } = o;
  const cur = o.tabs.find((t) => t.id === o.current) ?? o.tabs[0]!;
  const tabs = o.tabs
    .map((t) => {
      const on = t.id === cur.id;
      return `<button type="button" role="tab" id="${esc(o.panelId)}-tab-${esc(t.id)}" class="${on ? 'on' : ''}" aria-selected="${on}" aria-controls="${esc(o.panelId)}" tabindex="${on ? 0 : -1}" data-${o.attr}="${esc(t.id)}">${esc(t.name)}</button>`;
    })
    .join('');
  return `<div class="seg inner seg-tabs" role="tablist" aria-label="${esc(o.label)}">${tabs}</div>
    <div id="${esc(o.panelId)}" role="tabpanel" aria-labelledby="${esc(o.panelId)}-tab-${esc(cur.id)}">${o.body}</div>`;
}

/** 화살표 키로 탭 옮기기 (누르면 그 탭을 고른다) */
export function bindSegTabs(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('.seg-tabs').forEach((list) => {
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
