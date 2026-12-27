import type { IssueSummary } from '../api/types';

export const money = (cents: number) => (Math.abs(cents) / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

/** Fuel prices have three decimals: 5015 is $5.015. */
export const mills = (value: number) => `$${(value / 1000).toFixed(3)}`;

export const shortDay = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

export function ago(iso: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} hour${hours === 1 ? '' : 's'} ago` : `on ${when(iso)}`;
}

/** What happens next, with the date of the next reminder or how long it has waited for a person. */
export function nextStep({ next, nextAction, daysWaiting }: IssueSummary): string {
  if (nextAction) return `${next}. ${nextAction.kind === 'REMINDER' ? 'Reminder' : 'Comes back to you'} on ${day(nextAction.at)} if they don’t reply`;
  return daysWaiting > 0 ? `${next}. Waiting for you for ${daysWaiting} working day${daysWaiting === 1 ? '' : 's'}` : next;
}
