import { format } from 'date-fns';
import { eventDateLabel, locationDisplay } from './eventBookingDetails';
import {
  DEFAULT_TB_PRICING,
  TeamBuildingPricing,
  estimateTeamBuilding,
  tbAddOnLabel,
  tbExtraLabel,
  tbPackage,
  tbVenue,
} from './teamBuildingPricing';

export * from './teamBuildingPricing';

export const TB_FORMAT_LABELS: Record<string, string> = {
  '2-3-hours': '2–3 hours',
  'half-day': 'Half day',
  'full-day': 'Full day',
  overnight: 'Overnight (1 or 2 nights)',
};

export const TB_PROGRAMME_IDS = ['nyati', 'tembo', 'chui', 'simba', 'nyegere', 'twiga', 'pundamilia'] as const;

export const TB_PROGRAMME_LABELS: Record<string, string> = {
  nyati: 'Nyati · Buffalo',
  tembo: 'Tembo · Elephant',
  chui: 'Chui · Leopard',
  simba: 'Simba · Lion',
  nyegere: 'Nyegere · Honey Badger',
  twiga: 'Twiga · Giraffe',
  pundamilia: 'Pundamilia · Zebra',
};

export const TB_STATUS_LABELS: Record<string, string> = {
  enquiry: 'Enquiry',
  paid: 'Paid',
  cancelled: 'Cancelled',
  pending: 'Pending',
  confirmed: 'Confirmed',
};

/** Client-side reference in the project's PREFIX-BASE36-TOKEN shape, so no database trigger is needed. */
export const generateTbQuoteNumber = (now = Date.now(), random = Math.random()) =>
  `TBQ-${now.toString(36).toUpperCase()}-${random.toString(36).slice(2, 6).toUpperCase().padEnd(4, '0')}`;

export const formatKes = (amount: number) => `KES ${Math.round(amount).toLocaleString('en-KE')}`;

export const dateKey = (date: Date) => format(date, 'yyyy-MM-dd');

/** The stored Team Building columns; unknown because older rows predate them. */
export interface TeamBuildingRow {
  id?: string;
  organisation?: unknown;
  contact_person?: unknown;
  group_size?: unknown;
  adults_number?: unknown;
  children_number?: unknown;
  format?: unknown;
  programme?: unknown;
  package?: unknown;
  included_addon?: unknown;
  team_change_note?: unknown;
  location?: unknown;
  custom_location?: unknown;
  venue?: unknown;
  event_date?: unknown;
  extras?: unknown;
  decor?: unknown;
  catering?: unknown;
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

export const tbRowExtras = (row: TeamBuildingRow | null | undefined): string[] =>
  Array.isArray(row?.extras) ? (row!.extras as unknown[]).filter((e): e is string => typeof e === 'string') : [];

/** The booking's fields in the shape the price rules read. */
export const tbBookingInput = (row: TeamBuildingRow) => ({
  venue: row.location, package: row.package, includedAddOn: row.included_addon, format: row.format,
  groupSize: row.group_size, extras: row.extras, decor: row.decor, catering: row.catering, programme: row.programme,
});

/** What staff see for a booking; old rows without the new columns read as "Not provided". */
export const teamBuildingSummary = (row: TeamBuildingRow | null | undefined, pricing: TeamBuildingPricing = DEFAULT_TB_PRICING) => {
  const total = row?.estimated_total == null || row.estimated_total === '' ? null : Number(row.estimated_total);
  const status = text(row?.status) || 'pending';
  const payment = text(row?.payment_status) || 'unpaid';
  return {
    organisation: text(row?.organisation) || 'Not provided',
    contactPerson: text(row?.contact_person) || 'Not provided',
    groupSize: row?.group_size == null ? 'Not provided' : String(row.group_size),
    // Bookings made before packages existed carry the old form's values, which are not packages.
    package: tbPackage(pricing, row?.package)?.label || 'Not provided',
    includedAddOn: tbAddOnLabel(row?.included_addon),
    format: TB_FORMAT_LABELS[text(row?.format)] || text(row?.format) || 'Not provided',
    programme: TB_PROGRAMME_LABELS[text(row?.programme)] || text(row?.programme) || 'Not provided',
    teamChange: text(row?.team_change_note) || 'Not provided',
    extras: tbRowExtras(row).map(tbExtraLabel),
    estimate: total !== null && Number.isFinite(total) ? formatKes(total) : 'To be quoted',
    status: TB_STATUS_LABELS[status] || status,
    payment: payment === 'paid' ? 'Paid' : payment === 'refunded' ? 'Refunded' : 'Not paid',
    quoteNumber: text(row?.quote_number) || '',
    reference: text(row?.paystack_reference) || '',
    dateConflict: row?.date_conflict === true,
  };
};

/** Free text typed by a client must not run as a spreadsheet formula when staff open the export. */
const safeSheetText = (value: string) => (/^[=+\-@\t\r]/.test(value) ? `'${value}` : value);

export const TEAM_BUILDING_EXPORT_HEADERS = [
  'Organisation', 'Contact Person', 'Group Size', 'Package', 'Included Add-on', 'Format', 'Programme', 'Extras',
  'Estimate', 'Booking Status', 'Payment', 'Quote Number', 'Payment Reference', 'What Has Changed',
];

export const teamBuildingExportCells = (row: TeamBuildingRow | null | undefined): string[] => {
  const s = teamBuildingSummary(row);
  return [
    safeSheetText(s.organisation), safeSheetText(s.contactPerson), s.groupSize, s.package, s.includedAddOn, s.format, s.programme,
    s.extras.join('; '), s.estimate, s.status, s.payment, s.quoteNumber, s.reference, safeSheetText(s.teamChange),
  ];
};

export interface TbDocumentLine {
  description: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

/** Quotation / invoice lines for a booking: the priced part as lines, the rest named as "quoted". */
export const teamBuildingDocument = (row: TeamBuildingRow, pricing: TeamBuildingPricing = DEFAULT_TB_PRICING) => {
  const summary = teamBuildingSummary(row);
  const venueLabel = locationDisplay(row, 'team-building').label;
  const estimate = estimateTeamBuilding(tbBookingInput(row), pricing);
  const stored = row.estimated_total == null || row.estimated_total === '' ? null : Number(row.estimated_total);
  const packagePart = estimate.packageLabel ? `${estimate.packageLabel}, ` : '';
  const title = `Team building: ${packagePart}${summary.programme}, ${summary.format}, ${venueLabel}, ${eventDateLabel(row)}`;
  const lines: TbDocumentLine[] = [];
  // The stored figure is what the client was shown; rates may have changed in the editor since.
  if (stored !== null && Number.isFinite(stored) && estimate.calculatedTotal === stored && estimate.packageRate !== null && estimate.groupSize) {
    lines.push({
      description: `${title} (per person, ${estimate.tierLabel} group rate)`,
      quantity: estimate.groupSize, unit_price: estimate.packageRate, line_total: estimate.groupSize * estimate.packageRate,
    });
    if (estimate.extraPerPerson > 0) {
      lines.push({ description: `${venueLabel} venue extra (per person)`, quantity: estimate.groupSize, unit_price: estimate.extraPerPerson, line_total: estimate.groupSize * estimate.extraPerPerson });
    }
    if (estimate.eventFee > 0) lines.push({ description: 'Event fee', quantity: 1, unit_price: estimate.eventFee, line_total: estimate.eventFee });
  } else {
    const amount = stored !== null && Number.isFinite(stored) ? stored : 0;
    lines.push({ description: `${title} (${summary.groupSize} people)`, quantity: 1, unit_price: amount, line_total: amount });
  }
  const total = lines.reduce((sum, l) => sum + l.line_total, 0);
  const notes = [
    summary.includedAddOn ? `Included add-on: ${summary.includedAddOn}.` : '',
    estimate.entryAtGate ? 'Forest entry is not included and is paid separately at the gate.' : '',
    estimate.quoted.length ? `Quoted separately by our team: ${estimate.quoted.join(', ')}.` : '',
    'Final pricing depends on group size, venue and activities.',
  ].filter(Boolean).join(' ');
  return { lines, total, quoted: estimate.quoted, notes, venueLabel, venueKnown: !!tbVenue(pricing, row.location) };
};
