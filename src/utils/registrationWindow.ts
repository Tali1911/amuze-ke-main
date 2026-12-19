/** Daily Ops and Attendance open on bookings made within this many months. */
export const RECENT_BOOKING_MONTHS = 6;

const pad = (value: number) => String(value).padStart(2, '0');

/** Today's date in Kenya, independent of the staff device's timezone. */
export const localDay = (now = new Date()) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(now);

/**
 * First booking date (YYYY-MM-DD) loaded for a reference day.
 * Month ends are clamped, so 31 Aug minus 6 months is 28/29 Feb, not March.
 */
export const recentBookingsStart = (referenceDay: string, months = RECENT_BOOKING_MONTHS): string => {
  const [year, month, day] = referenceDay.split('-').map(Number);
  if (!year || !month || !day) throw new Error(`Invalid date: ${referenceDay}`);
  const index = year * 12 + (month - 1) - months;
  const startYear = Math.floor(index / 12);
  const startMonth = index - startYear * 12;
  const lastDay = new Date(startYear, startMonth + 1, 0).getDate();
  return `${startYear}-${pad(startMonth + 1)}-${pad(Math.min(day, lastDay))}`;
};

/** Rows booked on or after a start date; matches the database's own comparison. */
export const bookedSince = <T extends { created_at?: string | null }>(rows: T[], startDate: string): T[] => {
  const start = new Date(startDate).getTime();
  return rows.filter(row => row.created_at && new Date(row.created_at).getTime() >= start);
};
