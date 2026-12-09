export function shortId(): string {
  return Math.random().toString(36).slice(2, 8);
}

export function newId(prefix: string): string {
  return `${prefix}-${Date.now()}-${shortId()}`;
}
