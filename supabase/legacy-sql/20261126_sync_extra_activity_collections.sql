-- Show extra activities in Pending Collections and keep their invoice/payment balances aligned.
-- Run once in the SQL editor after 20261126_extra_activity_items.sql.

CREATE OR REPLACE FUNCTION public.sync_extra_activity_collection(p_invoice_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_invoice public.invoices%ROWTYPE;
  v_action_id uuid;
  v_child text;
  v_registration_child text;
  v_activities text;
  v_parent text;
  v_email text;
  v_phone text;
  v_due numeric;
  v_paid numeric;
  v_payment_total numeric;
  v_status text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_invoice_id::text, 0));

  SELECT * INTO v_invoice FROM public.invoices WHERE id = p_invoice_id;
  IF NOT FOUND THEN
    DELETE FROM public.accounts_action_items
    WHERE invoice_id = p_invoice_id AND registration_type = 'extra_activity';
    RETURN;
  END IF;
  IF v_invoice.registration_type IS DISTINCT FROM 'extra_activity' THEN RETURN; END IF;

  SELECT
    NULLIF(string_agg(DISTINCT NULLIF(split_part(ii.description, ' — ', 2), ''), ', '), ''),
    NULLIF(string_agg(DISTINCT NULLIF(split_part(ii.description, ' — ', 1), ''), ', '), '')
  INTO v_child, v_activities
  FROM public.invoice_items ii
  WHERE ii.invoice_id = p_invoice_id;

  SELECT
    COALESCE(NULLIF(cr.children->0->>'childName', ''), NULLIF(cr.children->0->>'name', '')),
    cr.parent_name,
    cr.email,
    cr.phone
  INTO v_registration_child, v_parent, v_email, v_phone
  FROM public.camp_registrations cr
  WHERE cr.id = v_invoice.registration_id;

  v_child := COALESCE(v_child, v_registration_child, 'Client');
  v_activities := COALESCE(v_activities, 'Extra activity');
  v_parent := COALESCE(v_parent, v_invoice.customer_name, 'Unknown');
  v_email := COALESCE(v_email, v_invoice.customer_email);
  v_due := GREATEST(COALESCE(v_invoice.total_amount, 0), 0);

  SELECT COALESCE(SUM(p.amount), 0)
  INTO v_payment_total
  FROM public.payments p
  WHERE p.invoice_id = p_invoice_id AND p.status = 'completed';

  v_paid := LEAST(v_due, GREATEST(v_payment_total, CASE WHEN v_invoice.status = 'paid' THEN v_due ELSE 0 END));
  v_status := CASE
    WHEN v_invoice.status = 'cancelled' OR v_due <= 0 THEN 'cancelled'
    WHEN v_paid >= v_due THEN 'completed'
    ELSE 'pending'
  END;

  SELECT a.id INTO v_action_id
  FROM public.accounts_action_items a
  WHERE a.invoice_id = p_invoice_id AND a.registration_type = 'extra_activity'
  ORDER BY a.created_at, a.id
  LIMIT 1;

  IF v_action_id IS NOT NULL THEN
    UPDATE public.accounts_action_items a
    SET registration_id = v_invoice.registration_id,
        child_name = v_child,
        parent_name = v_parent,
        email = v_email,
        phone = v_phone,
        camp_type = v_activities,
        amount_due = v_due,
        amount_paid = v_paid,
        status = v_status,
        invoice_sent = true,
        invoice_sent_at = COALESCE(a.invoice_sent_at, v_invoice.created_at, now()),
        completed_at = CASE WHEN v_status = 'completed' THEN COALESCE(a.completed_at, now()) ELSE NULL END,
        completed_by = CASE WHEN v_status = 'completed' THEN a.completed_by ELSE NULL END,
        updated_at = now()
    WHERE a.id = v_action_id;
  ELSE
    INSERT INTO public.accounts_action_items (
      registration_id, registration_type, child_name, parent_name, email, phone,
      action_type, amount_due, amount_paid, camp_type, status, notes,
      invoice_id, invoice_sent, invoice_sent_at, created_at, updated_at, completed_at
    ) VALUES (
      v_invoice.registration_id, 'extra_activity', v_child, v_parent, v_email, v_phone,
      'invoice_needed', v_due, v_paid, v_activities, v_status,
      'Extra activity invoice ' || v_invoice.invoice_number,
      p_invoice_id, true, COALESCE(v_invoice.created_at, now()),
      COALESCE(v_invoice.created_at, now()), now(),
      CASE WHEN v_status = 'completed' THEN now() ELSE NULL END
    );
  END IF;

  IF v_invoice.status <> 'cancelled' THEN
    UPDATE public.invoices i
    SET status = CASE WHEN v_paid >= v_due AND v_due > 0 THEN 'paid'
                      WHEN i.status = 'draft' THEN 'draft' ELSE 'sent' END,
        updated_at = now()
    WHERE i.id = p_invoice_id
      AND i.status IS DISTINCT FROM CASE WHEN v_paid >= v_due AND v_due > 0 THEN 'paid'
                                         WHEN i.status = 'draft' THEN 'draft' ELSE 'sent' END;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_extra_activity_collection(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_extra_activity_collection(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.sync_extra_activity_collection_from_invoice()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.sync_extra_activity_collection(COALESCE(NEW.id, OLD.id));
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_extra_activity_collection_from_item()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.sync_extra_activity_collection(OLD.invoice_id);
    RETURN OLD;
  END IF;
  PERFORM public.sync_extra_activity_collection(NEW.invoice_id);
  IF TG_OP = 'UPDATE' AND OLD.invoice_id IS DISTINCT FROM NEW.invoice_id THEN
    PERFORM public.sync_extra_activity_collection(OLD.invoice_id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_extra_activity_collection_from_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.invoice_id IS NOT NULL THEN PERFORM public.sync_extra_activity_collection(OLD.invoice_id); END IF;
    RETURN OLD;
  END IF;
  IF NEW.invoice_id IS NOT NULL THEN PERFORM public.sync_extra_activity_collection(NEW.invoice_id); END IF;
  IF TG_OP = 'UPDATE' AND OLD.invoice_id IS DISTINCT FROM NEW.invoice_id AND OLD.invoice_id IS NOT NULL THEN
    PERFORM public.sync_extra_activity_collection(OLD.invoice_id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_extra_activity_collection_on_invoice_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.registration_type = 'extra_activity' THEN
    DELETE FROM public.accounts_action_items
    WHERE invoice_id = OLD.id AND registration_type = 'extra_activity';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS sync_extra_activity_collection_invoice ON public.invoices;
CREATE TRIGGER sync_extra_activity_collection_invoice
AFTER INSERT OR UPDATE OF registration_id, registration_type, customer_name, customer_email, total_amount, status
ON public.invoices FOR EACH ROW EXECUTE FUNCTION public.sync_extra_activity_collection_from_invoice();

DROP TRIGGER IF EXISTS remove_extra_activity_collection_invoice ON public.invoices;
CREATE TRIGGER remove_extra_activity_collection_invoice
BEFORE DELETE ON public.invoices FOR EACH ROW EXECUTE FUNCTION public.remove_extra_activity_collection_on_invoice_delete();

DROP TRIGGER IF EXISTS sync_extra_activity_collection_item_insert ON public.invoice_items;
CREATE TRIGGER sync_extra_activity_collection_item_insert
AFTER INSERT ON public.invoice_items FOR EACH ROW EXECUTE FUNCTION public.sync_extra_activity_collection_from_item();
DROP TRIGGER IF EXISTS sync_extra_activity_collection_item_update ON public.invoice_items;
CREATE TRIGGER sync_extra_activity_collection_item_update
AFTER UPDATE OF invoice_id, description, line_total ON public.invoice_items
FOR EACH ROW EXECUTE FUNCTION public.sync_extra_activity_collection_from_item();
DROP TRIGGER IF EXISTS sync_extra_activity_collection_item_delete ON public.invoice_items;
CREATE TRIGGER sync_extra_activity_collection_item_delete
AFTER DELETE ON public.invoice_items FOR EACH ROW EXECUTE FUNCTION public.sync_extra_activity_collection_from_item();

DROP TRIGGER IF EXISTS sync_extra_activity_collection_payment_insert ON public.payments;
CREATE TRIGGER sync_extra_activity_collection_payment_insert
AFTER INSERT ON public.payments FOR EACH ROW EXECUTE FUNCTION public.sync_extra_activity_collection_from_payment();
DROP TRIGGER IF EXISTS sync_extra_activity_collection_payment_update ON public.payments;
CREATE TRIGGER sync_extra_activity_collection_payment_update
AFTER UPDATE OF invoice_id, amount, status ON public.payments
FOR EACH ROW EXECUTE FUNCTION public.sync_extra_activity_collection_from_payment();
DROP TRIGGER IF EXISTS sync_extra_activity_collection_payment_delete ON public.payments;
CREATE TRIGGER sync_extra_activity_collection_payment_delete
AFTER DELETE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.sync_extra_activity_collection_from_payment();

-- Paying a camp booking must not silently complete its independent activity invoices.
CREATE OR REPLACE FUNCTION public.sync_action_items_on_registration_paid()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.payment_status = 'paid' AND OLD.payment_status IS DISTINCT FROM 'paid' THEN
    UPDATE public.accounts_action_items
    SET status = 'completed', amount_paid = amount_due, completed_at = COALESCE(completed_at, now())
    WHERE registration_id = NEW.id
      AND registration_type IS DISTINCT FROM 'extra_activity'
      AND status IN ('pending', 'in_progress');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_sync_action_items_on_registration_paid ON public.camp_registrations;
CREATE TRIGGER trigger_sync_action_items_on_registration_paid
AFTER UPDATE OF payment_status ON public.camp_registrations
FOR EACH ROW EXECUTE FUNCTION public.sync_action_items_on_registration_paid();

-- Backfill all existing activity invoices, including paid and partially paid ones.
SELECT public.sync_extra_activity_collection(i.id)
FROM public.invoices i
WHERE i.registration_type = 'extra_activity';
