/** Match PostgreSQL marketplace_search; preserve display text and treat LIKE metacharacters literally. */
export function searchPattern(value?:string):string|undefined{
 const term=value?.trim();
 if(!term)return undefined;
 const normalized=term.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d');
 return '%'+normalized.replace(/[\\%_]/g,'\\$&')+'%';
}

export function searchNormalized(value?: string): string | undefined {
  const term = value?.trim();
  if (!term) return undefined;
  return term.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
}

export function searchRegexPattern(value?: string): string | undefined {
  const normalized = searchNormalized(value);
  if (!normalized) return undefined;
  return normalized.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
}

/** Distinct normalized words of a query, regex-escaped, for word-by-word matching (at most 8). */
export function searchTerms(value?: string): string[] {
  const normalized = searchNormalized(value);
  if (!normalized) return [];
  // A single digit can distinguish product models such as "mẫu 3".
  const mixed = /\p{L}/u.test(normalized);
  const words = normalized.split(/[^\p{L}\p{N}]+/u).filter(word => word.length >= 2 || (mixed && /^\d$/.test(word)));
  return [...new Set(words)].slice(0, 8).map(word => word.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'));
}
