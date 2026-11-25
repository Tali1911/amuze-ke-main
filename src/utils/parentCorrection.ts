import { z } from 'zod';

export const parentDetailsSchema = z.object({
  parent_name: z.string().trim().min(2, 'Enter the parent or guardian’s full name.').max(255),
  email: z.string().trim().email('Enter a valid email address.').max(255).transform(value => value.toLowerCase()),
  phone: z.string().trim().min(7, 'Enter a valid phone number.').max(30)
    .regex(/^\+?[\d\s()-]+$/, 'Enter a valid phone number.'),
});

export interface ParentDetails { parent_name: string; email: string; phone: string }

interface FilterableParentVisit extends ParentDetails {
  id: string;
  registration_number?: string;
  children: { childName?: string }[];
}

export function filterParentVisits<T extends FilterableParentVisit>(visits: T[], query: string): T[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return visits.filter(visit => {
    const values = [visit.parent_name, visit.email, visit.phone, visit.registration_number,
      ...visit.children.map(child => child.childName || '')].map(value => (value || '').toLowerCase());
    return terms.every(term => values.some(value => value.includes(term)));
  });
}

export function setVisibleParentVisitSelection(
  selected: string[], visibleIds: string[], currentId: string, checked: boolean,
): string[] {
  const next = new Set(selected);
  for (const id of visibleIds) {
    if (checked) next.add(id);
    else next.delete(id);
  }
  next.add(currentId);
  return [...next];
}

export interface ReassignmentPayment {
  id: string;
  amount: number;
  source: string | null;
  status: string;
  invoice_id: string | null;
  payment_reference: string | null;
  payment_date: string;
  notes?: string | null;
}

export const STAFF_PAYMENT_SOURCES = ['manual', 'ground_registration', 'camp_registration', 'pending_collections'];

export const isStaffReassignablePayment = (payment: ReassignmentPayment) =>
  STAFF_PAYMENT_SOURCES.includes(payment.source || '') && payment.status === 'completed' && !payment.invoice_id &&
  !/paystack/i.test(payment.notes || '') && !/^AMU-/i.test(payment.payment_reference || '');

export function validatePaymentAllocations(payments: ReassignmentPayment[], allocations: Record<string, number>): number {
  let total = 0;
  for (const [id, amount] of Object.entries(allocations)) {
    const payment = payments.find(row => row.id === id);
    if (!payment || !Number.isFinite(amount) || amount < 0 || amount > Number(payment.amount) || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) {
      throw new Error('Each payment allocation must be between zero and the receipt amount, with at most two decimal places.');
    }
    if (amount > 0 && !isStaffReassignablePayment(payment)) {
      throw new Error('Online payments and invoiced payments require an accounts review before reassignment.');
    }
    total += amount;
  }
  return Math.round(total * 100) / 100;
}