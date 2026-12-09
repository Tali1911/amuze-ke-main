import { format } from 'date-fns';
import { parseLocalDate } from './dateUtils';
import { getKenyaToday, upcomingDates } from './publishedProgramDates';

export const TAMASHA_CAMP_TYPE = 'weekend-tamasha' as const;
export const TAMASHA_PROGRAM_NAME = 'Weekend Tamasha';

/** Stored venue keys match the other camp forms so staff filters keep working. */
export const TAMASHA_LOCATIONS = [
  { value: 'Kurura Gate F', label: 'Sigiria (Karura Forest Gate F)' },
  { value: 'Ngong Sanctuary', label: 'Ngong Road Forest Sanctuary (Block A)' },
] as const;

export const tamashaLocationLabel = (value?: string | null): string =>
  TAMASHA_LOCATIONS.find((location) => location.value === value)?.label || value || '';

export interface TamashaOption {
  id: string;
  label: string;
  detail: string;
  /** 0 means "not priced yet": shown as pay on the day, never bookable online. */
  price: number;
  kind: 'tamasha' | 'station';
  /** Only one option per group can be chosen for a child on a day. */
  group: string;
  locations: string[];
  /** What an adult joining the child pays; missing or 0 means the child price. */
  adultPrice?: number;
}

/** Adults may only join these stations, and only alongside a child booked on them. */
export const ADULT_TAMASHA_GROUPS = ['archery', 'painting', 'trampoline'] as const;
export const TAMASHA_ADULT_PREFIX = 'Adult: ';

export const tamashaOptionAllowsAdult = (option?: Pick<TamashaOption, 'kind' | 'group'> | null): boolean =>
  !!option && option.kind === 'station' && (ADULT_TAMASHA_GROUPS as readonly string[]).includes(option.group);

export const tamashaAdultPrice = (option: TamashaOption): number => {
  if (!tamashaOptionAllowsAdult(option)) return 0;
  return typeof option.adultPrice === 'number' && Number.isFinite(option.adultPrice) && option.adultPrice > 0
    ? Math.round(option.adultPrice) : option.price;
};

/** Drops adult picks whose child activity was removed or swapped for another variant. */
export const pruneTamashaAdults = (adultIds: string[] | undefined, childIds: string[], options: TamashaOption[]): string[] =>
  (adultIds || []).filter((id) => childIds.includes(id) && tamashaOptionAllowsAdult(options.find((option) => option.id === id)));

const BOTH = TAMASHA_LOCATIONS.map((location) => location.value as string);
const SIGIRIA = ['Kurura Gate F'];
const NGONG = ['Ngong Sanctuary'];

/** Prices are defaults only; Marketing overrides them in the Weekend Tamasha editor. */
export const DEFAULT_TAMASHA_OPTIONS: TamashaOption[] = [
  { id: 'tamasha', label: '3-hour themed Tamasha', detail: 'Up to 3 hours', price: 1500, kind: 'tamasha', group: 'tamasha', locations: BOTH },
  { id: 'rope-2-rounds', label: 'Rope course', detail: '2 rounds or less', price: 600, kind: 'station', group: 'rope', locations: SIGIRIA },
  { id: 'rope-1-hour', label: 'Rope course', detail: '1 hour', price: 1000, kind: 'station', group: 'rope', locations: SIGIRIA },
  { id: 'archery-10-arrows', label: 'Archery', detail: '10 arrows', price: 600, kind: 'station', group: 'archery', locations: NGONG },
  { id: 'archery-45-min', label: 'Archery', detail: '45 minutes', price: 1000, kind: 'station', group: 'archery', locations: NGONG },
  { id: 'trampoline', label: 'Trampoline', detail: '1 hour', price: 300, kind: 'station', group: 'trampoline', locations: NGONG },
  { id: 'painting', label: 'Painting', detail: '', price: 700, kind: 'station', group: 'painting', locations: BOTH },
  { id: 'bike-training', label: 'Bike training', detail: '1 hour session', price: 1500, kind: 'station', group: 'bike', locations: BOTH },
];

const cleanPrice = (value: unknown, fallback: number): number => {
  const amount = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof amount === 'number' && Number.isFinite(amount) && amount >= 0 ? Math.round(amount) : fallback;
};

/** CMS may change prices and wording; which venue offers what stays fixed here. */
export function mergeTamashaOptions(saved?: unknown): TamashaOption[] {
  const list = Array.isArray(saved) ? saved as Array<Partial<TamashaOption>> : [];
  return DEFAULT_TAMASHA_OPTIONS.map((option) => {
    const override = list.find((item) => item?.id === option.id);
    if (!override) return option;
    return {
      ...option,
      label: typeof override.label === 'string' && override.label.trim() ? override.label.trim() : option.label,
      detail: typeof override.detail === 'string' ? override.detail.trim() : option.detail,
      price: cleanPrice(override.price, option.price),
      ...(tamashaOptionAllowsAdult(option) && cleanPrice(override.adultPrice, 0) > 0
        ? { adultPrice: cleanPrice(override.adultPrice, 0) } : {}),
    };
  });
}

export const tamashaOptionName = (option: Pick<TamashaOption, 'label' | 'detail'>): string =>
  option.detail ? `${option.label} (${option.detail})` : option.label;

export const isTamashaOptionBookable = (option: TamashaOption): boolean => option.price > 0;

export const tamashaOptionsForLocation = (options: TamashaOption[], location?: string): TamashaOption[] =>
  options.filter((option) => !!location && option.locations.includes(location));

/** Walk-in session choices for staff: one bookable activity per child per day at the venue. */
export const tamashaSessions = (options: TamashaOption[], location?: string) =>
  tamashaOptionsForLocation(options, location).filter(isTamashaOptionBookable)
    .map((option) => ({ value: option.id, label: tamashaOptionName(option), price: option.price, adultPrice: tamashaAdultPrice(option) }));

/** Choosing the Tamasha clears stations and the reverse; variants of one station replace each other. */
export function toggleTamashaOption(current: string[], id: string, options: TamashaOption[]): string[] {
  const option = options.find((item) => item.id === id);
  if (!option) return current;
  if (current.includes(id)) return current.filter((item) => item !== id);
  if (option.kind === 'tamasha') return [id];
  const kept = current.filter((item) => {
    const other = options.find((candidate) => candidate.id === item);
    return !!other && other.kind === 'station' && other.group !== option.group;
  });
  return [...kept, id];
}

export function validateTamashaDay(ids: string[], options: TamashaOption[], location?: string, adultIds: string[] = []): string | null {
  if (!ids.length) return 'Choose the Tamasha or at least one station';
  const chosen = ids.map((id) => options.find((option) => option.id === id));
  if (chosen.some((option) => !option)) return 'One of the chosen activities is no longer offered';
  const list = chosen as TamashaOption[];
  if (list.some((option) => !location || !option.locations.includes(location))) return 'One of the chosen activities is not offered at this location';
  if (list.some((option) => !isTamashaOptionBookable(option))) return 'One of the chosen activities is paid for on the day and cannot be booked online';
  if (list.some((option) => option.kind === 'tamasha') && list.length > 1) return 'Choose either the Tamasha or single stations, not both';
  if (new Set(list.map((option) => option.group)).size !== list.length) return 'Choose one option per station';
  if (adultIds.some((id) => !tamashaOptionAllowsAdult(options.find((option) => option.id === id)))) return 'Adults can only join archery, painting and trampoline';
  if (adultIds.some((id) => !ids.includes(id))) return 'An adult can only join an activity the child is doing';
  return null;
}

export const tamashaDayTotal = (ids: string[], options: TamashaOption[], adultIds: string[] = []): number =>
  ids.reduce((sum, id) => sum + (options.find((option) => option.id === id)?.price || 0), 0) +
  pruneTamashaAdults(adultIds, ids, options).reduce((sum, id) => sum + tamashaAdultPrice(options.find((option) => option.id === id)!), 0);

export interface TamashaChildBooking {
  selectedDays: string[];
  selectedDates: string[];
  selectedSessions: Record<string, 'tamasha' | 'stations'>;
  selectedSessionRates: Record<string, number>;
  selectedActivities: Record<string, string[]>;
  /** Activities an adult joins, per date, and what the adult pays that day. */
  adultActivities: Record<string, string[]>;
  adultSessionRates: Record<string, number>;
  price: number;
}

/** Snapshot of what was booked and at what price, so later price edits never change a booking. */
export function buildTamashaChildBooking(
  selections: Record<string, string[]>, options: TamashaOption[], adultSelections: Record<string, string[]> = {},
): TamashaChildBooking {
  const selectedDates = Object.keys(selections).sort();
  const booking: TamashaChildBooking = {
    selectedDays: selectedDates.map((_, index) => `Day ${index + 1}`),
    selectedDates,
    selectedSessions: {},
    selectedSessionRates: {},
    selectedActivities: {},
    adultActivities: {},
    adultSessionRates: {},
    price: 0,
  };
  selectedDates.forEach((date) => {
    const chosen = selections[date]
      .map((id) => options.find((option) => option.id === id))
      .filter((option): option is TamashaOption => !!option);
    const adults = pruneTamashaAdults(adultSelections[date], chosen.map((option) => option.id), options)
      .map((id) => chosen.find((option) => option.id === id)!);
    const adultAmount = adults.reduce((sum, option) => sum + tamashaAdultPrice(option), 0);
    const amount = chosen.reduce((sum, option) => sum + option.price, 0) + adultAmount;
    booking.selectedSessions[date] = chosen.some((option) => option.kind === 'tamasha') ? 'tamasha' : 'stations';
    // The day's rate and activity list include the adult, so registers and statements need no separate lookup.
    booking.selectedSessionRates[date] = amount;
    booking.selectedActivities[date] = [...chosen.map(tamashaOptionName), ...adults.map((option) => `${TAMASHA_ADULT_PREFIX}${tamashaOptionName(option)}`)];
    if (adults.length) {
      booking.adultActivities[date] = adults.map(tamashaOptionName);
      booking.adultSessionRates[date] = adultAmount;
    }
    booking.price += amount;
  });
  return booking;
}

interface TamashaChildLike {
  selectedSessionRates?: unknown;
  selectedActivities?: unknown;
  selectedDates?: unknown;
  price?: unknown;
}

export function tamashaDayLabel(child: TamashaChildLike | undefined, date: string): string {
  const activities = (child?.selectedActivities as Record<string, unknown> | undefined)?.[date];
  const names = Array.isArray(activities) ? activities.filter((name): name is string => typeof name === 'string' && !!name) : [];
  return names.length ? names.join(' + ') : TAMASHA_PROGRAM_NAME;
}

/** What one attended day costs: the booked rate, else an even share of the booking, else the Tamasha fee. */
export function tamashaDayCharge(child: TamashaChildLike | undefined, date: string): { amount: number; label: string } {
  const label = tamashaDayLabel(child, date);
  const saved = (child?.selectedSessionRates as Record<string, unknown> | undefined)?.[date];
  if (typeof saved === 'number' && Number.isFinite(saved) && saved > 0) return { amount: saved, label };
  const days = Array.isArray(child?.selectedDates) ? child.selectedDates.length : 0;
  const price = Number(child?.price);
  if (Number.isFinite(price) && price > 0 && days > 0) return { amount: Math.round(price / days), label };
  return { amount: DEFAULT_TAMASHA_OPTIONS[0].price, label };
}

export function isWeekendDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const day = parseLocalDate(date).getDay();
  return day === 0 || day === 6;
}

/** Saturday that starts the weekend a Saturday or Sunday belongs to. */
const weekendKey = (date: string): string => {
  const value = parseLocalDate(date);
  if (value.getDay() === 0) value.setDate(value.getDate() - 1);
  return format(value, 'yyyy-MM-dd');
};

export function generateUpcomingWeekendDates(now = new Date(), weekends = 8): string[] {
  const today = getKenyaToday(now);
  const cursor = parseLocalDate(today);
  const dates: string[] = [];
  const limit = weekends * 2;
  // A Sunday "today" still belongs to the weekend that began yesterday.
  let seenWeekends = new Set<string>();
  while (seenWeekends.size <= weekends && dates.length < limit + 2) {
    const key = format(cursor, 'yyyy-MM-dd');
    if (isWeekendDate(key)) {
      const weekend = weekendKey(key);
      if (!seenWeekends.has(weekend) && seenWeekends.size === weekends) break;
      seenWeekends = new Set(seenWeekends).add(weekend);
      dates.push(key);
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

/**
 * Staff-published weekend days win for their weekend; a weekend with nothing
 * published falls back to its Saturday and Sunday. Weekdays are never offered.
 */
export function tamashaAvailableDates(published: string[], now = new Date(), weekends = 8): string[] {
  const publishedWeekendDays = upcomingDates(published, now).filter(isWeekendDate);
  const publishedWeekends = new Set(publishedWeekendDays.map(weekendKey));
  const generated = generateUpcomingWeekendDates(now, weekends).filter((date) => !publishedWeekends.has(weekendKey(date)));
  return [...new Set([...publishedWeekendDays, ...generated])].sort();
}
