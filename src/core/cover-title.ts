export const key = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\[[^\]]*\]|[\s\p{P}]/gu, '');
function parts(title: string) {
  const clean = title.normalize('NFKC').replace(/[’‘]/g, "'").replace(/([a-z]) s\b/gi, "$1's").trim();
  const [main, sub] = clean.split(/\s*[:=]\s*/, 2);
  const volume = main!.match(/^(.+?)\s*\.\s*(\d+)\s*(?:,\s*(.+))?$/);
  return { clean, main: main!, sub, volume };
}

export function coverQueries(title: string) {
  const { clean, main, sub, volume } = parts(title);
  const raw = [clean, volume?.[3], main, sub, volume?.[1]];
  return [...new Set([...raw, ...raw.map(q => q?.replace(/'/g, ' ')), ...raw.map(q => q?.replace(/'/g, ''))].filter((q): q is string => !!q))];
}

export function sameTitle(title: string, other: string) {
  const a = parts(title), b = parts(other);
  if (!key(a.main)) return false;
  if (key(a.clean) === key(b.clean)) return true;
  if (a.volume && b.volume) return key(a.volume[1]!) === key(b.volume[1]!) && a.volume[2] === b.volume[2]
    && (!a.volume[3] || !b.volume[3] || key(a.volume[3]) === key(b.volume[3]));
  if (a.volume?.[3] && key(a.volume[3]) === key(b.main)) return true;
  if (a.sub && key(a.sub) === key(b.clean)) return true;
  return key(a.main) === key(b.main) && !(a.sub && b.sub);
}
