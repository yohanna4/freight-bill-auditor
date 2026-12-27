const DAY = 24 * 60 * 60_000;
/** The loads in this version are picked up in this time zone. */
const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short' });
const isWorkingDay = (time: number) => !['Sat', 'Sun'].includes(weekday.format(time));

/** Moves on by working days, Monday to Friday. Public holidays count as working days. */
export function addWorkingDays(from: Date, days: number): Date {
  let time = from.getTime();
  for (let left = days; left > 0;) {
    time += DAY;
    if (isWorkingDay(time)) left -= 1;
  }
  return new Date(time);
}

/** Full working days that have passed. */
export function workingDaysSince(from: Date, now: Date): number {
  let days = 0;
  while (days < 60 && addWorkingDays(from, days + 1) <= now) days += 1;
  return days;
}
