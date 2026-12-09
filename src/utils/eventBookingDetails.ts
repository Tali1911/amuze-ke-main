import { format } from 'date-fns';
import { parseLocalDate } from './dateUtils';

/** Shared rules for Party and Team Building bookings: headcount, venue and labels. */
export type EventProgram = 'parties' | 'team-building';

/** The stored booking columns these helpers read; values are unknown because old rows hold free text. */
export interface EventBookingRow {
  guests_number?: unknown;
  adults_number?: unknown;
  children_number?: unknown;
  children_count?: unknown;
  adults_billed?: unknown;
  extras?: unknown;
  location?: unknown;
  custom_location?: unknown;
  event_date?: unknown;
  occasion?: unknown;
  package?: unknown;
  package_type?: unknown;
  decor?: unknown;
  catering?: unknown;
  photography?: unknown;
  activities?: unknown;
}

export const OTHER_LOCATION = 'other';
export const OTHER_LOCATION_LABEL = 'A different location (I will provide the venue)';
export const CUSTOM_LOCATION_MAX = 200;

export const PARTY_LOCATIONS: Record<string, string> = {
  'karura-f': 'Karura Gate F',
  ngong: 'Ngong Sanctuary',
  tigoni: 'Tigoni',
  overnight: 'Overnight camping',
};

export const TEAM_BUILDING_LOCATIONS: Record<string, string> = {
  'karura-gate-f': 'Karura Gate F',
  'karura-gate-a': 'Karura Gate A',
  tigoni: 'Tigoni',
  ngong: 'Ngong',
  rowallan: 'Rowallan Camp',
  'bracken-hurst': 'Bracken Hurst',
};

const PACKAGE_LABELS: Record<EventProgram, Record<string, string>> = {
  parties: {
    'half-day': 'Half-Day Package',
    'full-day': 'Full-Day Package',
    'little-explorers': 'Little Explorers',
    'pick-and-play': 'Pick & Play',
    'amuse-party': 'Amuse Party',
    'ultimate-celebration': 'Ultimate Celebration',
  },
  'team-building': {
    adventure: 'Outdoor Challenges',
    bushcraft: 'Bushcraft & Survival',
    'nature-carnival': 'Leadership Programs',
    'family-corporate': 'Mountain Biking & Orienteering',
  },
};

export const eventLocations = (program: EventProgram) =>
  program === 'parties' ? PARTY_LOCATIONS : TEAM_BUILDING_LOCATIONS;

export const eventProgramFromTab = (tab: string): EventProgram | null =>
  tab === 'parties' || tab === 'team-building' ? tab : null;

export const eventProgramFromName = (name: string): EventProgram | null => {
  const key = (name || '').trim().toLowerCase().replace(/\s+/g, '-');
  return eventProgramFromTab(key);
};

/** Whole, non-negative count from a form string or a stored text/number column; null when not a count. */
export const parseCount = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isInteger(value) && value >= 0 ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return /^\d{1,6}$/.test(text) ? Number(text) : null;
};

/** Party headcount: one total covering children and adults, at least 1. */
export const partyHeadcountError = (guests: unknown): string | null => {
  const count = parseCount(guests);
  if (count === null) return 'Enter the expected number of people as a whole number';
  return count < 1 ? 'At least 1 person must be expected' : null;
};

/** Team Building headcount: adults and children are whole numbers, at least 1 person in total. */
export const teamHeadcountErrors = (adults: unknown, children: unknown) => {
  const a = parseCount(adults);
  const c = parseCount(children);
  return {
    adults: a === null ? 'Enter the number of adults as a whole number (0 if none)' : null,
    children: c === null ? 'Enter the number of children as a whole number (0 if none)' : null,
    total: a !== null && c !== null && a + c < 1 ? 'At least 1 person must be expected' : null,
  };
};

export const teamHeadcountTotal = (adults: unknown, children: unknown): number | null => {
  const a = parseCount(adults);
  const c = parseCount(children);
  return a === null || c === null ? null : a + c;
};

/** The venue text to store: only when the client chose their own location. */
export const normalizeCustomLocation = (location: unknown, customLocation: unknown): string | null => {
  if (location !== OTHER_LOCATION || typeof customLocation !== 'string') return null;
  const text = customLocation.replace(/\s+/g, ' ').trim();
  return text ? text : null;
};

export const customLocationError = (location: unknown, customLocation: unknown): string | null => {
  if (location !== OTHER_LOCATION) return null;
  const text = normalizeCustomLocation(location, customLocation);
  if (!text) return 'Please tell us the location you would like';
  return text.length > CUSTOM_LOCATION_MAX ? `Keep the location under ${CUSTOM_LOCATION_MAX} characters` : null;
};

export interface ExpectedPeople {
  total: number | null;
  adults?: number | null;
  children?: number | null;
  label: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const expectedPeople = (registration: EventBookingRow | null | undefined, program: EventProgram): ExpectedPeople => {
  if (program === 'parties') {
    // New bookings count children and billed adults separately; older ones hold one total.
    const partyChildren = parseCount(registration?.children_count);
    if (partyChildren !== null) {
      const billed = parseCount(registration?.adults_billed) ?? 0;
      return {
        total: partyChildren + billed,
        adults: billed,
        children: partyChildren,
        label: `${plural(partyChildren, 'child', 'children')}${billed > 0 ? `, ${plural(billed, 'adult', 'adults')} added to the bill` : ''}`,
      };
    }
    const total = parseCount(registration?.guests_number);
    const raw = String(registration?.guests_number ?? '').trim();
    return { total, label: total !== null ? plural(total, 'person', 'people') : raw || 'Not provided' };
  }
  const adults = parseCount(registration?.adults_number);
  const children = parseCount(registration?.children_number);
  const total = adults === null || children === null ? null : adults + children;
  if (total === null) {
    const parts = [
      registration?.adults_number != null && `Adults: ${registration.adults_number}`,
      registration?.children_number != null && `Children: ${registration.children_number}`,
    ].filter(Boolean);
    return { total, adults, children, label: parts.join(', ') || 'Not provided' };
  }
  return {
    total, adults, children,
    label: `${plural(total, 'person', 'people')} (${plural(adults!, 'adult', 'adults')}, ${plural(children!, 'child', 'children')})`,
  };
};

export interface LocationDisplay {
  label: string;
  isClientVenue: boolean;
}

export const locationDisplay = (registration: EventBookingRow | null | undefined, program: EventProgram): LocationDisplay => {
  const location = registration?.location;
  if (location === OTHER_LOCATION) {
    const venue = normalizeCustomLocation(location, registration?.custom_location);
    return { label: venue || 'Client venue (not specified)', isClientVenue: true };
  }
  const key = typeof location === 'string' ? location : '';
  return { label: eventLocations(program)[key] || key || 'Not provided', isClientVenue: false };
};

/** Booked event day; date-only values are read as Kenya-local days, never shifted by UTC. */
export const eventDateLabel = (registration: EventBookingRow | null | undefined): string => {
  const raw = registration?.event_date;
  if (!raw) return 'Not provided';
  const day = String(raw).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return String(raw);
  return format(parseLocalDate(day), 'EEE, d MMM yyyy');
};

/** Calendar day as YYYY-MM-DD in local time, so a Kenya-midnight pick never saves as the previous day. */
export const toEventDateValue = (value: unknown): unknown =>
  value instanceof Date && !Number.isNaN(value.getTime()) ? format(value, 'yyyy-MM-dd') : value;

const titleCase = (value: unknown) =>
  String(value ?? '').replace(/[-_]/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());

export const eventBookingSummary = (registration: EventBookingRow | null | undefined, program: EventProgram) => {
  const pkg = program === 'parties' ? registration?.package || registration?.package_type : registration?.package;
  const partyExtras = program === 'parties' && Array.isArray(registration?.extras) ? (registration!.extras as unknown[]) : null;
  const addOns = partyExtras && partyExtras.length
    ? partyExtras.filter((e): e is string => typeof e === 'string').map(titleCase)
    : [
    registration?.decor && (program === 'parties' ? 'Enhanced Decoration Package' : 'Decoration'),
    registration?.catering && (program === 'parties' ? 'Catering Services' : 'Catering'),
    program === 'parties' && registration?.photography && 'Professional Photography',
    program === 'parties' && registration?.activities && 'Special Activities',
  ].filter(Boolean) as string[];
  return {
    occasion: registration?.occasion ? titleCase(registration.occasion) : 'Not provided',
    packageLabel: PACKAGE_LABELS[program][String(pkg ?? '')] || (pkg ? titleCase(pkg) : 'Not provided'),
    eventDate: eventDateLabel(registration),
    people: expectedPeople(registration, program),
    location: locationDisplay(registration, program),
    addOns,
  };
};

/** Free text typed by a client must not run as a spreadsheet formula when staff open the export. */
const safeSheetText = (value: string) => (/^[=+\-@\t\r]/.test(value) ? `'${value}` : value);

export const EVENT_EXPORT_HEADERS = ['Event Date', 'Expected People', 'Location', 'Client Venue'];

export const eventExportCells = (registration: EventBookingRow | null | undefined, program: EventProgram): string[] => {
  const summary = eventBookingSummary(registration, program);
  return [
    summary.eventDate,
    summary.people.label,
    summary.location.isClientVenue ? 'Client venue' : summary.location.label,
    summary.location.isClientVenue ? safeSheetText(summary.location.label) : '',
  ];
};
