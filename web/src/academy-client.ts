// 학원 커리큘럼 사이트(book.imsc21.com) 조회 (APK 전용, '확인하기'를 눌렀을 때만).
// 학생 이름·부모님 전화번호는 폰 키스토어 보관함('msc:<학생 id>')에만 두고, 폰에서 사이트로 바로 보낸다(우리 서버를 거치지 않음).
// 디버그 기록·문제 내용 복사·백업에는 넣지 않는다.
import { CapacitorHttp, registerPlugin } from '@capacitor/core';
import type { AcademyResponse } from '../../src/core/academy.ts';

const URL = 'https://book.imsc21.com/book/userInfo';

interface VaultPlugin {
  vaultSet(o: { key: string; value: string }): Promise<void>;
  vaultGet(o: { key: string }): Promise<{ value: string | null }>;
  vaultRemove(o: { key: string }): Promise<void>;
}
const Vault = registerPlugin<VaultPlugin>('SessionCookies');
const key = (studentId: string) => `msc:${studentId}`;

export const phoneDigits = (p: string) => p.replace(/\D/g, '');

export async function saveStudentSecret(studentId: string, name: string, phone: string): Promise<void> {
  await Vault.vaultSet({ key: key(studentId), value: JSON.stringify({ name: name.trim(), phone: phoneDigits(phone) }) });
}
export async function hasStudentSecret(studentId: string): Promise<boolean> {
  return !!(await Vault.vaultGet({ key: key(studentId) })).value;
}
/** 같은 학생(이름+전화) 알아보기용. 비교만 하고 저장하지 않음 */
export async function studentLoginOf(studentId: string): Promise<{ login: string } | null> {
  const raw = (await Vault.vaultGet({ key: key(studentId) })).value;
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { name?: string; phone?: string };
    return v.name && v.phone ? { login: `${v.name.trim()} ${phoneDigits(v.phone)}` } : null;
  } catch {
    return null;
  }
}
/** 이름만 바꾸기 (번호는 그대로) */
export async function renameStudentSecret(studentId: string, name: string): Promise<boolean> {
  const raw = (await Vault.vaultGet({ key: key(studentId) })).value;
  if (!raw) return false;
  const v = JSON.parse(raw) as { name: string; phone: string };
  await Vault.vaultSet({ key: key(studentId), value: JSON.stringify({ ...v, name: name.trim() }) });
  return true;
}

/** 화면 표시용 이름 (보관함에서 꺼내 메모리에만 둔다. 저장소·백업·디버그에는 안 들어감) */
const names = new Map<string, string>();
export const studentName = (id: string): string | null => names.get(id) ?? null;
export async function loadStudentNames(ids: string[]): Promise<boolean> {
  let changed = false;
  for (const id of ids) {
    if (names.has(id)) continue;
    try {
      const raw = (await Vault.vaultGet({ key: key(id) })).value;
      const n = raw ? (JSON.parse(raw) as { name?: string }).name?.trim() : '';
      if (n) {
        names.set(id, n);
        changed = true;
      }
    } catch {
      /* 보관함을 못 읽으면 '학생'으로 표시 */
    }
  }
  return changed;
}
export const forgetStudentName = (id: string) => names.delete(id);
export const rememberStudentName = (id: string, name: string) => names.set(id, name.trim());

export const removeStudentSecret = (studentId: string) => Vault.vaultRemove({ key: key(studentId) });

/** 사이트에 한 번 묻는다. 이름·전화는 보관함에서 꺼내 바로 보낸다 */
export async function fetchCurriculum(studentId: string): Promise<AcademyResponse> {
  const raw = (await Vault.vaultGet({ key: key(studentId) })).value;
  if (!raw) throw new Error('학생 정보를 다시 넣어 주세요');
  const { name, phone } = JSON.parse(raw) as { name: string; phone: string };
  const r = await CapacitorHttp.request({
    url: URL,
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' },
    data: { name, pPhone: phone },
    responseType: 'text',
    connectTimeout: 15000,
    readTimeout: 20000,
  });
  if (r.status !== 200) throw new Error(`학원 사이트 응답 ${r.status}`);
  try {
    return (typeof r.data === 'string' ? JSON.parse(r.data) : r.data) as AcademyResponse;
  } catch {
    throw new Error('학원 사이트 응답을 읽지 못했어요');
  }
}
