import { visitRate } from '@/utils/clientStatement';

// A receipt charges the days a child actually attended, priced exactly as the
// Client Statement prices a visit. Booked days without a check-in are listed at 0.
export type ReceiptDayStatus = 'attended' | 'missed' | 'upcoming';

export interface ReceiptDay {
  date: string;
  session: string;
  status: ReceiptDayStatus;
  /** False when the child was checked in on a day that was not on the booking. */
  booked: boolean;
  amount: number;
}

export interface ReceiptChild {
  childName: string;
  ageRange: string;
  days: ReceiptDay[];
  charged: number;
}

export interface CampReceipt {
  children: ReceiptChild[];
  bookedTotal: number;
  charged: number;
  hasUpcoming: boolean;
}

export interface ReceiptRegistration {
  id?: string;
  camp_type?: string | null;
  total_amount?: number | null;
  children?: unknown;
}

export interface ReceiptVisit {
  child_name: string;
  attendance_date?: string | null;
  check_in_time?: string | null;
}

type ChildLike = Record<string, unknown>;

const norm = (value: unknown) => String(value ?? '').trim().toLowerCase();
const isDateKey = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const visitDate = (visit: ReceiptVisit) =>
  isDateKey(visit.attendance_date) ? visit.attendance_date : String(visit.check_in_time || '').slice(0, 10);

const SESSION_LABELS: Record<string, string> = { half: 'Half Day', full: 'Full Day', tamasha: 'Tamasha', stations: 'Stations' };

const bookedSession = (child: ChildLike, date: string, index: number) => {
  const sessions = child.selectedSessions;
  const raw = Array.isArray(sessions) ? sessions[index] : (sessions as Record<string, unknown> | undefined)?.[date];
  const key = String(raw ?? '').trim();
  return SESSION_LABELS[key] || key || 'Day session';
};

export const receiptStatusLabel = (day: ReceiptDay) =>
  day.status === 'attended'
    ? (day.booked ? 'Attended' : 'Attended (not on booking)')
    : day.status === 'missed' ? 'Not attended' : 'Upcoming — not yet charged';

export function buildCampReceipt(registration: ReceiptRegistration, visits: ReceiptVisit[], today: string): CampReceipt {
  let parsed: unknown = registration.children;
  try { if (typeof parsed === 'string') parsed = JSON.parse(parsed); } catch { parsed = []; }
  const list = (Array.isArray(parsed) ? parsed : []) as ChildLike[];
  const statementRegistration = { id: registration.id || '', camp_type: registration.camp_type, children: list };

  // Two staff checking the same child in on one day still count as one visit.
  const attendedByChild = new Map<string, Set<string>>();
  visits.forEach(visit => {
    const date = visitDate(visit);
    if (!isDateKey(date)) return;
    const key = norm(visit.child_name);
    if (!attendedByChild.has(key)) attendedByChild.set(key, new Set());
    attendedByChild.get(key)!.add(date);
  });

  const charge = (childName: string, date: string) =>
    visitRate(statementRegistration, { id: '', registration_id: statementRegistration.id, child_name: childName, check_in_time: date });

  const children: ReceiptChild[] = list.map(child => {
    const childName = String(child.childName || child.name || '');
    const attended = attendedByChild.get(norm(childName)) || new Set<string>();
    attendedByChild.delete(norm(childName));
    const bookedDates = Array.from(new Set((Array.isArray(child.selectedDates) ? child.selectedDates : []).filter(isDateKey)));
    const days: ReceiptDay[] = bookedDates.map((date, index) => {
      if (attended.has(date)) {
        const { amount, label } = charge(childName, date);
        return { date, session: label, status: 'attended', booked: true, amount };
      }
      return { date, session: bookedSession(child, date, index), status: date >= today ? 'upcoming' : 'missed', booked: true, amount: 0 };
    });
    [...attended].filter(date => !bookedDates.includes(date)).forEach(date => {
      const { amount, label } = charge(childName, date);
      days.push({ date, session: label, status: 'attended', booked: false, amount });
    });
    days.sort((a, b) => a.date.localeCompare(b.date));
    return { childName, ageRange: String(child.ageRange || ''), days, charged: days.reduce((sum, day) => sum + day.amount, 0) };
  });

  // Check-ins under a name that is not on the booking are still charged.
  attendedByChild.forEach((dates, key) => {
    const childName = visits.find(visit => norm(visit.child_name) === key)?.child_name || key;
    const days: ReceiptDay[] = [...dates].sort().map(date => {
      const { amount, label } = charge(childName, date);
      return { date, session: label, status: 'attended', booked: false, amount };
    });
    children.push({ childName, ageRange: '', days, charged: days.reduce((sum, day) => sum + day.amount, 0) });
  });

  return {
    children,
    bookedTotal: Number(registration.total_amount) || 0,
    charged: children.reduce((sum, child) => sum + child.charged, 0),
    hasUpcoming: children.some(child => child.days.some(day => day.status === 'upcoming')),
  };
}

/** Totals shown on the receipt and in Registration Details. */
export function receiptTotals(receipt: CampReceipt, discount: number, amountPaid: number) {
  const net = Math.max(0, receipt.charged - (Number(discount) || 0));
  const paid = Number(amountPaid) || 0;
  const balance = Math.max(0, net - paid);
  const credit = Math.max(0, paid - net);
  const status = paid <= 0 ? (net > 0 ? 'unpaid' : 'no charge') : credit > 0 ? (receipt.hasUpcoming ? 'paid in advance' : 'overpaid') : balance > 0 ? 'partial' : 'paid';
  return { net, paid, balance, credit, status };
}

export type PaymentReceiptMode = 'full' | 'selected';

export interface PaymentReceiptLine {
  key: string;
  childName: string;
  date: string;
  session: string;
  /** Net service charge, before limiting coverage to money actually received. */
  charge: number;
  amount: number;
}

const cents = (value: number) => Number.isFinite(value) ? Math.round(Math.max(0, value) * 100) : 0;

/** Read-only projection: allocate once across ALL attended days before filtering.
 * Selection never moves payment from one day to another or creates a payment.
 */
export function paymentReceiptProjection(
  receipt: CampReceipt,
  discount: number,
  amountPaid: number,
  mode: PaymentReceiptMode,
  selectedKeys: readonly string[] = [],
) {
  let discountLeft = cents(discount);
  let paymentLeft = cents(amountPaid);
  const candidates: PaymentReceiptLine[] = receipt.children.flatMap((child, childIndex) =>
    child.days.filter(day => day.status === 'attended').map(day => ({
      key: JSON.stringify([childIndex, day.date]), childName: child.childName,
      date: day.date, session: day.session, charge: day.amount, amount: 0,
    })),
  ).sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));

  for (const line of candidates) {
    const gross = cents(line.charge);
    const appliedDiscount = Math.min(gross, discountLeft);
    discountLeft -= appliedDiscount;
    const net = gross - appliedDiscount;
    const covered = Math.min(net, paymentLeft);
    paymentLeft -= covered;
    line.charge = net / 100;
    line.amount = covered / 100;
  }
  const selected = new Set(selectedKeys);
  const lines = candidates.filter(line => line.amount > 0 && (mode === 'full' || selected.has(line.key)));
  const advance = mode === 'full' ? paymentLeft / 100 : 0;
  const total = (lines.reduce((sum, line) => sum + cents(line.amount), 0) + cents(advance)) / 100;
  return { mode, candidates, lines, advance, total, partial: lines.some(line => line.amount < line.charge) };
}

export type PaymentReceiptProjection = ReturnType<typeof paymentReceiptProjection>;
