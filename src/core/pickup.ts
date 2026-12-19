import pickupJson from '../../config/pickup.json' with { type: 'json' };
import { LIBRARIES, libraryById, pickupProblem } from './libraries.ts';
import type { Library } from './types.ts';

export const PICKUP_CONFIG = pickupJson as {
  defaultPickupId: string;
  defaultIsProvisional: boolean;
  provisionalNote: string;
  maxFavorites: number;
  /** 주간 신청 요일 기본값 (0=일 … 3=수) */
  defaultRoutineWeekday: number;
  /** 처음 '내 도서관'으로 고를 도시 (기본: 안양만) */
  defaultMyLibraryCities: string[];
};

export interface PickupInput {
  /** 이번 요청에서 직접 지정 ("OO도서관으로 받아줘") */
  requestedId?: string | null;
  /** 폰에 저장한 기본 수령처 */
  savedDefaultId?: string | null;
}

export interface PickupDecision {
  pickupId: string;
  reason: 'requested' | 'saved' | 'config';
  provisional: boolean;
  warnings: string[];
}

/** 수령처 결정: 직접 지정 > 폰에 저장한 기본값 > 설정 파일 기본값. 못 쓰는 곳은 건너뛰고 이유를 남긴다. */
export function resolvePickup(
  input: PickupInput,
  libs: Library[] = LIBRARIES,
  config = PICKUP_CONFIG,
  today: Date = new Date(),
): PickupDecision {
  const warnings: string[] = [];
  const tries: Array<[string | null | undefined, PickupDecision['reason']]> = [
    [input.requestedId, 'requested'],
    [input.savedDefaultId, 'saved'],
    [config.defaultPickupId, 'config'],
  ];
  for (const [id, reason] of tries) {
    if (!id) continue;
    const lib = libraryById(id, libs);
    if (!lib) {
      warnings.push(`알 수 없는 수령처: ${id}`);
      continue;
    }
    const problem = pickupProblem(lib, today);
    if (problem) {
      warnings.push(`${lib.name}: ${problem}`);
      continue;
    }
    return {
      pickupId: lib.id,
      reason,
      provisional: reason === 'config' && config.defaultIsProvisional,
      warnings,
    };
  }
  // 설정이 전부 틀렸을 때의 마지막 안전장치: 수령 가능한 첫 도서관
  const fallback = libs.find((l) => !pickupProblem(l, today));
  if (!fallback) throw new Error('수령 가능한 도서관이 설정에 없습니다');
  warnings.push(`기본 수령처를 쓸 수 없어 ${fallback.name}(으)로 정했어요`);
  return { pickupId: fallback.id, reason: 'config', provisional: true, warnings };
}

/** 수령처로 고를 수 있는 도서관 목록 (화면 선택지) */
export function pickupOptions(libs: Library[] = LIBRARIES, today: Date = new Date()): Library[] {
  return libs.filter((l) => !pickupProblem(l, today));
}

const norm = (s: string) => s.replace(/[\s()]/g, '').replace(/^(안양시|의왕시|의왕)/, '');

/** "귀인동 작은도서관으로 받아줘" 같은 문장에서 도서관 찾기. 이름이 긴 것부터 맞춘다. */
export function parsePickupFromText(text: string, libs: Library[] = LIBRARIES): Library | null {
  const t = norm(text);
  const sorted = [...libs].sort((a, b) => norm(b.name).length - norm(a.name).length);
  for (const lib of sorted) {
    const n = norm(lib.name);
    if (t.includes(n)) return lib;
  }
  for (const lib of sorted) {
    const short = norm(lib.name).replace(/(작은)?도서관$/, '');
    if (short.length >= 2 && t.includes(short)) return lib;
  }
  // "귀인동 작은도서관" ↔ "귀인동(꿈드림)작은도서관": 괄호 앞 동 이름으로
  for (const lib of sorted) {
    const head = lib.name.split('(')[0]!.replace(/\s/g, '');
    if (lib.name.includes('(') && head.length >= 2 && t.includes(head)) return lib;
  }
  return null;
}
