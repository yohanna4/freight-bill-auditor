/** "1,450.50" with 2 decimals -> 145050. null when it is not a number, or has more decimals than allowed. */
export function parseNumber(text: string, decimals: number): number | null {
  const match = /^\s*\$?\s*(\d{1,3}(?:,\d{3})+|\d{1,8})(?:\.(\d+))?\s*$/.exec(text);
  const rest = match?.[2] ?? '';
  if (!match || rest.length > decimals) return null;
  return Number(match[1]!.replaceAll(',', '') + rest.padEnd(decimals, '0'));
}

/** What a date and time field holds, with this computer's offset, so the day stays the day the person chose. */
export function withOffset(local: string): string | null {
  const date = new Date(local);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local) || Number.isNaN(date.getTime())) return null;
  const minutes = -date.getTimezoneOffset();
  const two = (value: number) => String(value).padStart(2, '0');
  return `${local}:00${minutes < 0 ? '-' : '+'}${two(Math.floor(Math.abs(minutes) / 60))}:${two(Math.abs(minutes) % 60)}`;
}
