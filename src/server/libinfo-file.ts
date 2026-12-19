// 내 PC(node.ts)용 KV 흉내: .cache/libinfo.json 파일 하나
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { KvLike } from '../sources/libinfo-refresh.ts';

export function fileKv(path = '.cache/libinfo.json'): KvLike {
  let mem: Record<string, string> = {};
  try {
    mem = JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>;
  } catch {
    /* 처음 */
  }
  return {
    async get(key) {
      return mem[key] ?? null;
    },
    async put(key, value) {
      mem[key] = value;
      mkdirSync(path.replace(/\/[^/]+$/, ''), { recursive: true });
      writeFileSync(path, JSON.stringify(mem));
    },
  };
}
