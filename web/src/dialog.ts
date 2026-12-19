// 짧은 확인·입력용 가운데 다이얼로그. 긴 목록·선택은 바텀시트(#sheet) 그대로.
// - 바깥(어두운 배경)을 누르거나 뒤로가기·Esc 로 닫힌다
// - 열 때 첫 입력칸(없으면 제목)으로 포커스, 닫으면 연 버튼으로 돌려준다
// - 키보드가 올라오면 보이는 영역(visualViewport) 기준으로 가운데에 다시 놓는다

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** 키보드 높이(--kb)와 보이는 높이(--vvh)를 CSS 변수로. 앱은 WebView 자체가 줄어 --kb 가 0 이고, 폰 브라우저는 visualViewport 만 줄어든다 */
export function trackKeyboard(): void {
  const vv = window.visualViewport;
  if (!vv) return;
  const set = () => {
    const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    document.documentElement.style.setProperty('--kb', `${kb}px`);
    document.documentElement.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
  };
  vv.addEventListener('resize', set);
  vv.addEventListener('scroll', set);
  set();
}

const openers = new WeakMap<HTMLDialogElement, Element | null>();

/** 다이얼로그를 열 때 공통: 연 버튼 기억, 첫 입력칸 포커스, 바깥 누르면 닫기 */
export function showDialog(d: HTMLDialogElement): void {
  if (!d.open) openers.set(d, document.activeElement);
  if (!d.dataset.wired) {
    d.dataset.wired = '1';
    // 시트 본문이 다이얼로그를 꽉 채우므로 dialog 자신이 눌렸다면 배경을 누른 것
    d.addEventListener('click', (e) => {
      if (e.target === d && d.classList.contains('center')) d.close();
    });
    d.addEventListener('close', () => {
      const back = openers.get(d);
      openers.delete(d);
      if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
    });
  }
  if (!d.open) d.showModal();
  if (d.classList.contains('center')) {
    const first = d.querySelector<HTMLElement>('input:not([type=hidden]):not([disabled]), textarea, select');
    if (first) first.focus();
  }
}

/** 뒤로가기용: 위에 떠 있는 확인 다이얼로그 */
export function askOpen(): boolean {
  return (document.getElementById('ask') as HTMLDialogElement | null)?.open ?? false;
}
export function closeAsk(): void {
  const d = document.getElementById('ask') as HTMLDialogElement | null;
  if (d?.open) d.close();
}

export interface AskOptions {
  /** 굵은 제목 (질문) */
  title: string;
  /** 보조 설명 한두 줄 */
  body?: string;
  ok?: string;
  cancel?: string;
  /** 지우기처럼 되돌릴 수 없는 일 */
  danger?: boolean;
}

/** confirm() 대신. 시트 위에도 겹쳐 뜬다(#ask 는 따로 있는 dialog) */
export function ask(opts: AskOptions | string): Promise<boolean> {
  const o = typeof opts === 'string' ? { title: opts } : opts;
  let d = document.getElementById('ask') as HTMLDialogElement | null;
  if (!d) {
    d = document.createElement('dialog');
    d.id = 'ask';
    d.className = 'sheet center';
    d.setAttribute('aria-labelledby', 'ask-title');
    document.body.append(d);
  }
  const dialog = d;
  if (dialog.open) dialog.close();
  dialog.innerHTML = `<form method="dialog" class="sheet-body">
    <h2 id="ask-title" tabindex="-1">${esc(o.title)}</h2>
    ${o.body ? `<p class="meta pre">${esc(o.body)}</p>` : ''}
    <div class="sheet-actions"><button class="btn" value="no">${esc(o.cancel ?? '취소')}</button><button class="btn ${o.danger ? 'danger' : 'primary'}" value="yes">${esc(o.ok ?? '확인')}</button></div>
  </form>`;
  return new Promise((resolve) => {
    dialog.returnValue = '';
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'yes'), { once: true });
    showDialog(dialog);
    // 입력칸이 없으니 질문 제목에 포커스 (화면 읽기가 질문부터 읽는다)
    dialog.querySelector<HTMLElement>('#ask-title')?.focus();
  });
}
