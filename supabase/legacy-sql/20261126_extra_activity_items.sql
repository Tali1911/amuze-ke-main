-- Extra on-ground activities: let every approved staff member (not only Accounts/Admin/CEO)
-- add and remove invoice lines, so coaches and front desk can tag activities from Daily Operations.
-- Run once in the SQL editor, after 20261008_lockdown_registration_finance_rls.sql.

ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invoice_items FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.invoice_items TO authenticated;
GRANT ALL ON public.invoice_items TO service_role;

DROP POLICY IF EXISTS "staff_all" ON public.invoice_items;
CREATE POLICY "staff_all" ON public.invoice_items
  FOR ALL TO authenticated
  USING (public.is_approved_staff(auth.uid()))
  WITH CHECK (public.is_approved_staff(auth.uid()));

CREATE INDEX IF NOT EXISTS idx_invoices_registration_type
  ON public.invoices (registration_id, registration_type);
