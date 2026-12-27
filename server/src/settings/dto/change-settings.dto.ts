import { ParsePipe } from '../../shared/parse.pipe.js';
import type { Records } from '../../store/records.js';

export const MAX_LIMIT_CENTS = 1_000_000;

export type Change = Partial<Pick<Records['settings'], 'limitCents' | 'automaticSending' | 'paused'>>;

/** Returns null for anything that is not a known setting with a sensible value. */
export function parseChange(value: unknown): Change | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  const valid = entries.length > 0 && entries.every(([name, setting]) => {
    if (name === 'automaticSending' || name === 'paused') return typeof setting === 'boolean';
    return name === 'limitCents' && Number.isInteger(setting) && setting >= 0 && setting <= MAX_LIMIT_CENTS;
  });
  return valid ? (Object.fromEntries(entries) as Change) : null;
}

export const changeSettingsPipe = new ParsePipe<Change>(parseChange, 'Unknown setting or value');
