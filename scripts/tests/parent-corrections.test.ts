import { beforeAll, beforeEach, afterAll, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { filterParentVisits, parentDetailsSchema, setVisibleParentVisitSelection, validatePaymentAllocations } from '../../src/utils/parentCorrection';

const staff = '10000000-0000-4000-8000-000000000001';
const source = '20000000-0000-4000-8000-000000000001';
const other = '20000000-0000-4000-8000-000000000002';
const split = '20000000-0000-4000-8000-000000000003';
const payment = '30000000-0000-4000-8000-000000000001';
const invoice = '40000000-0000-4000-8000-000000000001';
const parent = { parent_name: 'Jane Wanjiku', email: 'jane@example.test', phone: '+254712345678' };
const child = { childName: 'Alice', price: 2500, selectedDates: ['2026-11-20'], selectedSessions: { '2026-11-20': 'full' }, specialNeeds: 'Peanut allergy' };
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.user', true), '')::uuid $$;
    CREATE TABLE profiles (id uuid PRIMARY KEY, approval_status text);
    CREATE TABLE user_roles (user_id uuid, role text);
    CREATE TABLE camp_registrations (
      id uuid PRIMARY KEY, registration_number text UNIQUE NOT NULL, parent_name text NOT NULL, email text NOT NULL, phone text NOT NULL,
      children jsonb NOT NULL, total_amount numeric NOT NULL, payment_status text NOT NULL, payment_method text,
      payment_reference text, discount_amount numeric DEFAULT 0, discount_id uuid, emergency_contact text, created_by uuid,
      qr_code_data text NOT NULL, quote_number text, invoice_number text, billing_doc_type text DEFAULT 'quotation', converted_to_invoice_at timestamptz,
      admin_notes text, updated_at timestamptz, created_at timestamptz DEFAULT now(), camp_type text DEFAULT 'summer',
      consent_given boolean DEFAULT false, participation_consent_given boolean DEFAULT true, location text DEFAULT 'Kurura Gate F'
    );
    CREATE TABLE invoices (id uuid PRIMARY KEY, registration_id uuid, customer_name text, customer_email text, total_amount numeric, updated_at timestamptz);
    CREATE TABLE payments (id uuid PRIMARY KEY, registration_id uuid REFERENCES camp_registrations(id), invoice_id uuid REFERENCES invoices(id),
      amount numeric, customer_name text, source text, status text, notes text, payment_reference text, payment_method text,
      payment_date date, created_at timestamptz DEFAULT now());
    CREATE UNIQUE INDEX payment_refs ON payments(registration_id, payment_reference);
    CREATE TABLE camp_attendance (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), registration_id uuid REFERENCES camp_registrations(id), child_name text,
      check_in_time timestamptz, attendance_date date);
    CREATE TABLE accounts_action_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), registration_id uuid REFERENCES camp_registrations(id),
      invoice_id uuid REFERENCES invoices(id), child_name text, parent_name text, email text, phone text, amount_due numeric, amount_paid numeric,
      status text, created_at timestamptz DEFAULT now(), updated_at timestamptz, completed_at timestamptz, completed_by uuid);
  `);
  await db.exec(await readFile(new URL('../../supabase/migrations/20260513_quotes_vs_invoices.sql', import.meta.url), 'utf8'));
  await db.exec((await readFile(new URL('../../supabase/migrations/20260812_sync_action_items_on_payment.sql', import.meta.url), 'utf8')).split('-- 2. One-time reconciliation')[0]);
  await db.exec(await readFile(new URL('../../supabase/legacy-sql/20261124_parent_corrections.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../../supabase/legacy-sql/20261124_bulk_parent_corrections.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../../supabase/legacy-sql/20261124_multi_child_parent_corrections.sql', import.meta.url), 'utf8'));
}, 30000);

beforeEach(async () => {
  await db.exec('TRUNCATE accounts_action_items, camp_attendance, payments, invoices, camp_registrations, profiles, user_roles CASCADE');
  await db.query("SELECT set_config('test.user', $1, false)", [staff]);
  await db.query("INSERT INTO profiles VALUES ($1,'approved');", [staff]);
  await db.query("INSERT INTO user_roles VALUES ($1,'admin');", [staff]);
  for (const id of [source, other]) {
    await db.query(`INSERT INTO camp_registrations(id, registration_number, parent_name, email, phone, children, total_amount, payment_status, payment_method, qr_code_data)
      VALUES ($1,$2,'Amuse Kenya','office@example.test','0711111111',$3,5000,'paid','mpesa',$2)`, [id, `CR-${id}`, JSON.stringify([child, { childName: 'Bob', price: 2500 }])]);
  }
  await db.query("INSERT INTO payments(id,registration_id,amount,customer_name,source,status,payment_reference,payment_method,payment_date) VALUES ($1,$2,5000,'Amuse Kenya','ground_registration','completed','MPESA-123','mpesa','2026-11-19')", [payment, source]);
  for (const name of ['Alice', 'Bob']) {
    await db.query("INSERT INTO camp_attendance(registration_id, child_name, check_in_time, attendance_date) VALUES ($1,$2,'2026-11-20T06:00:00Z','2026-11-20')", [source, name]);
    await db.query("INSERT INTO accounts_action_items(registration_id,child_name,parent_name,email,phone,amount_due,amount_paid,status) VALUES ($1,$2,'Amuse Kenya','office@example.test','0711111111',2500,2500,'completed')", [source, name]);
  }
});
afterAll(async () => { await db?.close(); });

async function correct(id = source, expected: string | null = null) {
  return db.query('SELECT correct_camp_parent($1,$2::jsonb,$3::timestamptz) AS result', [id, JSON.stringify(parent), expected]);
}
async function reassign(amount = 1000, index = 0, newChild: unknown = child) {
  const version = await db.query<{ updated_at: string | null }>('SELECT updated_at FROM camp_registrations WHERE id=$1', [source]);
  return db.query<{ result: any }>('SELECT split_camp_child($1,$2,$3::jsonb,$4::jsonb,$5,$6,$7::timestamptz,$8::jsonb) AS result',
    [source, index, JSON.stringify(parent), JSON.stringify({ [payment]: amount }), split, 'CR-NOV24-UNIQUE', version.rows[0]?.updated_at || null, JSON.stringify(newChild)]);
}

test('parent correction updates exact registration, payment, action-item and invoice snapshots', async () => {
  await db.query("INSERT INTO invoices VALUES($1,$2,'Amuse Kenya','office@example.test',5000,NULL)", [invoice, source]);
  await db.query('UPDATE accounts_action_items SET invoice_id=$1 WHERE registration_id=$2', [invoice, source]);
  await correct();
  const rows = await db.query<any>(`SELECT cr.parent_name, a.parent_name AS action_parent, p.customer_name AS payment_parent,
    i.customer_name AS invoice_parent, i.customer_email FROM camp_registrations cr JOIN accounts_action_items a ON a.registration_id=cr.id
    JOIN payments p ON p.registration_id=cr.id JOIN invoices i ON i.registration_id=cr.id WHERE cr.id=$1`, [source]);
  expect(rows.rows[0]).toEqual({ parent_name: parent.parent_name, action_parent: parent.parent_name, payment_parent: parent.parent_name, invoice_parent: parent.parent_name, customer_email: parent.email });
});

test('shared company contacts never cause an unrelated booking to be changed', async () => {
  await correct();
  const rows = await db.query<any>('SELECT parent_name,email,phone FROM camp_registrations WHERE id=$1', [other]);
  expect(rows.rows[0]).toEqual({ parent_name: 'Amuse Kenya', email: 'office@example.test', phone: '0711111111' });
});

test('parent corrections preserve payment amounts, references and attendance', async () => {
  await correct();
  expect((await db.query<any>('SELECT amount::float AS amount,payment_reference FROM payments WHERE id=$1', [payment])).rows[0]).toEqual({ amount: 5000, payment_reference: 'MPESA-123' });
  expect((await db.query<any>('SELECT count(*)::int AS count FROM camp_attendance WHERE registration_id=$1', [source])).rows[0]?.count).toBe(2);
});

test('shared invoice correction fails atomically without changing contacts or payments', async () => {
  await db.query("INSERT INTO invoices VALUES($1,$2,'Amuse Kenya','office@example.test',10000,NULL)", [invoice, source]);
  await db.query('UPDATE accounts_action_items SET invoice_id=$1 WHERE registration_id=$2', [invoice, source]);
  await db.query("INSERT INTO accounts_action_items(registration_id,invoice_id,child_name) VALUES($1,$2,'Carol')", [other, invoice]);
  await expect(correct()).rejects.toThrow('shares an invoice');
  expect((await db.query<any>('SELECT parent_name FROM camp_registrations WHERE id=$1', [source])).rows[0]?.parent_name).toBe('Amuse Kenya');
});

test('unapproved staff cannot change contacts', async () => {
  await db.query("UPDATE profiles SET approval_status='pending' WHERE id=$1", [staff]);
  await expect(correct()).rejects.toThrow('Approved staff');
});

test('parents cannot invoke staff contact corrections', async () => {
  await db.query("UPDATE user_roles SET role='parent' WHERE user_id=$1", [staff]);
  await expect(correct()).rejects.toThrow('Approved staff');
});

test('coaches can correct contacts but cannot allocate financial payments', async () => {
  await db.query("UPDATE user_roles SET role='coach' WHERE user_id=$1", [staff]);
  await correct();
  await expect(reassign()).rejects.toThrow('Accounts, Admin or CEO');
});

test('stale corrections are rejected rather than overwriting newer edits', async () => {
  await correct();
  await expect(correct()).rejects.toThrow('booking changed');
});

test('child split preserves dated attendance, consent, sessions, prices and receipt totals', async () => {
  const result = (await reassign()).rows[0]?.result;
  expect(result.split.children).toEqual([child]);
  expect(result.split.consent_given).toBe(false);
  expect(result.split.participation_consent_given).toBe(true);
  expect(result.source.children).toEqual([{ childName: 'Bob', price: 2500 }]);
  expect(Number(result.source.total_amount) + Number(result.split.total_amount)).toBe(5000);
  expect(result.split.qr_code_data).toBe('CR-NOV24-UNIQUE');
  expect(result.source.payment_status).toBe('paid');
  expect(result.split.payment_status).toBe('partial');
  const visits = await db.query<any>('SELECT child_name,registration_id,attendance_date::text FROM camp_attendance ORDER BY child_name');
  expect(visits.rows).toEqual([{ child_name: 'Alice', registration_id: split, attendance_date: '2026-11-20' }, { child_name: 'Bob', registration_id: source, attendance_date: '2026-11-20' }]);
  const receipts = await db.query<any>('SELECT registration_id,amount::float AS amount,payment_reference,payment_date::text FROM payments ORDER BY registration_id');
  expect(receipts.rows).toEqual([{ registration_id: source, amount: 4000, payment_reference: 'MPESA-123', payment_date: '2026-11-19' }, { registration_id: split, amount: 1000, payment_reference: 'MPESA-123', payment_date: '2026-11-19' }]);
  expect((await db.query<any>('SELECT amount_paid::float AS paid,status,parent_name FROM accounts_action_items WHERE registration_id=$1', [split])).rows[0]).toEqual({ paid: 1000, status: 'pending', parent_name: parent.parent_name });
});

test('full receipt reassignment retains the original receipt id and amount', async () => {
  await reassign(5000);
  expect((await db.query<any>('SELECT id,registration_id,amount::float AS amount FROM payments')).rows).toEqual([{ id: payment, registration_id: split, amount: 5000 }]);
});

test('allocated discounts sum to the original discount', async () => {
  await db.query('UPDATE camp_registrations SET discount_amount=333.33 WHERE id=$1', [source]);
  const result = (await reassign()).rows[0]?.result;
  expect(Number(result.source.discount_amount)).toBe(166.66);
  expect(Number(result.split.discount_amount)).toBe(166.67);
});

test('invalid receipt allocation rolls back without moving a child or receipt', async () => {
  await expect(reassign(5001)).rejects.toThrow('allocation');
  expect((await db.query<any>('SELECT count(*)::int AS count FROM camp_registrations')).rows[0]?.count).toBe(2);
  expect((await db.query<any>('SELECT amount::float AS amount FROM payments WHERE id=$1', [payment])).rows[0]?.amount).toBe(5000);
});

test('Paystack payments using the camp_registration source cannot be split', async () => {
  await db.query("UPDATE payments SET source='camp_registration',notes='Paystack card payment',payment_reference='AMU-REAL-REF' WHERE id=$1", [payment]);
  await expect(reassign()).rejects.toThrow('verification references');
});

test('existing invoices prevent ambiguous child reassignment', async () => {
  await db.query("INSERT INTO invoices VALUES($1,$2,'Amuse Kenya','office@example.test',5000,NULL)", [invoice, source]);
  await expect(reassign()).rejects.toThrow('reissue existing invoices');
});

test('duplicate child names prevent ambiguous attendance moves', async () => {
  await db.query('UPDATE camp_registrations SET children=$1::jsonb WHERE id=$2', [JSON.stringify([child, child]), source]);
  await expect(reassign()).rejects.toThrow('identical names');
});

test('newer child details cannot be overwritten by a stale split request', async () => {
  await expect(reassign(1000, 0, { ...child, childName: 'Wrong child' })).rejects.toThrow('selected child changed');
});

test('client validation rejects allocations larger than the receipt', () => {
  expect(() => validatePaymentAllocations([{ id: payment, amount: 5000, source: 'manual', status: 'completed', invoice_id: null, payment_reference: 'CASH-1', payment_date: '2026-11-19' }], { [payment]: 5001 })).toThrow();
});

test('parent contact validation requires valid name, phone and email', () => {
  expect(parentDetailsSchema.safeParse({ parent_name: '', email: 'invalid', phone: 'none' }).success).toBe(false);
  expect(parentDetailsSchema.safeParse(parent).success).toBe(true);
});

async function singleChildVisits() {
  await db.query('UPDATE camp_registrations SET children=$1::jsonb', [JSON.stringify([child])]);
  const result = await db.query<{ result: any[] }>('SELECT camp_parent_visit_candidates($1) AS result', [source]);
  return result.rows[0]?.result || [];
}
async function bulkCorrect(visits: any[]) {
  return db.query<{ result: any }>('SELECT correct_camp_parent_visits($1,$2::jsonb,$3::jsonb) AS result', [source, JSON.stringify(parent), JSON.stringify(visits)]);
}
test('bulk corrections update all explicitly selected visits without losing receipts or attendance', async () => {
  const visits = await singleChildVisits();
  expect(visits.length).toBe(2);
  expect((await bulkCorrect(visits)).rows[0]?.result.updated_count).toBe(2);
  expect((await db.query<any>('SELECT parent_name FROM camp_registrations')).rows.map(r => r.parent_name)).toEqual([parent.parent_name, parent.parent_name]);
  expect((await db.query<any>('SELECT amount::float AS amount,payment_reference FROM payments')).rows).toEqual([{ amount: 5000, payment_reference: 'MPESA-123' }]);
  expect((await db.query<any>('SELECT count(*)::int AS n FROM camp_attendance')).rows[0]?.n).toBe(2);
});
test('name-matched visits not selected are never corrected', async () => {
  const visits = await singleChildVisits();
  await bulkCorrect(visits.filter(v => v.id === source));
  expect((await db.query<any>('SELECT parent_name FROM camp_registrations WHERE id=$1', [other])).rows[0]?.parent_name).toBe('Amuse Kenya');
});
test('sibling bookings support bulk email correction without splitting children or changing finances', async () => {
  const visits = (await db.query<any>('SELECT camp_parent_visit_candidates($1) AS result', [source])).rows[0].result;
  expect(visits.length).toBe(2);
  expect((await bulkCorrect(visits)).rows[0]?.result.updated_count).toBe(2);
  const registrations = await db.query<any>('SELECT children,email FROM camp_registrations');
  expect(registrations.rows.map(r => r.email)).toEqual([parent.email, parent.email]);
  for (const registration of registrations.rows) {
    expect(registration.children).toEqual([child, { childName: 'Bob', price: 2500 }]);
  }
  expect((await db.query<any>('SELECT amount::float AS amount,payment_reference FROM payments')).rows).toEqual([{ amount: 5000, payment_reference: 'MPESA-123' }]);
  expect((await db.query<any>('SELECT count(*)::int AS n FROM camp_attendance WHERE registration_id=$1', [source])).rows[0]?.n).toBe(2);
});
test('a changed sibling list invalidates the entire reviewed correction', async () => {
  const visits = await singleChildVisits();
  await db.query('UPDATE camp_registrations SET children=$1::jsonb WHERE id=$2', [JSON.stringify([child, { childName: 'Bob' }]), other]);
  await expect(bulkCorrect(visits)).rejects.toThrow('visit changed');
});
test('a stale selected contact causes the entire bulk correction to roll back', async () => {
  const visits = await singleChildVisits();
  await db.query("UPDATE camp_registrations SET parent_name='Different guardian' WHERE id=$1", [other]);
  await expect(bulkCorrect(visits)).rejects.toThrow('visit changed');
  expect((await db.query<any>('SELECT parent_name FROM camp_registrations WHERE id=$1', [source])).rows[0]?.parent_name).toBe('Amuse Kenya');
});
test('bulk correction requires approved staff', async () => {
  const visits = await singleChildVisits();
  await db.query("UPDATE profiles SET approval_status='pending'");
  await expect(bulkCorrect(visits)).rejects.toThrow('Approved staff');
  await expect(db.query('SELECT camp_parent_visit_candidates($1)', [source])).rejects.toThrow('Approved staff');
});
test('unrelated child names cannot be injected into a bulk request', async () => {
  const visits = await singleChildVisits();
  await db.query("UPDATE camp_registrations SET children=$1::jsonb,parent_name='Unrelated Parent',phone='0799999999' WHERE id=$2", [JSON.stringify([{ childName: 'Carol', price: 2500 }]), other]);
  const current = await db.query<any>('SELECT * FROM camp_registrations WHERE id=$1', [other]);
  await expect(bulkCorrect(visits.map(v => v.id === other ? current.rows[0] : v))).rejects.toThrow('must match');
});
test('a shared invoice blocks all selected corrections rather than partially changing a family', async () => {
  const visits = await singleChildVisits();
  await db.query("INSERT INTO invoices VALUES($1,$2,'Amuse Kenya','office@example.test',10000,NULL)", [invoice, other]);
  await db.query('UPDATE accounts_action_items SET invoice_id=$1 WHERE registration_id=$2', [invoice, source]);
  await expect(bulkCorrect(visits)).rejects.toThrow('shares an invoice');
  expect((await db.query<any>('SELECT DISTINCT parent_name FROM camp_registrations')).rows).toEqual([{ parent_name: 'Amuse Kenya' }]);
});

test.each([
  ['phone', 'Different Parent', '0711 111 111', [{ childName: 'Carol' }, { childName: 'Dan' }]],
  ['parent name', ' amuse kenya ', '0799999999', [{ childName: 'Carol' }, { childName: 'Dan' }]],
  ['overlapping sibling', 'Different Parent', '0799999999', [{ childName: ' bob ' }, { childName: 'Carol' }]],
])('%s discovers sibling bookings despite a different email', async (_reason, name, phone, children) => {
  await db.query('UPDATE camp_registrations SET parent_name=$1,phone=$2,email=$3,children=$4::jsonb WHERE id=$5',
    [name, phone, 'typo@example.test', JSON.stringify(children), other]);
  const visits = (await db.query<any>('SELECT camp_parent_visit_candidates($1) AS result', [source])).rows[0].result;
  expect(visits.map((v: any) => v.id).sort()).toEqual([source, other]);
  expect((await bulkCorrect(visits)).rows[0]?.result.updated_count).toBe(2);
  expect((await db.query<any>('SELECT email FROM camp_registrations WHERE id=$1', [other])).rows[0]?.email).toBe(parent.email);
});

test('shared company contacts never automatically select or update another sibling booking', async () => {
  await db.query('UPDATE camp_registrations SET children=$1::jsonb WHERE id=$2', [JSON.stringify([{ childName: 'Carol' }, { childName: 'Dan' }]), other]);
  const visits = (await db.query<any>('SELECT camp_parent_visit_candidates($1) AS result', [source])).rows[0].result;
  expect(visits.length).toBe(2);
  await bulkCorrect(visits.filter((v: any) => v.id === source));
  expect((await db.query<any>('SELECT parent_name,email FROM camp_registrations WHERE id=$1', [other])).rows[0]).toEqual({ parent_name: 'Amuse Kenya', email: 'office@example.test' });
});

test('blank contacts and blank child names do not establish a family candidate match', async () => {
  const result = await db.query<any>('SELECT camp_parent_booking_matches($1::jsonb,$2::jsonb) AS matches',
    [JSON.stringify({ parent_name: ' ', phone: '', children: [{ childName: '' }] }), JSON.stringify({ parent_name: '', phone: ' ', children: [{ childName: ' ' }] })]);
  expect(result.rows[0]?.matches).toBe(false);
});

test('bulk sibling corrections update linked invoice, receipt and action-item contact snapshots', async () => {
  await db.query("INSERT INTO invoices VALUES($1,$2,'Amuse Kenya','office@example.test',5000,NULL)", [invoice, source]);
  await db.query('UPDATE accounts_action_items SET invoice_id=$1 WHERE registration_id=$2', [invoice, source]);
  const visits = (await db.query<any>('SELECT camp_parent_visit_candidates($1) AS result', [source])).rows[0].result;
  await bulkCorrect(visits);
  expect((await db.query<any>('SELECT customer_email FROM invoices WHERE id=$1', [invoice])).rows[0]?.customer_email).toBe(parent.email);
  expect((await db.query<any>('SELECT customer_name FROM payments WHERE id=$1', [payment])).rows[0]?.customer_name).toBe(parent.parent_name);
  expect((await db.query<any>('SELECT DISTINCT email FROM accounts_action_items WHERE registration_id=$1', [source])).rows).toEqual([{ email: parent.email }]);
});

const filterVisits = [
  { id: 'grace-1', parent_name: 'Grace Parent', email: 'grace@example.test', phone: '0711111111', registration_number: 'CR-GRACE-1', children: [{ childName: 'Grace' }] },
  { id: 'grace-2', parent_name: 'Amuse Kenya', email: 'office@example.test', phone: '0711111111', registration_number: 'CR-GRACE-2', children: [{ childName: 'Grace' }] },
  { id: 'julia-1', parent_name: 'Julia Parent', email: 'julia@example.test', phone: '0711111111', registration_number: 'CR-JULIA-1', children: [{ childName: 'Julia' }] },
];

test('filtering by Grace excludes Julia despite a shared phone number', () => {
  expect(filterParentVisits(filterVisits, '  GRACE  ').map(visit => visit.id)).toEqual(['grace-1', 'grace-2']);
});

test.each([
  ['Julia Parent', ['julia-1']],
  ['grace@example.test', ['grace-1']],
  ['0711111111', ['grace-1', 'grace-2', 'julia-1']],
  ['CR-GRACE-2', ['grace-2']],
  ['', ['grace-1', 'grace-2', 'julia-1']],
  ['no matching visit', []],
])('booking filter %s searches the displayed candidate fields', (query, expected) => {
  expect(filterParentVisits(filterVisits, query).map(visit => visit.id)).toEqual(expected);
});

test('Select All includes only filtered Grace visits and keeps the current booking', () => {
  const visible = filterParentVisits(filterVisits, 'Grace').map(visit => visit.id);
  expect(setVisibleParentVisitSelection(['grace-1'], visible, 'grace-1', true)).toEqual(['grace-1', 'grace-2']);
});

test('Select All keeps an explicitly selected booking outside the filter without duplicating visits', () => {
  expect(setVisibleParentVisitSelection(['grace-1', 'grace-2'], ['julia-1', 'julia-1'], 'grace-1', true))
    .toEqual(['grace-1', 'grace-2', 'julia-1']);
});

test('Deselect Shown removes only shown visits and cannot remove the current booking', () => {
  expect(setVisibleParentVisitSelection(['grace-1', 'grace-2', 'julia-1'], ['grace-1', 'grace-2'], 'grace-1', false))
    .toEqual(['julia-1', 'grace-1']);
});

test('an empty filter result does not select other bookings and retains the current booking', () => {
  expect(setVisibleParentVisitSelection([], [], 'grace-1', true)).toEqual(['grace-1']);
});

test('filtered Select All corrects Grace visits without changing Julia contacts, receipts or attendance', async () => {
  await db.query('UPDATE camp_registrations SET children=$1::jsonb WHERE id=$2', [JSON.stringify([{ ...child, childName: 'Grace' }]), source]);
  await db.query('UPDATE camp_registrations SET children=$1::jsonb,email=$2 WHERE id=$3', [JSON.stringify([{ childName: 'Julia' }]), 'julia@example.test', other]);
  await db.query(`INSERT INTO camp_registrations(id,registration_number,parent_name,email,phone,children,total_amount,payment_status,qr_code_data)
    SELECT $1,'CR-GRACE-2',parent_name,email,phone,children,total_amount,payment_status,'CR-GRACE-2' FROM camp_registrations WHERE id=$2`, [split, source]);
  const result = await db.query<{ result: typeof filterVisits }>('SELECT camp_parent_visit_candidates($1) AS result', [source]);
  const visits = result.rows[0]?.result || [];
  expect(visits.length).toBe(3);
  const filtered = filterParentVisits(visits, 'Grace');
  const selected = setVisibleParentVisitSelection([source], filtered.map(visit => visit.id), source, true);
  expect((await bulkCorrect(visits.filter(visit => selected.includes(visit.id)))).rows[0]?.result.updated_count).toBe(2);
  expect((await db.query<{ email: string }>('SELECT email FROM camp_registrations WHERE id IN ($1,$2)', [source, split])).rows.map(row => row.email))
    .toEqual([parent.email, parent.email]);
  expect((await db.query<{ email: string }>('SELECT email FROM camp_registrations WHERE id=$1', [other])).rows[0]?.email).toBe('julia@example.test');
  expect((await db.query<{ amount: number; payment_reference: string }>('SELECT amount::float AS amount,payment_reference FROM payments WHERE id=$1', [payment])).rows[0])
    .toEqual({ amount: 5000, payment_reference: 'MPESA-123' });
  expect((await db.query<{ count: number }>('SELECT count(*)::int AS count FROM camp_attendance WHERE registration_id=$1', [source])).rows[0]?.count).toBe(2);
});