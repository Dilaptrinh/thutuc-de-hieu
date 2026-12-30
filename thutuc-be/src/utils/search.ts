export function normalizeSearch(input: string): string {
  return input
    .normalize('NFC')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildSearchText(title: string, keywords: readonly string[]): string {
  return normalizeSearch([title, ...keywords].join(' '));
}

export function escapeLikePattern(input: string): string {
  return input.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export function buildLikePattern(normalizedQuery: string): string {
  return `%${escapeLikePattern(normalizedQuery)}%`;
}
