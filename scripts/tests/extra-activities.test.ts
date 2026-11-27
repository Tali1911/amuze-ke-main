import { expect, test } from 'bun:test';
import { buildClientStatements, StatementSource } from '../../src/utils/clientStatement';
import { buildExtraActivityLine, formatExtraActivityCollectionLabel, recalculateInvoiceTotals } from '../../src/utils/extraActivities';

const registration = {
  id: 'reg-1', registration_number: 'J-1', parent_name: 'Maureen T', email: 'maureen@example.com', phone: '0700000001',
  camp_type: 'little-forest', location: 'Kurura', total_amount: 2500, billing_doc_type: 'quotation',
  created_at: '2026-11-20T06:00:00Z',
  children: [{ childName: 'Malik Amani', selectedDates: ['2026-11-26'], selectedSessions: { '2026-11-26': 'full' }, price: 2500 }],
};
const extraInvoice = {
  id: 'inv-1', registration_id: 'reg-1', registration_type: 'extra_activity', invoice_number: 'INV-2026-0001',
  customer_name: 'Maureen T', customer_email: 'maureen@example.com', due_date: '2026-12-03',
  created_at: '2026-11-26T07:00:00Z', total_amount: 2000, status: 'sent',
};
const horseRiding = { id: 'item-1', invoice_id: 'inv-1', description: 'Horse Riding — Malik Amani', line_total: 2000, created_at: '2026-11-26T07:00:00Z' };
const visit = { id: 'att-1', registration_id: 'reg-1', child_name: 'Malik Amani', check_in_time: '2026-11-26T06:10:00Z' };

const source = (overrides: Partial<StatementSource> = {}): StatementSource => ({
  registrations: [registration], attendance: [], actionItems: [], invoices: [extraInvoice], payments: [],
  invoiceItems: [horseRiding], ...overrides,
});

test('activity only: a registered child who skips camp is charged the activity, not the camp day', () => {
  const [statement] = buildClientStatements(source());
  expect(statement.totalCharged).toBe(2000);
  expect(statement.balanceDue).toBe(2000);
  expect(statement.lines.filter(line => line.kind === 'charge').map(line => line.description)).toEqual(['Horse Riding — Malik Amani']);
});

test('camp attended plus activity: full day 2,500 and horse riding 2,000 total 4,500', () => {
  const [statement] = buildClientStatements(source({ attendance: [visit] }));
  expect(statement.totalCharged).toBe(4500);
  expect(statement.balanceDue).toBe(4500);
});

test('paying the activity invoice does not turn the unattended booking into a camp charge', () => {
  const payment = { id: 'pay-1', registration_id: 'reg-1', invoice_id: 'inv-1', amount: 2000, created_at: '2026-11-26T09:00:00Z', status: 'completed' };
  const [statement] = buildClientStatements(source({ payments: [payment] }));
  expect(statement.totalCharged).toBe(2000);
  expect(statement.totalPaid).toBe(2000);
  expect(statement.balanceDue).toBe(0);
});

test('a walk-in activity invoice joins the family statement with the same email', () => {
  const walkIn = { ...extraInvoice, id: 'inv-2', registration_id: null, invoice_number: 'INV-2026-0002', total_amount: 1500 };
  const biking = { id: 'item-2', invoice_id: 'inv-2', description: 'Mountain Biking', line_total: 1500, created_at: '2026-11-27T07:00:00Z' };
  const statements = buildClientStatements(source({ invoices: [extraInvoice, walkIn], invoiceItems: [horseRiding, biking] }));
  expect(statements).toHaveLength(1);
  expect(statements[0].balanceDue).toBe(3500);
});

test('a brand-new walk-in client gets a statement from the activity invoice alone', () => {
  const walkIn = { ...extraInvoice, id: 'inv-3', registration_id: null, customer_name: 'New Client', customer_email: 'new@example.com' };
  const [statement] = buildClientStatements({ registrations: [], attendance: [], actionItems: [], invoices: [walkIn], payments: [], invoiceItems: [{ ...horseRiding, invoice_id: 'inv-3' }] });
  expect(statement.parentName).toBe('New Client');
  expect(statement.balanceDue).toBe(2000);
});

test('ordinary manual invoices and cancelled activity invoices stay off statements', () => {
  const manual = { ...extraInvoice, id: 'inv-4', registration_id: null, registration_type: null };
  const cancelled = { ...extraInvoice, id: 'inv-5', status: 'cancelled' };
  expect(buildClientStatements(source({ invoices: [manual, cancelled], invoiceItems: [] }))).toEqual([]);
});

test('adding an activity keeps existing lines and raises the invoice total', () => {
  const line = buildExtraActivityLine('Horse Riding', 2, 2000, 'Malik Amani');
  expect(line).toMatchObject({ description: 'Horse Riding — Malik Amani', quantity: 2, line_total: 4000 });
  const totals = recalculateInvoiceTotals({ amount: 2500, tax_amount: 0, discount_percent: 0 }, [{ line_total: 2500 }, line]);
  expect(totals.total_amount).toBe(6500);
});

test('invoice discount and tax rate are kept when a line is added', () => {
  const totals = recalculateInvoiceTotals({ amount: 900, tax_amount: 144, discount_percent: 10 }, [{ line_total: 1000 }, { line_total: 1000 }]);
  expect(totals).toMatchObject({ subtotal: 2000, discount_amount: 200, amount: 1800, tax_amount: 288, total_amount: 2088 });
});

test('activity collection rows show the child and specific activity name', () => {
  expect(formatExtraActivityCollectionLabel('Malik Amani', 'Horse Riding')).toBe('Malik Amani — Horse Riding');
});

test('an activity collection does not duplicate its invoice charge on the statement', () => {
  const actionItem = {
    id: 'action-1', registration_id: 'reg-1', registration_type: 'extra_activity', child_name: 'Malik Amani',
    amount_due: 2000, amount_paid: 0, status: 'pending', created_at: '2026-11-26T07:00:00Z', invoice_id: 'inv-1',
  };
  const [statement] = buildClientStatements(source({ actionItems: [actionItem] }));
  expect(statement.totalCharged).toBe(2000);
  expect(statement.lines.filter(line => line.kind === 'charge')).toHaveLength(1);
  expect(statement.balanceDue).toBe(2000);
});

test('a paid activity collection clears the statement without a duplicate payment', () => {
  const actionItem = {
    id: 'action-1', registration_id: 'reg-1', registration_type: 'extra_activity', child_name: 'Malik Amani',
    amount_due: 2000, amount_paid: 2000, status: 'completed', created_at: '2026-11-26T07:00:00Z',
    updated_at: '2026-11-26T08:00:00Z', invoice_id: 'inv-1',
  };
  const [statement] = buildClientStatements(source({ actionItems: [actionItem] }));
  expect(statement.totalCharged).toBe(2000);
  expect(statement.totalPaid).toBe(2000);
  expect(statement.balanceDue).toBe(0);
  expect(statement.lines.filter(line => line.kind === 'payment')).toHaveLength(1);
});

test('an invoice payment and its synchronized activity collection count only once', () => {
  const actionItem = {
    id: 'action-1', registration_id: 'reg-1', registration_type: 'extra_activity', child_name: 'Malik Amani',
    amount_due: 2000, amount_paid: 500, status: 'pending', created_at: '2026-11-26T07:00:00Z', invoice_id: 'inv-1',
  };
  const payment = { id: 'pay-1', registration_id: 'reg-1', invoice_id: 'inv-1', amount: 500, created_at: '2026-11-26T09:00:00Z', status: 'completed' };
  const [statement] = buildClientStatements(source({ actionItems: [actionItem], payments: [payment] }));
  expect(statement.totalPaid).toBe(500);
  expect(statement.balanceDue).toBe(1500);
  expect(statement.lines.filter(line => line.kind === 'payment')).toHaveLength(1);
});

test('activities need a name, a quantity of at least 1 and an amount above zero', () => {
  expect(() => buildExtraActivityLine(' ', 1, 1000)).toThrow();
  expect(() => buildExtraActivityLine('Painting', 0, 1000)).toThrow();
  expect(() => buildExtraActivityLine('Painting', 1, 0)).toThrow();
});
