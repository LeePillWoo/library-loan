import { describe, expect, it } from 'vitest';
import { leaseHolder, withAccountLease } from '../web/src/account-lease.ts';

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

describe('한 번에 한 계정 (쿠키 저장소가 하나)', () => {
  it('다른 계정은 앞 계정이 끝날 때까지 기다린다 (안양 읽는 중 의왕이 쿠키를 지우지 않게)', async () => {
    const log: string[] = [];
    const a = withAccountLease('anyang', async () => {
      log.push('a start');
      await tick(20);
      log.push('a end');
    });
    const b = withAccountLease('uiwang', async () => {
      log.push('b start');
      await tick(1);
      log.push('b end');
    });
    await Promise.all([a, b]);
    expect(log).toEqual(['a start', 'a end', 'b start', 'b end']);
    expect(leaseHolder()).toBeNull();
  });

  it('같은 계정 안에서 또 불러도 막히지 않는다 (재로그인 → 내 서재 읽기)', async () => {
    const r = await withAccountLease('uiwang', () => withAccountLease('uiwang', async () => 'inner'));
    expect(r).toBe('inner');
  });

  it('실패해도 다음 계정 차례가 온다', async () => {
    await expect(withAccountLease('a', async () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect(await withAccountLease('b', async () => 1)).toBe(1);
  });

  it('세 계정이 기다리면 하나씩', async () => {
    const running = new Set<string>();
    let maxTogether = 0;
    const job = (id: string) =>
      withAccountLease(id, async () => {
        running.add(id);
        maxTogether = Math.max(maxTogether, running.size);
        await tick(3);
        running.delete(id);
      });
    await Promise.all([job('x'), job('y'), job('z'), job('x')]);
    expect(maxTogether).toBe(1);
  });
});
