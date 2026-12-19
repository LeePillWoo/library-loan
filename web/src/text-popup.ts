// 텍스트로 보기 (퍼플·MSC 공용): 가운데 팝업에 글을 보여 주고 [복사]를 누르면 클립보드로 + 토스트.
// 클립보드를 못 쓰는 환경이면 글을 골라 둔 채로 '길게 눌러 복사'를 안내한다.
export interface TextPopupCtx {
  esc: (s: unknown) => string;
  openSheet: (html: string, opts?: { center?: boolean }) => void;
  toast: (msg: string) => void;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // 예전 방식: 보이지 않는 글 상자를 골라 복사
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
    document.body.append(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

export function openTextPopup(ctx: TextPopupCtx, title: string, text: string) {
  ctx.openSheet(
    `<h2>${ctx.esc(title)}</h2>
    <pre class="tp-text" tabindex="0" aria-label="${ctx.esc(title)} 글">${ctx.esc(text)}</pre>
    <p class="meta">이름·아이디 같은 개인 정보는 넣지 않았어요</p>
    <div class="sheet-actions"><button type="button" class="btn" data-sheet="close">닫기</button><button type="button" class="btn primary" data-tp="copy">복사</button></div>`,
    { center: true },
  );
  const btn = document.querySelector<HTMLButtonElement>('#sheet [data-tp="copy"]');
  if (btn)
    btn.onclick = async () => {
      if (await copyText(text)) return ctx.toast('복사했어요');
      const pre = document.querySelector('#sheet .tp-text');
      if (pre) getSelection()?.selectAllChildren(pre);
      ctx.toast('글을 길게 눌러 복사해 주세요');
    };
}
