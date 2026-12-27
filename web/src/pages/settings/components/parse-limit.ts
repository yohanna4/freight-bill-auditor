/** "200" or "1,250.50" -> cents. null when it is not an amount from $0 to $10,000. */
export function parseLimit(text: string): number | null {
  const match = /^\s*\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s*$/.exec(text);
  if (!match) return null;
  const cents = Number(match[1]!.replaceAll(',', '')) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return cents <= 1_000_000 ? cents : null;
}
