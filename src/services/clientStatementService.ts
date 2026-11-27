import { supabase } from '@/integrations/supabase/client';
import { buildClientStatements, StatementSource } from '@/utils/clientStatement';

const fetchRows = async <T>(table: string, columns: string): Promise<T[]> => {
  const rows: T[] = [];
  for (let start = 0; ; start += 1000) {
    const { data, error } = await supabase.from(table as never)
      .select(columns).order('id').range(start, start + 999);
    if (error) throw error;
    const page = (data || []) as unknown as T[];
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
};

/** Fail closed: incomplete finance data must never be labelled available credit. */
export const loadClientLedger = async () => {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error('Sign in to view family balances.');
  const { data: approved, error: accessError } = await supabase.rpc(
    'is_approved_staff' as never, { _user_id: auth.user.id } as never,
  );
  if (accessError || !approved) throw new Error('Family balances require approved staff access.');
  const [registrations, attendance, actionItems, invoices, payments, invoiceItems] = await Promise.all([
    fetchRows<StatementSource['registrations'][number]>('camp_registrations', 'id, registration_number, invoice_number, parent_name, email, phone, camp_type, location, children, total_amount, billing_doc_type, created_at'),
    fetchRows<StatementSource['attendance'][number]>('camp_attendance', 'id, check_in_time, child_name, registration_id'),
    fetchRows<StatementSource['actionItems'][number]>('accounts_action_items', 'id, registration_id, registration_type, child_name, parent_name, email, phone, camp_type, amount_due, amount_paid, status, created_at, updated_at, invoice_id'),
    fetchRows<StatementSource['invoices'][number]>('invoices', 'id, registration_id, registration_type, customer_name, customer_email, invoice_number, due_date, payment_terms, created_at, total_amount, status'),
    fetchRows<StatementSource['payments'][number]>('payments', 'id, registration_id, invoice_id, amount, payment_date, created_at, payment_method, payment_reference, status'),
    fetchRows<NonNullable<StatementSource['invoiceItems']>[number]>('invoice_items', 'id, invoice_id, description, line_total, created_at'),
  ]);
  const source: StatementSource = { registrations, attendance, actionItems, invoices, payments, invoiceItems };
  return { source, statements: buildClientStatements(source) };
};