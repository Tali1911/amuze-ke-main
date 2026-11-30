import { expect, test } from 'bun:test';
import { qrCheckInPayment } from '../../src/utils/qrCheckInPayment';
import { buildClientStatements, type StatementSource } from '../../src/utils/clientStatement';
import type { CampRegistration } from '../../src/types/campRegistration';

const registration: CampRegistration = {
  id: 'booking', parent_name: 'Maureen', email: 'maureen@example.com', phone: '0700000001',
  camp_type: 'summer', total_amount: 15000, payment_status: 'unpaid', payment_method: 'pending',
  registration_type: 'online_only', qr_code_data: '', consent_given: false, status: 'active',
  children: [{ childName: 'Malik', dateOfBirth: '', ageRange: '', selectedDates: [], selectedDays: [], selectedSessions: {}, price: 15000 }],
};
const source: StatementSource = {
  registrations: [registration], attendance: [{ id: 'visit', registration_id: 'booking', child_name: 'Malik', check_in_time: '2026-11-28T06:00:00Z' }],
  actionItems: [], invoices: [], invoiceItems: [],
  payments: [{ id: 'advance', registration_id: 'booking', amount: 15000, status: 'completed', created_at: '2026-11-01T06:00:00Z' }],
};
const ledger = (data = source) => ({ source: data, statements: buildClientStatements(data) });

test('a paid booking is reported as paid', () => {
  expect(qrCheckInPayment({ ...registration, payment_status: 'paid' }).status).toBe('paid');
});
test('a partially paid booking is not reported as paid', () => {
  expect(qrCheckInPayment({ ...registration, payment_status: 'partial' }).status).toBe('partial');
});
test('an unpaid booking stays unpaid even with family credit', () => {
  expect(qrCheckInPayment(registration, ledger()).status).toBe('unpaid');
});
test('KES 15,000 prepayment leaves KES 12,500 after a KES 2,500 attended day', () => {
  expect(qrCheckInPayment(registration, ledger())).toMatchObject({ prepaid: 12500, balanceDue: 0, verified: true });
});
test('exhausted prepayment shows KES 500 due instead of negative credit', () => {
  const data = { ...source, payments: [{ ...source.payments[0], amount: 2000 }] };
  expect(qrCheckInPayment(registration, ledger(data))).toMatchObject({ prepaid: 0, balanceDue: 500 });
});
test('missing ledger never represents unverified credit as zero or available', () => {
  expect(qrCheckInPayment(registration)).toMatchObject({ verified: false, prepaid: undefined, balanceDue: undefined });
});
test('company placeholder contacts cannot authorize a prepayment indicator', () => {
  const contact = { ...registration, email: 'info@amusekenya.co.ke' };
  const data = { ...source, registrations: [contact] };
  expect(qrCheckInPayment(contact, ledger(data)).verified).toBe(false);
});