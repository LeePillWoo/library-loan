// 길게 눌러 끌어 옮기기 (앱 공통 정렬). 버튼·화살표 없이:
// - 짧게 누르면 원래 동작(클릭) 그대로
// - 길게(0.45초) 누르면 그 항목이 살짝 떠오르고(확대·그림자, .drag-lift) 폰이 톡 떨린다
// - 끌면 다른 항목이 스르륵 비켜 주고(.drag-shift, transform), 놓은 자리 순서를 onOrder(ids) 로 넘긴다 → 부르는 쪽이 저장하고 다시 그린다
// - 누른 채 10px 넘게 움직이면(스크롤) 끌기를 시작하지 않는다
// 항목은 container 의 직속 자식 중 [data-sort-id] 를 가진 것. 안에 또 다른 정렬 목록이 있으면 가장 안쪽 항목만 움직인다.
import { registerPlugin } from '@capacitor/core';

const Haptic = registerPlugin<{ tick(): Promise<void> }>('Haptic');

/** 떠오를 때 톡: 앱은 네이티브 햅틱, 웹은 진동 API(되는 곳만) */
export function hapticTick() {
  void Haptic.tick().catch(() => {
    try {
      navigator.vibrate?.(15);
    } catch {
      /* 진동 없음 */
    }
  });
}

/** 순서 목록에서 from 을 to 자리로 옮긴 새 배열 */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  const out = list.slice();
  const [x] = out.splice(from, 1);
  if (x === undefined) return list;
  out.splice(Math.max(0, Math.min(to, out.length)), 0, x);
  return out;
}

export interface DragSortOptions {
  /** 놓았을 때 새 순서 (data-sort-id 값). 순서가 그대로면 부르지 않는다 */
  onOrder: (ids: string[]) => void;
  /** 길게 누르는 시간 (ms) */
  hold?: number;
  /** 새 자리를 무엇으로 정할지: 항목 가운데(기본) / 손가락 위치(키 큰 카드처럼 항목 높이가 제각각일 때) */
  by?: 'center' | 'pointer';
}

const LIFT = 'drag-lift';
const SHIFT = 'drag-shift';

export function dragSort(container: HTMLElement, opts: DragSortOptions) {
  const hold = opts.hold ?? 450;
  const items = () => Array.from(container.children).filter((el): el is HTMLElement => el instanceof HTMLElement && el.hasAttribute('data-sort-id'));

  for (const item of items()) {
    let timer = 0;
    let dragging = false;
    let startY = 0;
    let startX = 0;
    let from = 0;
    let to = 0;
    let rects: DOMRect[] = [];
    let swallowClick = false;

    const blockScroll = (e: TouchEvent) => {
      if (dragging) e.preventDefault();
    };

    const reset = () => {
      clearTimeout(timer);
      if (!dragging) return;
      dragging = false;
      document.removeEventListener('touchmove', blockScroll);
      for (const el of items()) {
        el.style.transform = '';
        el.classList.remove(LIFT, SHIFT);
      }
      container.classList.remove('drag-sorting');
    };

    item.addEventListener('contextmenu', (e) => {
      if (dragging || timer) e.preventDefault();
    });

    item.addEventListener('pointerdown', (e) => {
      // 안쪽 정렬 목록의 항목을 누른 거면 그쪽이 맡는다
      const inner = (e.target as Element | null)?.closest?.('[data-sort-id]');
      if (inner && inner !== item) return;
      if (!e.isPrimary || e.button !== 0) return;
      startX = e.clientX;
      startY = e.clientY;
      swallowClick = false;
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = 0;
        const list = items();
        from = to = list.indexOf(item);
        if (from < 0) return;
        rects = list.map((el) => el.getBoundingClientRect());
        dragging = true;
        swallowClick = true;
        try {
          item.setPointerCapture(e.pointerId);
        } catch {
          /* 이미 놓음 */
        }
        document.addEventListener('touchmove', blockScroll, { passive: false });
        container.classList.add('drag-sorting');
        item.classList.add(LIFT);
        for (const el of list) if (el !== item) el.classList.add(SHIFT);
        hapticTick();
      }, hold);
    });

    item.addEventListener('pointermove', (e) => {
      if (!dragging) {
        if (timer && Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
          clearTimeout(timer);
          timer = 0;
        }
        return;
      }
      e.preventDefault();
      const dy = e.clientY - startY;
      item.style.transform = `translateY(${dy}px) scale(1.03)`;
      const me = rects[from]!;
      const center = opts.by === 'pointer' ? e.clientY : me.top + me.height / 2 + dy;
      // 가운데(또는 손가락)가 지나간 항목 수로 새 자리
      let next = from;
      rects.forEach((r, i) => {
        // 손가락 기준이면 키 큰 항목도 가장자리에서 48px 들어가면 넘어간 것으로
        const mid = opts.by === 'pointer' ? (i < from ? r.bottom - Math.min(r.height / 2, 48) : r.top + Math.min(r.height / 2, 48)) : r.top + r.height / 2;
        if (i < from && center < mid) next = Math.min(next, i);
        if (i > from && center > mid) next = Math.max(next, i);
      });
      to = next;
      const gap = me.height + (rects.length > 1 ? Math.abs((rects[1]!.top - rects[0]!.bottom)) : 0);
      items().forEach((el, i) => {
        if (el === item) return;
        const shift = from < to && i > from && i <= to ? -gap : from > to && i >= to && i < from ? gap : 0;
        el.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    });

    const finish = () => {
      if (!dragging) {
        clearTimeout(timer);
        timer = 0;
        return;
      }
      const ids = items().map((el) => el.dataset.sortId!);
      const moved = from !== to;
      reset();
      if (moved) opts.onOrder(moveItem(ids, from, to));
    };
    item.addEventListener('pointerup', finish);
    item.addEventListener('pointercancel', () => {
      clearTimeout(timer);
      timer = 0;
      if (dragging) finish();
    });

    // 끌기 뒤 손을 떼며 생기는 클릭(열기·펼치기)은 먹는다
    item.addEventListener(
      'click',
      (e) => {
        if (!swallowClick) return;
        swallowClick = false;
        e.preventDefault();
        e.stopPropagation();
      },
      true,
    );
  }
}
