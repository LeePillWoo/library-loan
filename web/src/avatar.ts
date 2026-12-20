import { art } from './avatar-art.ts';
import { LocalStorageStore, Repo } from './storage.ts';
import { studentName } from './academy-client.ts';

const store = new LocalStorageStore();
const repo = new Repo(store);
const key = 'family-avatars';
type Person = { ids: string[]; icon: string };
const people = () => store.get<Person[]>(key) ?? [];
/** 같은 사람으로 연결된 계정 id 묶음 (회원증 사람별 보기) */
export const personGroups = () => people().map((g) => g.ids);
const find = (groups: Person[], id: string) => groups.find((g) => g.ids.includes(id));
const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

export function regroup(groups: Person[], id: string, icon: string, link: string): Person[] {
  const old = find(groups, id);
  const target = link === 'keep' ? old : find(groups, link);
  const ids = new Set([...(target?.ids ?? []), id]);
  if (link && link !== 'keep') ids.add(link);
  const rest = groups.map((g) => ({ ...g, ids: g.ids.filter((x) => !ids.has(x)) })).filter((g) => g.ids.length);
  if (icon || ids.size > 1) rest.push({ ids: [...ids], icon });
  return rest;
}

const backgrounds = ['#e2f6ee', '#fff2e6', '#e9f6fc', '#f1edfc', '#e5f7f3', '#fff8dc'];
function draw(icon: string, name: string, size: number) {
  const i = Object.keys(art).indexOf(icon);
  const content =
    i < 0
      ? escape(Array.from(name.trim())[0] || '?')
      : `<svg viewBox="0 0 48 48" stroke="#786b61" stroke-width="1.12" stroke-linejoin="round" stroke-linecap="round">${art[icon]}</svg>`;
  return `<span class="family-face" aria-hidden="true" style="--diam:${size}px;background:${backgrounds[Math.max(i, 0) % 6]}">${content}</span>`;
}
export function avatar(id: string | undefined, name: string, size: 24 | 32 | 48 = 24) {
  return id ? draw(find(people(), id)?.icon ?? '', name, size) : '';
}

export function avatarPicker(id = '', name = '', mode: 'details' | 'sheet' = 'details') {
  const groups = people();
  const current = find(groups, id);
  const choices = [
    ...repo.accounts().map((a) => ({ id: a.id, name: a.nickname, site: a.site === 'uiwang' ? '의왕' : '안양' })),
    ...repo.purpleAccounts().map((a) => ({ id: a.id, name: a.nickname, site: '퍼플' })),
    ...repo.students().map((s) => ({ id: s.id, name: studentName(s.id) || s.nickname || '학생', site: '학원' })),
  ].filter((a) => a.id !== id);
  const linked = choices.filter((a) => current?.ids.includes(a.id));
  const icon = current?.icon ?? '';
  const choicesHtml = `
    ${
      choices.length
        ? `<label>같은 사람<select name="person">
      ${linked.length ? `<option value="keep">함께 변경 · ${linked.map((a) => escape(a.name + ' ' + a.site)).join(', ')}</option>` : ''}
      <option value="">이 계정만 따로</option>
      ${choices
        .filter((a) => !linked.includes(a))
        .map(
          (a) =>
            `<option value="${escape(a.id)}" data-face="${escape(find(groups, a.id)?.icon ?? '')}">${escape(a.name || '별명 없음')} · ${a.site}</option>`,
        )
        .join('')}
    </select></label><small>연결하면 아이콘이 함께 바뀌어요.</small>`
        : ''
    }
    <div class="family-grid">${['', ...Object.keys(art)].map((k) => `<label title="${k || '이름 첫 글자'}"><input type="radio" name="avatar" aria-label="${k || '이름 첫 글자'}" value="${k}" ${icon === k ? 'checked' : ''}>${draw(k, name, 48)}</label>`).join('')}</div>
  `;
  if (mode === 'sheet') return `<div class="family-picker">${choicesHtml}</div>`;
  return `<details class="family-picker">
    <summary>${draw(icon, name, 32)} 가족 아이콘 고르기</summary>
    ${choicesHtml}
    ${id && repo.accounts().some((a) => a.id === id) ? '<button type="submit" class="btn">아이콘 저장</button>' : ''}
  </details>`;
}
export function saveAvatar(fd: FormData, id: string) {
  if (fd.has('avatar')) store.set(key, regroup(people(), id, String(fd.get('avatar')), String(fd.get('person') ?? '')));
}

export function bindAvatars() {
  function refresh(form: HTMLFormElement, linkChanged = false) {
    const picker = form.querySelector('.family-picker');
    if (!picker) return;
    const name = form.querySelector<HTMLInputElement>('[name=nickname],[name=name]')?.value.trim() ?? form.dataset.familyName ?? '';
    const select = picker.querySelector<HTMLSelectElement>('select');
    let match = false;
    for (const opt of Array.from(select?.options ?? [])) {
      if (!opt.hasAttribute('data-face')) continue;
      const text = opt.text.replace(' (추천)', '');
      const same = !!name && text.startsWith(name + ' · ');
      opt.text = text + (same ? ' (추천)' : '');
      match ||= same;
    }
    const radios = picker.querySelectorAll<HTMLInputElement>('input');
    const chosen = select?.selectedOptions[0];
    if (linkChanged && chosen?.value) {
      const radio = Array.from(radios).find((r) => (chosen.value === 'keep' ? r.defaultChecked : r.value === chosen.dataset.face));
      if (radio) radio.checked = true;
    }
    const icon = Array.from(radios).find((r) => r.checked)?.value ?? '';
    const summary = picker.querySelector('summary');
    if (summary) summary.innerHTML =
      draw(icon, name, 32) + (match && !select?.value ? ' 같은 이름이 있어요 · 연결하기' : ' 가족 아이콘 고르기');
    picker.querySelector('.family-grid .family-face')!.outerHTML = draw('', name, 48);
  }
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (
      (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) &&
      el.form &&
      ['nickname', 'name', 'person', 'avatar'].includes(el.name)
    )
      refresh(el.form, el.name === 'person');
  });
  document.addEventListener(
    'toggle',
    (e) => {
      if (e.target instanceof HTMLDetailsElement && e.target.open && e.target.matches('.family-picker')) {
        const form = e.target.closest('form');
        if (form) refresh(form);
      }
    },
    true,
  );
}

export function forgetAvatar(id: string) {
  store.set(key, regroup(people(), id, '', ''));
}

/** 같은 사람 묶음 (로그인 관리 화면에서 사람별로 모을 때) */
export const familyGroups = (): Array<{ ids: string[]; icon: string }> => people();
