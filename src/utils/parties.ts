import { eventDateLabel, locationDisplay } from './eventBookingDetails';
import {
  DEFAULT_PARTIES_PRICING,
  PartiesPricing,
  PartyAgeBand,
  PartyLine,
  estimateParty,
  partyAgeBand,
  partyAgeBandFromTurningAge,
  partyAgeBandLabel,
  partyExtra,
  partyPackage,
  partyPackageLabel,
} from './partiesPricing';
import { formatKes } from './teamBuilding';

export * from './partiesPricing';
export { formatKes, dateKey } from './teamBuilding';

export const PARTY_STATUS_LABELS: Record<string, string> = {
  enquiry: 'Enquiry',
  paid: 'Paid',
  cancelled: 'Cancelled',
  pending: 'Pending',
  confirmed: 'Confirmed',
};

export const PARTY_AGE_BAND_LABELS: Record<PartyAgeBand, string> = {
  toddler: '2 and under',
  child: '3 to 15 years',
  teen: '16 and over',
};

/** Client-side reference in the project's PREFIX-BASE36-TOKEN shape, so no database trigger is needed. */
export const generatePartyQuoteNumber = (now = Date.now(), random = Math.random()) =>
  `PTQ-${now.toString(36).toUpperCase()}-${random.toString(36).slice(2, 6).toUpperCase().padEnd(4, '0')}`;

/** The stored party columns; unknown because older rows predate them. */
export interface PartyRow {
  id?: string;
  parent_name?: unknown;
  occasion?: unknown;
  children?: unknown;
  children_count?: unknown;
  adults_billed?: unknown;
  guests_number?: unknown;
  package?: unknown;
  package_type?: unknown;
  extras?: unknown;
  location?: unknown;
  custom_location?: unknown;
  venue?: unknown;
  event_date?: unknown;
  start_time?: unknown;
  end_time?: unknown;
  estimated_total?: unknown;
  status?: unknown;
  payment_status?: unknown;
  paystack_reference?: unknown;
  quote_number?: unknown;
  date_conflict?: unknown;
  email?: unknown;
  phone?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
}

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : '');

export const partyRowExtras = (row: PartyRow | null | undefined): string[] =>
  Array.isArray(row?.extras) ? (row!.extras as unknown[]).filter((e): e is string => typeof e === 'string') : [];

const partyFirstChild = (row: PartyRow | null | undefined): Record<string, unknown> | null =>
  Array.isArray(row?.children) ? (row!.children as Array<Record<string, unknown>>)[0] || null : null;

/** Prefer the band captured when booking; older rows fall back to date-of-birth arithmetic. */
export const partyRowAgeBand = (row: PartyRow | null | undefined, pricing: PartiesPricing = DEFAULT_PARTIES_PRICING): PartyAgeBand | null => {
  const first = partyFirstChild(row);
  const saved = first?.ageBand;
  if (saved === 'toddler' || saved === 'child' || saved === 'teen') return saved;
  if (first?.ageTurning !== undefined && first?.ageTurning !== null && first?.ageTurning !== '') {
    return partyAgeBandFromTurningAge(first.ageTurning, pricing.ageRules);
  }
  return partyAgeBand(String(first?.dateOfBirth ?? '').slice(0, 10), String(row?.event_date ?? '').slice(0, 10), pricing.ageRules);
};

export const partyRowAgeTurning = (row: PartyRow | null | undefined): string => {
  const first = partyFirstChild(row);
  if (first?.ageTurning !== undefined && first?.ageTurning !== null && first?.ageTurning !== '') return text(first.ageTurning);
  return '';
};

export const partyTimeLabel = (row: PartyRow | null | undefined): string => {
  const start = text(row?.start_time).slice(0, 5);
  const end = text(row?.end_time).slice(0, 5);
  return start && end ? `${start} to ${end}` : 'Not provided';
};

/** What staff see for a party booking; old rows without the new columns read as "Not provided". */
export const partySummary = (row: PartyRow | null | undefined, pricing: PartiesPricing = DEFAULT_PARTIES_PRICING) => {
  const total = row?.estimated_total == null || row.estimated_total === '' ? null : Number(row.estimated_total);
  const status = text(row?.status) || 'pending';
  const payment = text(row?.payment_status) || 'unpaid';
  const band = partyRowAgeBand(row, pricing);
  const first = partyFirstChild(row);
  const pkg = partyPackage(pricing, row?.package);
  return {
    parentName: text(row?.parent_name) || 'Not provided',
    packageLabel: pkg ? partyPackageLabel(pkg, band) : text(row?.package) || 'Not provided',
    ageTurning: partyRowAgeTurning(row) || 'Not provided',
    ageBand: band ? (text(first?.ageBandLabel) || partyAgeBandLabel(band, pricing.ageRules)) : 'Not provided',
    children: row?.children_count == null ? 'Not provided' : String(row.children_count),
    adultsBilled: row?.adults_billed == null ? '0' : String(row.adults_billed),
    time: partyTimeLabel(row),
    extras: partyRowExtras(row).map((key) => partyExtra(pricing, key)?.label || key),
    estimate: total !== null && Number.isFinite(total) ? formatKes(total) : 'To be quoted',
    status: PARTY_STATUS_LABELS[status] || status,
    payment: payment === 'paid' ? 'Paid' : payment === 'refunded' ? 'Refunded' : 'Not paid',
    quoteNumber: text(row?.quote_number),
    reference: text(row?.paystack_reference),
    dateConflict: row?.date_conflict === true,
  };
};

/** Free text typed by a client must not run as a spreadsheet formula when staff open the export. */
const safeSheetText = (value: string) => (/^[=+\-@\t\r]/.test(value) ? `'${value}` : value);

export const PARTY_EXPORT_HEADERS = [
  'Package', 'Age Turning', 'Age Band', 'Children', 'Adults Attending', 'Time', 'Extras',
  'Estimate', 'Booking Status', 'Payment', 'Quote Number', 'Payment Reference',
];

export const partyExportCells = (row: PartyRow | null | undefined): string[] => {
  const s = partySummary(row);
  return [
    safeSheetText(s.packageLabel), s.ageTurning, s.ageBand, s.children, s.adultsBilled, s.time, s.extras.map(safeSheetText).join('; '),
    s.estimate, s.status, s.payment, s.quoteNumber, s.reference,
  ];
};

/** Quotation / invoice lines for a party: the priced part as lines, the rest named as "quoted". */
export const partyDocument = (row: PartyRow, pricing: PartiesPricing = DEFAULT_PARTIES_PRICING) => {
  const summary = partySummary(row, pricing);
  const venueLabel = locationDisplay(row, 'parties').label;
  const estimate = estimateParty(
    { venue: row.location, package: row.package, childrenCount: row.children_count, adultsBilled: row.adults_billed, extras: row.extras, ageBand: partyRowAgeBand(row, pricing) },
    pricing,
  );
  const stored = row.estimated_total == null || row.estimated_total === '' ? null : Number(row.estimated_total);
  const title = `Birthday party: ${summary.packageLabel}, ${venueLabel}, ${eventDateLabel(row)}${summary.time !== 'Not provided' ? `, ${summary.time}` : ''}`;
  let lines: PartyLine[];
  // The stored figure is what the client was shown; rates may have changed in the editor since.
  if (stored !== null && Number.isFinite(stored) && estimate.calculatedTotal === stored && estimate.lines.length) {
    lines = estimate.lines.map((line, i) => (i === 0 ? { ...line, description: `${title} (per child)` } : line));
  } else {
    const amount = stored !== null && Number.isFinite(stored) ? stored : 0;
    lines = [{ description: `${title} (${summary.children} children)`, quantity: 1, unit_price: amount, line_total: amount }];
  }
  const total = lines.reduce((sum, l) => sum + l.line_total, 0);
  const notes = [
    estimate.quoted.length ? `Quoted separately by our team: ${estimate.quoted.join(', ')}.` : '',
    estimate.parkEntryIncluded ? 'Forest entry is included in the package.' : '',
    estimate.entryAtGate ? pricing.gateFeeNote : '',
  ].filter(Boolean).join(' ');
  return { lines, total, quoted: estimate.quoted, notes, venueLabel };
};
