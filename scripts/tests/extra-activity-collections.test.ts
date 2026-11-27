import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const registrationId = '20000000-0000-4000-8000-000000000001';
const invoiceId = '40000000-0000-4000-8000-000000000001';
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE camp_registrations (
      id uuid PRIMARY KEY, parent_name text, email text, phone text, children jsonb, payment_status text DEFAULT 'unpaid'
    );
    CREATE TABLE invoices (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invoice_number text, registration_id uuid,
      registration_type text, customer_name text, customer_email text, total_amount numeric DEFAULT 0,
      status text DEFAULT 'sent', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
    );
    CREATE TABLE invoice_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invoice_id uuid REFERENCES invoices(id) ON DELETE CASCADE,
      description text, line_total numeric DEFAULT 0
    );
    CREATE TABLE payments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invoice_id uuid REFERENCES invoices(id) ON DELETE CASCADE,
      amount numeric, status text DEFAULT 'completed'
    );
    CREATE TABLE accounts_action_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), registration_id uuid, registration_type text,
      child_name text, parent_name text, email text, phone text, action_type text,
      amount_due numeric DEFAULT 0, amount_paid numeric DEFAULT 0, camp_type text, status text,
      notes text, invoice_id uuid REFERENCES invoices(id), invoice_sent boolean,
      invoice_sent_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz,
      completed_at timestamptz, completed_by uuid
    );
  `);
  await db.exec(await readFile(new URL('../../supabase/legacy-sql/20261126_sync_extra_activity_collections.sql', import.meta.url), 'utf8'));
}, 30000);

beforeEach(async () => {
  await db.exec('TRUNCATE payments, invoice_items, accounts_action_items, invoices, camp_registrations CASCADE');
  await db.query(`INSERT INTO camp_registrations(id, parent_name, email, phone, children)
    VALUES ($1, 'Maureen T', 'maureen@example.test', '0700000001', $2)`, [
    registrationId,
    JSON.stringify([{ childName: 'Malik Amani' }]),
  ]);
  await db.query(`INSERT INTO invoices(id, invoice_number, registration_id, registration_type, customer_name, customer_email, total_amount)
    VALUES ($1, 'INV-2026-0001', $2, 'extra_activity', 'Maureen T', 'maureen@example.test', 0)`, [invoiceId, registrationId]);
});

afterAll(async () => { await db?.close(); });

interface CollectionRow {
  child_name: string;
  camp_type: string;
  registration_type: string;
  amount_due: string;
  amount_paid: string;
  status: string;
  invoice_sent: boolean;
}

const collection = async () => (await db.query<CollectionRow>(
  'SELECT * FROM accounts_action_items WHERE invoice_id=$1 AND registration_type=$2', [invoiceId, 'extra_activity'],
)).rows[0];

test('backfill names the collection Malik Amani — Horse Riding with its invoice and balance', async () => {
  await db.query("UPDATE invoices SET total_amount=2000 WHERE id=$1", [invoiceId]);
  await db.query("INSERT INTO invoice_items(invoice_id,description,line_total) VALUES ($1,'Horse Riding — Malik Amani',2000)", [invoiceId]);
  const item = await collection();
  expect(item).toMatchObject({
    child_name: 'Malik Amani', camp_type: 'Horse Riding', registration_type: 'extra_activity',
    amount_due: '2000', amount_paid: '0', status: 'pending', invoice_sent: true,
  });
});

test('a stand-alone walk-in activity preserves the typed child name', async () => {
  await db.query("UPDATE invoices SET registration_id=NULL, customer_name='New Client', customer_email='new@example.test', total_amount=1000 WHERE id=$1", [invoiceId]);
  await db.query("INSERT INTO invoice_items(invoice_id,description,line_total) VALUES ($1,'Painting — Julia',1000)", [invoiceId]);
  expect(await collection()).toMatchObject({ child_name: 'Julia', camp_type: 'Painting', parent_name: 'New Client', amount_due: '1000' });
});

test('adding a second activity updates the same invoice collection instead of creating a duplicate', async () => {
  await db.query("INSERT INTO invoice_items(invoice_id,description,line_total) VALUES ($1,'Horse Riding — Malik Amani',2000)", [invoiceId]);
  await db.query("UPDATE invoices SET total_amount=3500 WHERE id=$1", [invoiceId]);
  await db.query("INSERT INTO invoice_items(invoice_id,description,line_total) VALUES ($1,'Mountain Biking — Malik Amani',1500)", [invoiceId]);
  const result = await db.query<CollectionRow>('SELECT * FROM accounts_action_items WHERE invoice_id=$1', [invoiceId]);
  expect(result.rows).toHaveLength(1);
  expect(result.rows[0].camp_type).toContain('Horse Riding');
  expect(result.rows[0].camp_type).toContain('Mountain Biking');
  expect(Number(result.rows[0].amount_due)).toBe(3500);
});

test('a partial activity payment updates only the activity collection and invoice', async () => {
  await db.query("INSERT INTO invoice_items(invoice_id,description,line_total) VALUES ($1,'Horse Riding — Malik Amani',2000)", [invoiceId]);
  await db.query("UPDATE invoices SET total_amount=2000 WHERE id=$1", [invoiceId]);
  await db.query("INSERT INTO payments(invoice_id,amount,status) VALUES ($1,500,'completed')", [invoiceId]);
  const item = await collection();
  expect(Number(item.amount_paid)).toBe(500);
  expect(item.status).toBe('pending');
  expect((await db.query<{ payment_status: string }>('SELECT payment_status FROM camp_registrations WHERE id=$1', [registrationId])).rows[0].payment_status).toBe('unpaid');
  expect((await db.query<{ status: string }>('SELECT status FROM invoices WHERE id=$1', [invoiceId])).rows[0].status).toBe('sent');
});

test('full activity payment completes the collection without completing a camp collection', async () => {
  await db.query("INSERT INTO invoice_items(invoice_id,description,line_total) VALUES ($1,'Horse Riding — Malik Amani',2000)", [invoiceId]);
  await db.query("UPDATE invoices SET total_amount=2000 WHERE id=$1", [invoiceId]);
  await db.query("INSERT INTO accounts_action_items(registration_id,registration_type,child_name,parent_name,action_type,amount_due,amount_paid,status) VALUES ($1,'camp','Malik Amani','Maureen T','invoice_needed',2500,0,'pending')", [registrationId]);
  await db.query("INSERT INTO payments(invoice_id,amount,status) VALUES ($1,2000,'completed')", [invoiceId]);
  expect((await collection()).status).toBe('completed');
  expect((await db.query<{ status: string }>("SELECT status FROM accounts_action_items WHERE registration_type='camp'")).rows[0].status).toBe('pending');
  expect((await db.query<{ status: string }>('SELECT status FROM invoices WHERE id=$1', [invoiceId])).rows[0].status).toBe('paid');
});

test('marking camp paid excludes the independent activity collection', async () => {
  await db.query("INSERT INTO invoice_items(invoice_id,description,line_total) VALUES ($1,'Horse Riding — Malik Amani',2000)", [invoiceId]);
  await db.query("UPDATE invoices SET total_amount=2000 WHERE id=$1", [invoiceId]);
  await db.query("INSERT INTO accounts_action_items(registration_id,registration_type,child_name,parent_name,action_type,amount_due,amount_paid,status) VALUES ($1,'camp','Malik Amani','Maureen T','invoice_needed',2500,0,'pending')", [registrationId]);
  await db.query("UPDATE camp_registrations SET payment_status='paid' WHERE id=$1", [registrationId]);
  expect((await collection()).status).toBe('pending');
  expect((await db.query<{ status: string }>("SELECT status FROM accounts_action_items WHERE registration_type='camp'")).rows[0].status).toBe('completed');
});

test('removing an empty activity invoice removes its collection', async () => {
  await db.query("INSERT INTO invoice_items(invoice_id,description,line_total) VALUES ($1,'Horse Riding — Malik Amani',2000)", [invoiceId]);
  expect(await collection()).toBeDefined();
  await db.query('DELETE FROM invoices WHERE id=$1', [invoiceId]);
  expect(await collection()).toBeUndefined();
});
