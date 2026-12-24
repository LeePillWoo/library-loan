// 표지를 찾을 검색어 (같은 책인지는 same-book.ts)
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
