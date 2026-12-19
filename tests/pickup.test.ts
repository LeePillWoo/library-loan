import { describe, expect, it } from 'vitest';
import { isTemporarilyClosed, libraryById } from '../src/core/libraries.ts';
import { parsePickupFromText, pickupOptions, resolvePickup } from '../src/core/pickup.ts';

const TODAY = new Date(2026, 11, 19);

describe('resolvePickup', () => {
  it('아무 지정 없으면 설정 기본값 = 귀인동(꿈드림)작은도서관', () => {
    const d = resolvePickup({}, undefined, undefined, TODAY);
    expect(d).toMatchObject({ pickupId: 'anyang-small-56', reason: 'config', provisional: false });
  });

  it('직접 지정 > 저장한 기본값', () => {
    const d = resolvePickup({ requestedId: 'anyang-seoksu', savedDefaultId: 'anyang-manan' }, undefined, undefined, TODAY);
    expect(d).toMatchObject({ pickupId: 'anyang-seoksu', reason: 'requested', provisional: false });
  });

  it('저장한 기본값을 쓴다', () => {
    expect(resolvePickup({ savedDefaultId: 'anyang-manan' }, undefined, undefined, TODAY).pickupId).toBe('anyang-manan');
  });

  it('휴관 도서관(평촌)을 지정하면 경고 후 다음 후보로', () => {
    const d = resolvePickup({ requestedId: 'anyang-pyeongchon' }, undefined, undefined, TODAY);
    expect(d.pickupId).toBe('anyang-small-56');
    expect(d.warnings[0]).toContain('평촌도서관');
  });

  it('의왕 도서관은 수령처가 될 수 없다', () => {
    const d = resolvePickup({ requestedId: 'uiwang-global' }, undefined, undefined, TODAY);
    expect(d.pickupId).toBe('anyang-small-56');
    expect(d.warnings[0]).toContain('안양시');
  });

  it('수령처 선택지에서 평촌·안양어린이·스마트·의왕 제외', () => {
    const ids = pickupOptions(undefined, TODAY).map((l) => l.id);
    expect(ids).toContain('anyang-small-56');
    for (const bad of ['anyang-pyeongchon', 'anyang-children', 'anyang-beomgye-smart', 'uiwang-global']) {
      expect(ids).not.toContain(bad);
    }
  });

  it('평촌 휴관은 2027년이 되면 풀린다', () => {
    const lib = libraryById('anyang-pyeongchon')!;
    expect(isTemporarilyClosed(lib, TODAY)).toBe(true);
    expect(isTemporarilyClosed(lib, new Date(2027, 0, 2))).toBe(false);
  });
});

describe('parsePickupFromText', () => {
  it('문장에서 도서관 이름 찾기', () => {
    expect(parsePickupFromText('귀인동 작은도서관으로 받아줘')?.id).toBe('anyang-small-56');
    expect(parsePickupFromText('귀인동꿈드림작은도서관으로')?.id).toBe('anyang-small-56');
    expect(parsePickupFromText('석수로 보내줘')?.id).toBe('anyang-seoksu');
    expect(parsePickupFromText('그냥 알아서')).toBeNull();
  });
});
