import { format, differenceInCalendarDays } from 'date-fns';
import { homeschoolingDayRate } from '@/utils/homeschoolingSessions';
import { TAMASHA_CAMP_TYPE, tamashaDayCharge } from '@/utils/weekendTamasha';
import { parseLocalDate } from '@/utils/dateUtils';

export interface StatementRegistration {
  id: string;
  registration_number?: string | null;
  invoice_number?: string | null;
  parent_name?: string | null;
  email?: string | null;
  phone?: string | null;
  camp_type?: string | null;
  location?: string | null;
  children?: unknown;
  total_amount?: number | null;
  billing_doc_type?: string | null;
  created_at?: string | null;
}

export interface StatementAttendance {
  id: string;
  registration_id: string;
  child_name: string;
  check_in_time: string;
}

export interface StatementActionItem {
  id: string;
  registration_id: string;
  registration_type?: string | null;
  child_name: string;
  parent_name?: string | null;
  email?: string | null;
  phone?: string | null;
  camp_type?: string | null;
  amount_due: number;
  amount_paid: number;
  status: string;
  created_at: string;
  updated_at?: string | null;
  invoice_id?: string | null;
}

export interface StatementInvoice {
  id: string;
  registration_id?: string | null;
  invoice_number: string;
  due_date?: string | null;
  payment_terms?: string | null;
  created_at: string;
  total_amount: number;
  status: string;
  registration_type?: string | null;
  customer_name?: string | null;
  customer_email?: string | null;
}

export interface StatementInvoiceItem {
  id: string;
  invoice_id: string;
  description: string;
  line_total: number;
  created_at?: string | null;
}

export interface StatementPayment {
  id: string;
  registration_id?: string | null;
  invoice_id?: string | null;
  amount: number;
  payment_date?: string | null;
  created_at: string;
  payment_method?: string | null;
  payment_reference?: string | null;
  status: string;
}

export interface StatementCompany {
  company_name: string;
  physical_address: string;
  city: string;
  country: string;
  phone_number: string;
  email_address: string;
  currency: string;
}

export type StatementLineKind = 'charge' | 'visit' | 'payment' | 'credit' | 'warning';

export interface StatementLine {
  id: string;
  kind: StatementLineKind;
  date: string;
  reference: string;
  description: string;
  dueDate?: string;
  charges: number;
  payments: number;
  credits: number;
  balance: number;
  registrationId?: string;
  /** Ledger for charges that are not tied to a booking (stand-alone activity invoices). */
  ledgerId?: string;
}

export interface StatementAgeing {
  current: number;
  days1To30: number;
  days31To60: number;
  days61To90: number;
  over90: number;
  noDueDate: number;
}

export interface ClientStatement {
  key: string;
  parentName: string;
  email: string;
  phone: string;
  children: string[];
  totalVisits: number;
  openingBalance: number;
  totalCharged: number;
  totalPaid: number;
  totalCredits: number;
  balanceDue: number;
  lines: StatementLine[];
  ageing: StatementAgeing;
  chargesMissing: boolean;
}

export interface StatementSource {
  registrations: StatementRegistration[];
  attendance: StatementAttendance[];
  actionItems: StatementActionItem[];
  invoices: StatementInvoice[];
  payments: StatementPayment[];
  invoiceItems?: StatementInvoiceItem[];
}

const EXTRA_ACTIVITY_TYPE = 'extra_activity';
const isExtraInvoice = (invoice?: StatementInvoice) => invoice?.registration_type === EXTRA_ACTIVITY_TYPE;

const normalize = (value?: string | null) => (value || '').trim().toLowerCase();
const money = (value: unknown) => Number(value) || 0;
const toTimestamp = (value: string) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return parseLocalDate(value).getTime();
  return new Date(value).getTime();
};

export const formatStatementDate = (value?: string | null, pattern = 'dd MMM yyyy') => {
  if (!value) return '—';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? parseLocalDate(value) : new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : format(date, pattern);
};

export const statementClientKey = (
  phone?: string | null,
  email?: string | null,
  parentName?: string | null,
  registrationId?: string
) => {
  if (phone?.trim()) return `p:${phone.trim()}`;
  if (email?.trim()) return `e:${normalize(email)}`;
  if (parentName?.trim() && normalize(parentName) !== 'unknown') return `n:${normalize(parentName)}`;
  return `r:${registrationId || 'unknown'}`;
};

const childNames = (registration?: StatementRegistration) => {
  const raw = registration?.children;
  if (!raw) return [] as string[];
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(child => String(child?.childName || child?.name || '').trim())
      .filter(Boolean);
  } catch {
    return [];
  }
};

const campLabel = (value?: string | null) => {
  if (!value) return 'Programme';
  return value.replace(/-/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase());
};

const methodLabel = (value?: string | null) =>
  value ? value.replace(/_/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase()) : 'Payment';

const addAgeing = (ageing: StatementAgeing, amount: number, dueDate?: string | null) => {
  if (amount <= 0) return;
  if (!dueDate) {
    ageing.noDueDate += amount;
    return;
  }
  const due = /^\d{4}-\d{2}-\d{2}$/.test(dueDate) ? parseLocalDate(dueDate) : new Date(dueDate);
  const days = differenceInCalendarDays(new Date(), due);
  if (days <= 0) ageing.current += amount;
  else if (days <= 30) ageing.days1To30 += amount;
  else if (days <= 60) ageing.days31To60 += amount;
  else if (days <= 90) ageing.days61To90 += amount;
  else ageing.over90 += amount;
};

const FULL_DAY_RATE = 2500;
const HALF_DAY_RATE = 1500;

const localDateKey = (value: string) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : format(date, 'yyyy-MM-dd');
};

export const visitRate = (registration: StatementRegistration, visit: StatementAttendance) => {
  let parsed: unknown = registration.children;
  try { if (typeof parsed === 'string') parsed = JSON.parse(parsed); } catch { parsed = []; }
  const list = Array.isArray(parsed) ? parsed as Array<Record<string, unknown>> : [];
  const child = list.find(c => normalize(String(c?.childName || c?.name || '')) === normalize(visit.child_name));
  const dateKey = localDateKey(visit.check_in_time);
  // Weekend Tamasha days are billed at the activities booked for that day.
  if (registration.camp_type === TAMASHA_CAMP_TYPE) return tamashaDayCharge(child, dateKey);
  const sessions = child?.selectedSessions;
  if (sessions && !Array.isArray(sessions) && typeof sessions === 'object') {
    const session = (sessions as Record<string, string>)[dateKey];
    if (registration.camp_type === 'homeschooling' && (session === 'half' || session === 'full')) {
      const rates = child?.selectedSessionRates as Record<string, number> | undefined;
      return { amount: homeschoolingDayRate(session, rates?.[dateKey]), label: session === 'half' ? 'Half Day' : 'Full Day' };
    }
    if (session === 'half') return { amount: HALF_DAY_RATE, label: 'Half Day' };
    if (session === 'full') return { amount: FULL_DAY_RATE, label: 'Full Day' };
  }
  const dates = Array.isArray(child?.selectedDates) ? (child?.selectedDates as unknown[]).length : 0;
  const price = money(child?.price);
  if (price > 0 && dates > 0) return { amount: Math.round(price / dates), label: 'Day session' };
  return { amount: registration.camp_type === 'homeschooling' ? homeschoolingDayRate('full') : FULL_DAY_RATE, label: 'Full Day' };
};


export const buildClientStatements = (source: StatementSource): ClientStatement[] => {
  const registrations = new Map(source.registrations.map(registration => [registration.id, registration]));
  const invoices = new Map(source.invoices.map(invoice => [invoice.id, invoice]));
  const invoiceByRegistration = new Map<string, StatementInvoice>();
  source.invoices.forEach(invoice => {
    // Activity invoices never turn an unattended booking into a camp charge.
    if (!invoice.registration_id || isExtraInvoice(invoice)) return;
    const current = invoiceByRegistration.get(invoice.registration_id);
    if (!current || toTimestamp(invoice.created_at) > toTimestamp(current.created_at)) {
      invoiceByRegistration.set(invoice.registration_id, invoice);
    }
  });

  interface StatementGroup {
    registrations: Set<string>;
    actionItems: StatementActionItem[];
    extraActionItems: StatementActionItem[];
    attendance: StatementAttendance[];
    extraInvoices: StatementInvoice[];
  }
  const groups = new Map<string, StatementGroup>();
  const newGroup = (): StatementGroup => ({ registrations: new Set<string>(), actionItems: [], extraActionItems: [], attendance: [], extraInvoices: [] });

  const ensureGroup = (registrationId: string, fallback?: StatementActionItem) => {
    const registration = registrations.get(registrationId);
    const key = statementClientKey(
      registration?.phone || fallback?.phone,
      registration?.email || fallback?.email,
      registration?.parent_name || fallback?.parent_name,
      registrationId
    );
    if (!groups.has(key)) groups.set(key, newGroup());
    const group = groups.get(key);
    if (!group) return null;
    group.registrations.add(registrationId);
    return group;
  };

  const actionItemsByChild = new Map<string, StatementActionItem>();
  source.actionItems.filter(item => item.registration_type !== EXTRA_ACTIVITY_TYPE).forEach(item => {
    const key = `${item.registration_id}::${normalize(item.child_name)}`;
    const current = actionItemsByChild.get(key);
    if (!current || money(item.amount_due) > money(current.amount_due)) actionItemsByChild.set(key, item);
  });
  actionItemsByChild.forEach(item => ensureGroup(item.registration_id, item)?.actionItems.push(item));
  source.attendance.forEach(visit => ensureGroup(visit.registration_id)?.attendance.push(visit));
  source.invoices.forEach(invoice => {
    if (invoice.registration_id && !isExtraInvoice(invoice)) ensureGroup(invoice.registration_id);
  });

  // Extra-activity invoices: booking-linked ones join the booking's family; stand-alone ones
  // join a family with the same email or name, otherwise start their own statement.
  const extraInvoiceIds = new Set<string>();
  const extraGroupByInvoiceId = new Map<string, StatementGroup>();
  const itemsByInvoice = new Map<string, StatementInvoiceItem[]>();
  (source.invoiceItems || []).forEach(item => {
    const list = itemsByInvoice.get(item.invoice_id) || [];
    list.push(item);
    itemsByInvoice.set(item.invoice_id, list);
  });
  source.invoices.forEach(invoice => {
    if (!isExtraInvoice(invoice) || invoice.status === 'cancelled') return;
    let group = invoice.registration_id && registrations.has(invoice.registration_id)
      ? ensureGroup(invoice.registration_id)
      : null;
    if (!group) {
      const email = normalize(invoice.customer_email);
      const name = normalize(invoice.customer_name);
      const match = source.registrations.find(registration => email && normalize(registration.email) === email)
        || source.registrations.find(registration => name && normalize(registration.parent_name) === name);
      const key = match
        ? statementClientKey(match.phone, match.email, match.parent_name, match.id)
        : statementClientKey(null, invoice.customer_email, invoice.customer_name, `invoice-${invoice.id}`);
      if (!groups.has(key)) groups.set(key, newGroup());
      group = groups.get(key) || null;
    }
    if (!group) return;
    group.extraInvoices.push(invoice);
    extraInvoiceIds.add(invoice.id);
    extraGroupByInvoiceId.set(invoice.id, group);
  });
  source.actionItems.filter(item => item.registration_type === EXTRA_ACTIVITY_TYPE).forEach(item => {
    if (item.invoice_id) extraGroupByInvoiceId.get(item.invoice_id)?.extraActionItems.push(item);
  });
  source.payments.forEach(payment => {
    const invoice = payment.invoice_id ? invoices.get(payment.invoice_id) : undefined;
    const registrationId = payment.registration_id || invoice?.registration_id;
    if (registrationId) ensureGroup(registrationId);
  });

  return Array.from(groups.entries()).map(([key, group]) => {
    const groupRegistrations = Array.from(group.registrations)
      .map(id => registrations.get(id))
      .filter((registration): registration is StatementRegistration => Boolean(registration));
    const contactRegistration = groupRegistrations.find(registration => registration.parent_name || registration.email || registration.phone);
    const contactAction = group.actionItems.find(item => item.parent_name || item.email || item.phone);
    const contactInvoice = group.extraInvoices.find(invoice => invoice.customer_name || invoice.customer_email);
    const parentName = contactRegistration?.parent_name || contactAction?.parent_name || contactInvoice?.customer_name || 'Unknown';
    const email = contactRegistration?.email || contactAction?.email || contactInvoice?.customer_email || '';
    const phone = contactRegistration?.phone || contactAction?.phone || '';
    const children = new Set<string>();
    groupRegistrations.flatMap(childNames).forEach(name => children.add(name));
    group.attendance.forEach(visit => children.add(visit.child_name));
    group.actionItems.forEach(item => children.add(item.child_name));

    const visitsByRegistration = new Map<string, StatementAttendance[]>();
    group.attendance.forEach(visit => {
      const list = visitsByRegistration.get(visit.registration_id) || [];
      list.push(visit);
      visitsByRegistration.set(visit.registration_id, list);
    });

    const financialLines: StatementLine[] = [];
    const chargeTotalsByRegistration = new Map<string, number>();
    const visitBilledRegistrations = new Set<string>();
    let chargesMissing = false;

    // Attendance-based billing: each visit is charged on the day it happened.
    visitsByRegistration.forEach((visits, registrationId) => {
      const registration = registrations.get(registrationId);
      if (!registration) return;
      visitBilledRegistrations.add(registrationId);
      let total = 0;
      visits.forEach(visit => {
        const { amount, label } = visitRate(registration, visit);
        total += amount;
        financialLines.push({
          id: `visit-charge-${visit.id}`,
          kind: 'charge',
          date: visit.check_in_time,
          reference: registration.invoice_number || registration.registration_number || registrationId.slice(0, 8),
          description: `${visit.child_name} — ${label}, ${campLabel(registration.camp_type)}${registration.location ? ` at ${registration.location}` : ''}`,
          charges: amount,
          payments: 0,
          credits: 0,
          balance: 0,
          registrationId,
        });
      });
      chargeTotalsByRegistration.set(registrationId, total);
    });

    group.actionItems.forEach(item => {
      if (visitBilledRegistrations.has(item.registration_id)) return;
      const registration = registrations.get(item.registration_id);
      const invoice = (item.invoice_id ? invoices.get(item.invoice_id) : undefined)
        || invoiceByRegistration.get(item.registration_id);
      const amount = money(item.amount_due);
      chargesMissing ||= amount <= 0;
      chargeTotalsByRegistration.set(item.registration_id, (chargeTotalsByRegistration.get(item.registration_id) || 0) + amount);
      financialLines.push({
        id: `charge-${item.id}`,
        kind: amount > 0 ? 'charge' : 'warning',
        date: invoice?.created_at || registration?.created_at || item.created_at,
        reference: invoice?.invoice_number || registration?.invoice_number || registration?.registration_number || item.registration_id.slice(0, 8),
        description: amount > 0
          ? `${item.child_name} — ${campLabel(registration?.camp_type || item.camp_type)}`
          : `${item.child_name} — charge amount not recorded`,
        dueDate: invoice?.due_date || undefined,
        charges: amount,
        payments: 0,
        credits: 0,
        balance: 0,
        registrationId: item.registration_id,
      });
    });

    groupRegistrations.forEach(registration => {
      if (chargeTotalsByRegistration.has(registration.id)) return;
      const amount = money(registration.total_amount);
      if (amount <= 0) return;
      const invoice = invoiceByRegistration.get(registration.id);
      // Online bookings are quotations until attended or paid; exclude unattended, unpaid quotations.
      // An advance is a receipt, not a charge for days the child has not attended.
      const isBilled = registration.billing_doc_type === 'invoice';
      if (!isBilled) return;
      chargeTotalsByRegistration.set(registration.id, amount);
      financialLines.push({
        id: `charge-registration-${registration.id}`,
        kind: 'charge',
        date: invoice?.created_at || registration.created_at || new Date().toISOString(),
        reference: invoice?.invoice_number || registration.invoice_number || registration.registration_number || registration.id.slice(0, 8),
        description: `${campLabel(registration.camp_type)} registration`,
        dueDate: invoice?.due_date || undefined,
        charges: amount,
        payments: 0,
        credits: 0,
        balance: 0,
        registrationId: registration.id,
      });
    });

    // Extra activities: one charge per invoice line, on the day it was added.
    const groupExtraInvoiceIds = new Set(group.extraInvoices.map(invoice => invoice.id));
    group.extraInvoices.forEach(invoice => {
      const registrationId = invoice.registration_id && registrations.has(invoice.registration_id) ? invoice.registration_id : undefined;
      const ledgerId = registrationId ? undefined : `invoice:${invoice.id}`;
      const items = itemsByInvoice.get(invoice.id) || [];
      const push = (id: string, date: string, description: string, amount: number) => financialLines.push({
        id, kind: amount < 0 ? 'credit' : 'charge', date, reference: invoice.invoice_number, description,
        dueDate: invoice.due_date || undefined,
        charges: amount > 0 ? amount : 0, payments: 0, credits: amount < 0 ? -amount : 0, balance: 0,
        registrationId, ledgerId,
      });
      if (items.length === 0) {
        if (money(invoice.total_amount) > 0) push(`extra-invoice-${invoice.id}`, invoice.created_at, 'Extra activities', money(invoice.total_amount));
        return;
      }
      items.forEach(item => push(`extra-${item.id}`, item.created_at || invoice.created_at, item.description, money(item.line_total)));
      const adjustment = Math.round((money(invoice.total_amount) - items.reduce((sum, item) => sum + money(item.line_total), 0)) * 100) / 100;
      if (adjustment !== 0) push(`extra-adjustment-${invoice.id}`, invoice.created_at, adjustment < 0 ? 'Invoice discount' : 'Invoice tax', adjustment);
    });

    const groupPayments = source.payments.filter(payment => {
      if (payment.invoice_id && groupExtraInvoiceIds.has(payment.invoice_id)) return true;
      if (payment.registration_id && group.registrations.has(payment.registration_id)) return true;
      const invoice = payment.invoice_id ? invoices.get(payment.invoice_id) : undefined;
      return Boolean(invoice?.registration_id && group.registrations.has(invoice.registration_id));
    });
    const paymentRegistrationIds = new Set<string>();
    groupPayments.forEach(payment => {
      const invoice = payment.invoice_id ? invoices.get(payment.invoice_id) : undefined;
      const registrationId = payment.registration_id || invoice?.registration_id || undefined;
      const amount = money(payment.amount);
      if (amount <= 0 || payment.status !== 'completed') return;
      if (registrationId && !isExtraInvoice(invoice)) paymentRegistrationIds.add(registrationId);
      financialLines.push({
        id: `payment-${payment.id}`,
        kind: 'payment',
        date: payment.payment_date || payment.created_at,
        reference: payment.payment_reference || invoice?.invoice_number || (registrationId ? registrations.get(registrationId)?.registration_number : '') || payment.id.slice(0, 8),
        description: `Payment received — ${methodLabel(payment.payment_method)}`,
        charges: 0,
        payments: amount,
        credits: 0,
        balance: 0,
        registrationId,
        ledgerId: registrationId ? undefined : (invoice ? `invoice:${invoice.id}` : undefined),
      });
    });

    group.extraActionItems.forEach(item => {
      const paid = money(item.amount_paid);
      const hasInvoicePayment = groupPayments.some(payment => payment.status === 'completed' && payment.invoice_id === item.invoice_id);
      if (paid <= 0 || hasInvoicePayment) return;
      const invoice = item.invoice_id ? invoices.get(item.invoice_id) : undefined;
      const registrationId = item.registration_id && group.registrations.has(item.registration_id) ? item.registration_id : undefined;
      financialLines.push({
        id: `payment-extra-ledger-${item.id}`,
        kind: 'payment',
        date: item.updated_at || item.created_at,
        reference: invoice?.invoice_number || item.invoice_id?.slice(0, 8) || item.id.slice(0, 8),
        description: `Payment recorded — ${item.child_name}`,
        charges: 0,
        payments: paid,
        credits: 0,
        balance: 0,
        registrationId,
        ledgerId: registrationId ? undefined : (invoice ? `invoice:${invoice.id}` : undefined),
      });
    });

    group.actionItems.forEach(item => {
      const paid = money(item.amount_paid);
      if (paid <= 0 || paymentRegistrationIds.has(item.registration_id)) return;
      const registration = registrations.get(item.registration_id);
      financialLines.push({
        id: `payment-ledger-${item.id}`,
        kind: 'payment',
        date: item.created_at,
        reference: registration?.registration_number || item.registration_id.slice(0, 8),
        description: `Payment recorded — ${item.child_name}`,
        charges: 0,
        payments: paid,
        credits: 0,
        balance: 0,
        registrationId: item.registration_id,
      });
    });

    financialLines.sort((left, right) => {
      const dateDifference = toTimestamp(left.date) - toTimestamp(right.date);
      if (dateDifference !== 0) return dateDifference;
      if (left.kind === 'charge' && right.kind !== 'charge') return -1;
      if (right.kind === 'charge' && left.kind !== 'charge') return 1;
      return left.id.localeCompare(right.id);
    });

    const lines: StatementLine[] = [];
    const insertedVisits = new Set<string>();
    let balance = 0;
    visitBilledRegistrations.forEach(id => insertedVisits.add(id));
    financialLines.forEach(line => {
      balance += line.charges - line.payments - line.credits;
      line.balance = balance;
      lines.push(line);
      if (line.kind !== 'charge' || !line.registrationId || insertedVisits.has(line.registrationId)) return;
      insertedVisits.add(line.registrationId);
      const registration = registrations.get(line.registrationId);
      const visits = [...(visitsByRegistration.get(line.registrationId) || [])]
        .sort((left, right) => toTimestamp(left.check_in_time) - toTimestamp(right.check_in_time));
      visits.forEach(visit => lines.push({
        id: `visit-${visit.id}`,
        kind: 'visit',
        date: visit.check_in_time,
        reference: 'Visit',
        description: `${visit.child_name} — attended ${campLabel(registration?.camp_type)}${registration?.location ? ` at ${registration.location}` : ''}`,
        charges: 0,
        payments: 0,
        credits: 0,
        balance,
        registrationId: line.registrationId,
      }));
    });

    group.attendance.forEach(visit => {
      if (insertedVisits.has(visit.registration_id)) return;
      chargesMissing = true;
      lines.push({
        id: `visit-unlinked-${visit.id}`,
        kind: 'warning',
        date: visit.check_in_time,
        reference: 'Unlinked visit',
        description: `${visit.child_name} — visit recorded but no charge was found`,
        charges: 0,
        payments: 0,
        credits: 0,
        balance,
        registrationId: visit.registration_id,
      });
    });

    const totalCharged = financialLines.reduce((sum, line) => sum + line.charges, 0);
    const totalPaid = financialLines.reduce((sum, line) => sum + line.payments, 0);
    const totalCredits = financialLines.reduce((sum, line) => sum + line.credits, 0);
    const ageing: StatementAgeing = { current: 0, days1To30: 0, days31To60: 0, days61To90: 0, over90: 0, noDueDate: 0 };
    const paymentsByRegistration = new Map<string, number>();
    financialLines.filter(line => line.kind === 'payment').forEach(line => {
      const ledger = line.registrationId || line.ledgerId;
      if (!ledger) return;
      paymentsByRegistration.set(ledger, (paymentsByRegistration.get(ledger) || 0) + line.payments);
    });
    const chargeLinesByRegistration = new Map<string, StatementLine[]>();
    financialLines.filter(line => line.kind === 'charge').forEach(line => {
      const ledger = line.registrationId || line.ledgerId;
      if (!ledger) return;
      const list = chargeLinesByRegistration.get(ledger) || [];
      list.push(line);
      chargeLinesByRegistration.set(ledger, list);
    });
    chargeLinesByRegistration.forEach((chargeLines, registrationId) => {
      let paidRemaining = paymentsByRegistration.get(registrationId) || 0;
      chargeLines.forEach(charge => {
        const outstanding = Math.max(0, charge.charges - paidRemaining);
        paidRemaining = Math.max(0, paidRemaining - charge.charges);
        addAgeing(ageing, outstanding, charge.dueDate);
      });
    });

    return {
      key,
      parentName,
      email,
      phone,
      children: Array.from(children).filter(Boolean).sort(),
      totalVisits: group.attendance.length,
      openingBalance: 0,
      totalCharged,
      totalPaid,
      totalCredits,
      balanceDue: totalCharged - totalPaid - totalCredits,
      lines,
      ageing,
      chargesMissing,
    };
  }).sort((left, right) => right.balanceDue - left.balanceDue || left.parentName.localeCompare(right.parentName));
};
