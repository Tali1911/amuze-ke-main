import { expect, test } from 'bun:test';
import { buildClientStatements, StatementSource } from '../../src/utils/clientStatement';
import { collectionBalances, collectionContact, familyKey, verifiedFamilyStatement } from '../../src/utils/familyCredit';

const parent = { parent_name: 'Maureen T', email: 'maureen@example.com', phone: '0700000001' };
const booking = (id: string, camp = 'summer') => ({
  ...parent, id, camp_type: camp, billing_doc_type: 'paid', total_amount: 15000,
  created_at: '2026-07-01T06:00:00Z', children: [{ childName: 'Malik', selectedSessions: {} }],
});
const visit = (id: string, registration_id = 'old') => ({
  id, registration_id, child_name: 'Malik', check_in_time: `2026-11-${String(Number(id.replace('v', '')) + 1).padStart(2, '0')}T06:00:00Z`,
});
const action = (id: string, registration_id = 'new', amount_due = 2500) => ({
  ...parent, id, registration_id, registration_type: 'camp', child_name: 'Malik', amount_due,
  amount_paid: 0, status: 'pending', created_at: '2026-11-20T06:00:00Z',
});
const source = (overrides: Partial<StatementSource> = {}): StatementSource => ({
  registrations: [booking('old'), booking('new', 'end-year')],
  attendance: [visit('v1'), visit('v2'), visit('v3')], actionItems: [], invoices: [], invoiceItems: [],
  payments: [{ id: 'advance', registration_id: 'old', amount: 15000, status: 'completed', created_at: '2026-07-01T06:00:00Z' }],
  ...overrides,
});

test('KES 15,000 upfront minus three full days of KES 2,500 leaves KES 7,500 available', () => {
  const [statement] = buildClientStatements(source());
  expect(statement.totalCharged).toBe(7500);
  expect(statement.totalPaid).toBe(15000);
  expect(statement.balanceDue).toBe(-7500);
});

test('no attendance leaves the full advance available even when the booking has a paid invoice', () => {
  const data = source({ attendance: [], invoices: [{ id: 'inv', registration_id: 'old', invoice_number: 'INV-1', created_at: '2026-07-01', total_amount: 15000, status: 'paid' }] });
  const [statement] = buildClientStatements(data);
  expect(statement.totalCharged).toBe(0);
  expect(statement.balanceDue).toBe(-15000);
});

test('a new camp day consumes KES 2,500 of the old advance without a second receipt', () => {
  const data = source({ attendance: [visit('v1'), visit('v2'), visit('v3'), visit('v4', 'new')], actionItems: [action('a1')] });
  const statements = buildClientStatements(data);
  expect(statements[0].balanceDue).toBe(-5000);
  expect(collectionBalances(data, statements).get('a1')).toEqual({ outstanding: 0, covered: 2500, availableCredit: 5000, verified: true });
  expect(statements[0].lines.filter(line => line.kind === 'payment')).toHaveLength(1);
  expect(data.payments).toHaveLength(1);
  expect(data.actionItems[0].amount_paid).toBe(0);
});

test('activity only uses the advance and does not add a camp charge', () => {
  const data = source({
    invoices: [{ id: 'horse', registration_id: 'new', registration_type: 'extra_activity', invoice_number: 'INV-H', total_amount: 2000, status: 'sent', created_at: '2026-11-21' }],
    invoiceItems: [{ id: 'line', invoice_id: 'horse', description: 'Horse Riding — Malik', line_total: 2000 }],
    actionItems: [{ ...action('horse-action', 'new', 2000), registration_type: 'extra_activity', invoice_id: 'horse' }],
  });
  const statements = buildClientStatements(data);
  expect(statements[0].totalCharged).toBe(9500);
  expect(statements[0].balanceDue).toBe(-5500);
  expect(collectionBalances(data, statements).get('horse-action')?.outstanding).toBe(0);
});

test('six full days exhaust the KES 15,000 advance; the seventh owes KES 2,500', () => {
  const data = source({ attendance: Array.from({ length: 7 }, (_, index) => visit(`v${index + 1}`, index < 3 ? 'old' : 'new')), actionItems: [action('a1', 'new', 10000)] });
  const statements = buildClientStatements(data);
  expect(statements[0].balanceDue).toBe(2500);
  expect(collectionBalances(data, statements).get('a1')).toEqual({ outstanding: 2500, covered: 7500, availableCredit: 0, verified: true });
});

test('partial credit leaves only KES 500 due, and a new KES 500 receipt clears it', () => {
  const data = source({ payments: [{ ...source().payments[0], amount: 9500 }], attendance: [visit('v1'), visit('v2'), visit('v3'), visit('v4', 'new')], actionItems: [action('a1')] });
  expect(collectionBalances(data, buildClientStatements(data)).get('a1')?.outstanding).toBe(500);
  data.payments.push({ id: 'new-receipt', registration_id: 'new', amount: 500, status: 'completed', created_at: '2026-11-22' });
  data.actionItems[0].amount_paid = 500;
  const statements = buildClientStatements(data);
  expect(statements[0].balanceDue).toBe(0);
  expect(statements[0].totalPaid).toBe(10000);
  expect(collectionBalances(data, statements).get('a1')?.outstanding).toBe(0);
});

test('coverage is allocated once before date/search filters, oldest pending row first', () => {
  const data = source({ payments: [{ ...source().payments[0], amount: 9500 }], attendance: [visit('v1'), visit('v2'), visit('v3'), visit('v4', 'new')], actionItems: [action('older', 'new', 1250), { ...action('later', 'new', 1250), created_at: '2026-11-21T06:00:00Z' }] });
  const balances = collectionBalances(data, buildClientStatements(data));
  expect(balances.get('older')?.covered).toBe(1250);
  expect(balances.get('later')?.covered).toBe(750);
  expect(balances.get('later')?.outstanding).toBe(500);
});

test('failed or pending receipts do not create prepaid funds', () => {
  for (const status of ['pending', 'failed']) {
    const data = source({ payments: [{ ...source().payments[0], status }], actionItems: [action('a1')] });
    expect(collectionBalances(data, buildClientStatements(data)).get('a1')?.covered).toBe(0);
  }
});

test('shared company contacts and differing emails on a shared phone never authorize credit', () => {
  const data = source();
  data.registrations[0].email = 'info@amusekenya.co.ke';
  expect(verifiedFamilyStatement(data.registrations[0], data, buildClientStatements(data))).toBeUndefined();
  data.registrations[0].email = 'grace@example.com';
  expect(verifiedFamilyStatement(data.registrations[1], data, buildClientStatements(data))).toBeUndefined();
});

test('unrelated clients cannot consume another family advance', () => {
  const data = source();
  data.registrations[1] = { ...booking('new'), parent_name: 'Julia', email: 'julia@example.com', phone: '0700000002' };
  data.actionItems = [{ ...action('a1'), parent_name: 'Julia', email: 'julia@example.com', phone: '0700000002' }];
  const balance = collectionBalances(data, buildClientStatements(data)).get('a1');
  expect(balance?.outstanding).toBe(2500);
  expect(balance?.covered).toBe(0);
});

test('missing or ambiguous ledger data leaves raw debt unadjusted and unverified', () => {
  const data = source({ actionItems: [action('a1')] });
  expect(collectionBalances(data, []).get('a1')).toEqual({ outstanding: 2500, covered: 0, availableCredit: 0, verified: false });
});

test('a sibling half-day reduces the shared advance by KES 1,500', () => {
  const data = source();
  data.registrations[1].children = [{ childName: 'Sibling', selectedSessions: { '2026-11-05': 'half' } }];
  data.attendance.push({ ...visit('v4', 'new'), child_name: 'Sibling' });
  expect(buildClientStatements(data)[0].balanceDue).toBe(-6000);
});

test('a standalone activity collection uses the same uniquely email-matched family as its statement', () => {
  const data = source({
    invoices: [{ id: 'standalone', registration_id: null, registration_type: 'extra_activity', customer_name: parent.parent_name, customer_email: parent.email, invoice_number: 'ACT-1', created_at: '2026-11-21', total_amount: 2000, status: 'sent' }],
    invoiceItems: [{ id: 'line', invoice_id: 'standalone', description: 'Horse Riding — Malik', line_total: 2000 }],
    actionItems: [{ ...action('a1', '', 2000), phone: '', registration_type: 'extra_activity', invoice_id: 'standalone' }],
  });
  expect(familyKey(collectionContact(data.actionItems[0], data))).toBe(familyKey(data.registrations[0]));
  expect(collectionBalances(data, buildClientStatements(data)).get('a1')?.availableCredit).toBe(5500);
  expect(collectionBalances(data, buildClientStatements(data)).get('a1')?.outstanding).toBe(0);
});