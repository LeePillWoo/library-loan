import { expect, test } from 'vitest';
import { regroup } from '../web/src/avatar.ts';
import { art } from '../web/src/avatar-art.ts';

test('가족 아이콘은 직접 그린 SVG 도형으로만 구성한다', () => {
  expect(Object.keys(art)).toHaveLength(24);
  for (const drawing of Object.values(art)) expect(drawing).not.toMatch(/image|href|script|foreignObject/);
});

test('같은 사람 연결, 함께 변경, 분리와 기본값 복원', () => {
  const linked = regroup([], 'b', '곰', 'a');
  const changed = regroup(linked, 'a', '꽃', 'keep');
  expect(changed).toEqual([{ ids: ['b', 'a'], icon: '꽃' }]);
  expect(regroup(changed, 'b', '', '')).toEqual([{ ids: ['a'], icon: '꽃' }]);
  expect(regroup(changed, 'a', '', 'keep')).toEqual([{ ids: ['b', 'a'], icon: '' }]);
});
