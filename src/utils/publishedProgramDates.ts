import { format } from 'date-fns';
import { parseLocalDate } from './dateUtils';

const programTypesByForm: Record<string, string[]> = {
  easter: ['easter-camp'],
  summer: ['summer-camp'],
  'end-year': ['end-year-camp'],
  'mid-term-feb-march': ['mid-term-feb'],
  'mid-term-may-june': ['mid-term-may'],
  'mid-term-october': ['mid-term-oct'],
  'mid-term': ['mid-term-feb', 'mid-term-may', 'mid-term-oct'],
  'day-camps': ['day-camps'],
  'little-forest': ['little-forest'],
  homeschooling: ['homeschooling'],
  'weekend-tamasha': ['weekend-tamasha'],
};

interface ProgramSchedule {
  programType?: string;
  location?: string;
  start: Date | string;
  end: Date | string;
  eventDates?: string[];
}

const kenyaDayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function getKenyaToday(now = new Date()): string {
  const parts = kenyaDayFormatter.formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((value) => value.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function millisecondsUntilKenyaMidnight(now = new Date()): number {
  const midnight = Date.parse(`${getKenyaToday(now)}T00:00:00+03:00`);
  return midnight + 24 * 60 * 60 * 1000 - now.getTime() + 50;
}

function isDateOnly(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && format(parseLocalDate(value), 'yyyy-MM-dd') === value;
}

export function upcomingDates(dates: string[], now = new Date()): string[] {
  const today = getKenyaToday(now);
  return [...new Set(dates.filter((date) => isDateOnly(date) && date >= today))].sort();
}

function calendarDay(value: Date | string): string | undefined {
  if (isDateOnly(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : getKenyaToday(date);
}

/**
 * Staff type venues freely in the calendar ("Karura Forest, Thigiri lane, Gate F");
 * map those spellings onto the venue keys the forms use so dates are not hidden.
 */
export function normalizeProgramLocation(value?: string | null): string {
  const text = (value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (/k[au]rura|thigiri|gate\s*f\b/.test(text)) return 'kurura gate f';
  if (/ngong/.test(text)) return 'ngong sanctuary';
  return text;
}

/** Specific staff-published dates take precedence over an event's bounding range. */
export function getPublishedProgramDates(
  events: ProgramSchedule[], formKey: string, location?: string, now = new Date(),
): string[] {
  const programTypes = programTypesByForm[formKey] || [];
  let matching = events.filter((event) => event.programType && programTypes.includes(event.programType));
  if (location && matching.some((event) => event.location?.trim())) {
    const target = normalizeProgramLocation(location);
    matching = matching.filter((event) => normalizeProgramLocation(event.location) === target);
  }

  const dates: string[] = [];
  for (const event of matching) {
    if (event.eventDates?.length) {
      dates.push(...event.eventDates);
      continue;
    }
    const start = calendarDay(event.start);
    const end = calendarDay(event.end);
    if (!start || !end) continue;
    const current = parseLocalDate(start);
    const endDate = parseLocalDate(end);
    while (current <= endDate) {
      dates.push(format(current, 'yyyy-MM-dd'));
      current.setDate(current.getDate() + 1);
    }
  }
  return upcomingDates(dates, now);
}

export function resolveProgramDates(
  published: string[], fallback: string[] = [], calendarOnly = false, now = new Date(),
): string[] {
  return upcomingDates(calendarOnly || published.length ? published : fallback, now);
}

export function retainAvailableDates(selected: string[], available: string[]): string[] {
  return selected.filter((date) => available.includes(date));
}