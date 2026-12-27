const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * Turns a printed US date into YYYY-MM-DD: "2026-12-24", "12/24/2026",
 * "December 24, 2026" or "24 Dec 2026". Returns null for anything else.
 */
export function parsePrintedDate(printed: string): string | null {
  const value = printed.trim().toLowerCase();
  const monthOf = (name = '') => MONTHS.findIndex((month) => name.startsWith(month)) + 1;
  let match: RegExpExecArray | null;
  let parts: [number, number, number] | null = null;
  if ((match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value))) parts = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value))) parts = [Number(match[3]), Number(match[1]), Number(match[2])];
  else if ((match = /^([a-z]{3,9})\.? (\d{1,2}),? (\d{4})$/.exec(value))) parts = [Number(match[3]), monthOf(match[1]), Number(match[2])];
  else if ((match = /^(\d{1,2}) ([a-z]{3,9})\.?,? (\d{4})$/.exec(value))) parts = [Number(match[3]), monthOf(match[2]), Number(match[1])];
  if (!parts) return null;
  const [year, month, day] = parts;
  const date = new Date(Date.UTC(year, month - 1, day));
  // Refuses dates that do not exist, such as 30 February.
  if (month < 1 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}
