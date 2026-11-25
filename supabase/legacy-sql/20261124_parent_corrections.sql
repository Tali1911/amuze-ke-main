-- Apply in the EXISTING hosted project's SQL editor. No public booking policies are changed.
-- Corrections and splits are transactional: any error rolls back every change.
BEGIN;

CREATE OR REPLACE FUNCTION public.assert_parent_correction_staff(p_finance boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id = p.id
    WHERE p.id = auth.uid() AND p.approval_status = 'approved'
      AND r.role::text = ANY(CASE WHEN p_finance THEN ARRAY['admin','ceo','accounts']
        ELSE ARRAY['admin','ceo','accounts','marketing','coach','hr','governance'] END)
  ) THEN RAISE EXCEPTION 'Approved staff access is required; child splitting requires Accounts, Admin or CEO access.';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.assert_parent_correction_staff(boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.validate_camp_parent_details(p_details jsonb)
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF coalesce(length(btrim(p_details->>'parent_name')), 0) NOT BETWEEN 2 AND 255
    OR coalesce(p_details->>'email', '') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    OR length(p_details->>'email') > 255
    OR coalesce(length(btrim(p_details->>'phone')), 0) NOT BETWEEN 7 AND 30
    OR coalesce(p_details->>'phone', '') !~ '^\+?[0-9 ()-]+$'
  THEN RAISE EXCEPTION 'Enter a valid parent name, email and phone number.'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.validate_camp_parent_details(jsonb) FROM PUBLIC, anon, authenticated;

-- Sync exact registration links only; never match on the shared company contact.
CREATE OR REPLACE FUNCTION public.sync_corrected_camp_contacts()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE invoice_ids uuid[];
BEGIN
  IF (NEW.parent_name, NEW.email, NEW.phone) IS NOT DISTINCT FROM (OLD.parent_name, OLD.email, OLD.phone) THEN RETURN NEW; END IF;
  SELECT array_agg(DISTINCT id) INTO invoice_ids FROM (
    SELECT i.id FROM public.invoices i WHERE i.registration_id = NEW.id
    UNION SELECT a.invoice_id FROM public.accounts_action_items a WHERE a.registration_id = NEW.id AND a.invoice_id IS NOT NULL
    UNION SELECT p.invoice_id FROM public.payments p WHERE p.registration_id = NEW.id AND p.invoice_id IS NOT NULL
  ) linked;
  -- A single customer header cannot represent unrelated households. Fail rather than silently mislabel it.
  IF EXISTS (
    SELECT 1 FROM public.invoices i WHERE i.id = ANY(invoice_ids) AND i.registration_id IS NOT NULL AND i.registration_id <> NEW.id
    UNION ALL SELECT 1 FROM public.accounts_action_items a WHERE a.invoice_id = ANY(invoice_ids) AND a.registration_id <> NEW.id
    UNION ALL SELECT 1 FROM public.payments p WHERE p.invoice_id = ANY(invoice_ids) AND p.registration_id <> NEW.id
  ) THEN RAISE EXCEPTION 'This booking shares an invoice with another booking. Accounts must separate or reissue that invoice before correcting this parent.'; END IF;
  UPDATE public.accounts_action_items SET parent_name = NEW.parent_name, email = NEW.email, phone = NEW.phone, updated_at = now()
    WHERE registration_id = NEW.id;
  UPDATE public.payments SET customer_name = NEW.parent_name WHERE registration_id = NEW.id;
  UPDATE public.invoices SET customer_name = NEW.parent_name, customer_email = NEW.email, updated_at = now()
    WHERE id = ANY(invoice_ids);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.sync_corrected_camp_contacts() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trigger_sync_corrected_camp_contacts ON public.camp_registrations;
CREATE TRIGGER trigger_sync_corrected_camp_contacts AFTER UPDATE OF parent_name, email, phone
  ON public.camp_registrations FOR EACH ROW EXECUTE FUNCTION public.sync_corrected_camp_contacts();

CREATE OR REPLACE FUNCTION public.correct_camp_parent(p_registration_id uuid, p_details jsonb, p_expected_updated_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE reg public.camp_registrations;
BEGIN
  PERFORM public.assert_parent_correction_staff(false);
  PERFORM public.validate_camp_parent_details(p_details);
  SELECT * INTO reg FROM public.camp_registrations WHERE id = p_registration_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registration not found.'; END IF;
  IF reg.updated_at IS DISTINCT FROM p_expected_updated_at THEN RAISE EXCEPTION 'This booking changed. Close and reopen its details before saving.'; END IF;
  UPDATE public.camp_registrations SET parent_name = btrim(p_details->>'parent_name'),
    email = lower(btrim(p_details->>'email')), phone = btrim(p_details->>'phone'), updated_at = now(),
    admin_notes = concat_ws(E'\n', nullif(admin_notes, ''), format('[%s] Parent contacts corrected by %s (previous parent: %s).', now(), auth.uid(), reg.parent_name))
    WHERE id = p_registration_id RETURNING * INTO reg;
  RETURN to_jsonb(reg);
END $$;
REVOKE ALL ON FUNCTION public.correct_camp_parent(uuid,jsonb,timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.correct_camp_parent(uuid,jsonb,timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION public.split_camp_child(
  p_registration_id uuid, p_child_index integer, p_details jsonb, p_allocations jsonb,
  p_new_id uuid, p_registration_number text, p_expected_updated_at timestamptz, p_expected_child jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  reg public.camp_registrations; new_reg public.camp_registrations; pay public.payments;
  child jsonb; remaining jsonb; entry record; moved numeric := 0; share numeric;
  child_total numeric; child_discount numeric; paid_total numeric; ids uuid[]; target uuid; target_paid numeric;
  net numeric; row_item record; allocated numeric; credit_remaining numeric;
BEGIN
  PERFORM public.assert_parent_correction_staff(true);
  PERFORM public.validate_camp_parent_details(p_details);
  SELECT * INTO reg FROM public.camp_registrations WHERE id = p_registration_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registration not found.'; END IF;
  IF reg.updated_at IS DISTINCT FROM p_expected_updated_at THEN RAISE EXCEPTION 'This booking changed. Close and reopen its details before splitting.'; END IF;
  IF jsonb_array_length(reg.children::jsonb) < 2 OR p_child_index IS NULL OR p_child_index < 0 OR p_child_index >= jsonb_array_length(reg.children::jsonb)
    THEN RAISE EXCEPTION 'Choose a child from a booking with at least two children.'; END IF;
  child := reg.children::jsonb->p_child_index;
  IF child IS DISTINCT FROM p_expected_child THEN RAISE EXCEPTION 'The selected child changed. Reopen this booking.'; END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(reg.children::jsonb) c WHERE c->>'childName' = child->>'childName') <> 1
    THEN RAISE EXCEPTION 'Children with identical names require a manual attendance review before splitting.'; END IF;
  IF EXISTS (SELECT 1 FROM public.invoices WHERE registration_id = reg.id)
    OR EXISTS (SELECT 1 FROM public.accounts_action_items WHERE registration_id = reg.id AND invoice_id IS NOT NULL)
    OR EXISTS (SELECT 1 FROM public.payments WHERE registration_id = reg.id AND invoice_id IS NOT NULL)
    THEN RAISE EXCEPTION 'Accounts must separate or reissue existing invoices before splitting this booking.'; END IF;
  PERFORM 1 FROM public.payments WHERE registration_id = reg.id ORDER BY id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.payments WHERE registration_id = reg.id AND source NOT IN ('manual','ground_registration','camp_registration','pending_collections'))
    OR EXISTS (SELECT 1 FROM public.payments WHERE registration_id = reg.id AND (source IS NULL OR status IS DISTINCT FROM 'completed' OR notes ILIKE '%paystack%' OR payment_reference ILIKE 'AMU-%'))
    THEN RAISE EXCEPTION 'Online or unclassified payments require an accounts review before splitting. Their original verification references have not been changed.'; END IF;
  SELECT coalesce(sum(amount), 0) INTO paid_total FROM public.payments WHERE registration_id = reg.id AND status = 'completed';
  IF reg.payment_status <> 'unpaid' AND paid_total = 0 THEN RAISE EXCEPTION 'This booking has a paid status without payment records. Accounts must reconcile the payment first.'; END IF;
  child_total := (child->>'price')::numeric;
  IF child_total IS NULL OR child_total < 0 OR reg.total_amount <= 0
    OR abs((SELECT sum((c->>'price')::numeric) FROM jsonb_array_elements(reg.children::jsonb) c) - reg.total_amount) > 0.01
    THEN RAISE EXCEPTION 'Child prices do not match the booking total. Accounts must reconcile them first.'; END IF;
  remaining := reg.children::jsonb - p_child_index;
  child_discount := round(coalesce(reg.discount_amount, 0) * child_total / reg.total_amount, 2);
  IF jsonb_typeof(p_allocations) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid payment allocations.'; END IF;
  FOR entry IN SELECT * FROM jsonb_each_text(p_allocations) LOOP
    SELECT * INTO pay FROM public.payments WHERE id = entry.key::uuid AND registration_id = reg.id;
    IF NOT FOUND THEN RAISE EXCEPTION 'An allocated payment no longer belongs to this booking.'; END IF;
    share := entry.value::numeric;
    IF share IS NULL OR share < 0 OR share > pay.amount OR share <> round(share, 2) OR share::text IN ('NaN','Infinity','-Infinity')
      THEN RAISE EXCEPTION 'Each allocation must be between zero and the receipt amount, with at most two decimal places.'; END IF;
    IF share > 0 AND pay.status <> 'completed' THEN RAISE EXCEPTION 'Only completed staff payments can be allocated.'; END IF;
    moved := moved + share;
  END LOOP;
  IF p_new_id IS NULL OR p_new_id = reg.id OR p_registration_number !~ '^CR-[A-Z0-9]+-[A-Z0-9]+$'
    THEN RAISE EXCEPTION 'A unique new registration number is required.'; END IF;
  -- Clone session/consent/location metadata; remove old ownership and document references.
  new_reg := jsonb_populate_record(NULL::public.camp_registrations, to_jsonb(reg) || jsonb_build_object(
    'id', p_new_id, 'registration_number', p_registration_number, 'children', jsonb_build_array(child),
    'parent_name', btrim(p_details->>'parent_name'), 'email', lower(btrim(p_details->>'email')), 'phone', btrim(p_details->>'phone'),
    'emergency_contact', btrim(p_details->>'phone'), 'created_by', NULL, 'qr_code_data', p_registration_number,
    'total_amount', child_total, 'discount_amount', child_discount, 'discount_id', NULL,
    'payment_status', 'unpaid', 'payment_method', 'pending', 'payment_reference', NULL,
    'quote_number', 'QUO-' || p_registration_number, 'invoice_number', NULL, 'billing_doc_type', 'quotation',
    'converted_to_invoice_at', NULL, 'updated_at', now(),
    'admin_notes', format('[%s] Child reassigned from %s by %s; allocated staff payments KES %s.', now(), reg.registration_number, auth.uid(), moved)
  ));
  INSERT INTO public.camp_registrations SELECT (new_reg).*;
  UPDATE public.camp_attendance SET registration_id = p_new_id WHERE registration_id = reg.id AND child_name = child->>'childName';
  UPDATE public.accounts_action_items SET registration_id = p_new_id, parent_name = new_reg.parent_name,
    email = new_reg.email, phone = new_reg.phone, updated_at = now() WHERE registration_id = reg.id AND child_name = child->>'childName';
  FOR entry IN SELECT * FROM jsonb_each_text(p_allocations) LOOP
    share := entry.value::numeric;
    IF share = 0 THEN CONTINUE; END IF;
    SELECT * INTO pay FROM public.payments WHERE id = entry.key::uuid AND registration_id = reg.id;
    IF share = pay.amount THEN
      UPDATE public.payments SET registration_id = p_new_id, customer_name = new_reg.parent_name,
        notes = concat_ws(E'\n', nullif(notes, ''), 'Reassigned by ' || auth.uid() || ' from ' || reg.registration_number) WHERE id = pay.id;
    ELSE
      UPDATE public.payments SET amount = amount - share,
        notes = concat_ws(E'\n', nullif(notes, ''), format('KES %s allocated to %s by %s.', share, p_registration_number, auth.uid())) WHERE id = pay.id;
      pay := jsonb_populate_record(pay, jsonb_build_object('id', gen_random_uuid(), 'registration_id', p_new_id,
        'amount', share, 'customer_name', new_reg.parent_name,
        'notes', concat_ws(E'\n', nullif(pay.notes, ''), 'Allocated from receipt ' || pay.id || ' by ' || auth.uid())));
      INSERT INTO public.payments SELECT (pay).*;
    END IF;
  END LOOP;
  UPDATE public.camp_registrations SET children = remaining, total_amount = total_amount - child_total,
    discount_amount = coalesce(discount_amount, 0) - child_discount, updated_at = now(),
    admin_notes = concat_ws(E'\n', nullif(admin_notes, ''), format('[%s] %s reassigned to %s by %s; payment allocation KES %s.', now(), child->>'childName', p_registration_number, auth.uid(), moved))
    WHERE id = reg.id;
  ids := ARRAY[reg.id, p_new_id];
  FOREACH target IN ARRAY ids LOOP
    target_paid := CASE WHEN target = p_new_id THEN moved ELSE paid_total - moved END;
    SELECT greatest(0, total_amount - coalesce(discount_amount, 0)) INTO net FROM public.camp_registrations WHERE id = target;
    UPDATE public.camp_registrations SET payment_status = CASE WHEN target_paid <= 0 THEN 'unpaid' WHEN target_paid >= net THEN 'paid' ELSE 'partial' END,
      payment_reference = (SELECT payment_reference FROM public.payments WHERE registration_id = target AND status = 'completed' ORDER BY payment_date DESC, id LIMIT 1),
      payment_method = CASE WHEN target_paid <= 0 THEN 'pending' ELSE coalesce((SELECT CASE WHEN payment_method = 'cash' THEN 'cash_ground' ELSE payment_method END
        FROM public.payments WHERE registration_id = target AND status = 'completed' ORDER BY payment_date DESC, id LIMIT 1), 'pending') END,
      billing_doc_type = CASE WHEN target_paid > 0 AND target_paid >= net THEN 'paid' WHEN EXISTS (SELECT 1 FROM public.camp_attendance WHERE registration_id = target) THEN 'invoice' ELSE 'quotation' END,
      invoice_number = CASE WHEN target_paid > 0 OR EXISTS (SELECT 1 FROM public.camp_attendance WHERE registration_id = target) THEN coalesce(invoice_number, 'INV-' || registration_number) ELSE NULL END,
      converted_to_invoice_at = (SELECT min(check_in_time) FROM public.camp_attendance WHERE registration_id = target)
      WHERE id = target;
    -- Allocate credits chronologically without rounding drift or duplicating a payment across visits.
    credit_remaining := target_paid;
    FOR row_item IN SELECT * FROM public.accounts_action_items WHERE registration_id = target AND status <> 'cancelled' ORDER BY created_at, id FOR UPDATE LOOP
      allocated := least(greatest(0, row_item.amount_due), credit_remaining);
      UPDATE public.accounts_action_items SET amount_paid = allocated,
        status = CASE WHEN allocated >= amount_due THEN 'completed' ELSE 'pending' END,
        completed_at = CASE WHEN allocated >= amount_due THEN coalesce(completed_at, now()) ELSE NULL END,
        completed_by = CASE WHEN allocated >= amount_due THEN completed_by ELSE NULL END, updated_at = now() WHERE id = row_item.id;
      credit_remaining := credit_remaining - allocated;
    END LOOP;
  END LOOP;
  SELECT * INTO reg FROM public.camp_registrations WHERE id = reg.id;
  SELECT * INTO new_reg FROM public.camp_registrations WHERE id = p_new_id;
  RETURN jsonb_build_object('source', to_jsonb(reg), 'split', to_jsonb(new_reg));
END $$;
REVOKE ALL ON FUNCTION public.split_camp_child(uuid,integer,jsonb,jsonb,uuid,text,timestamptz,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.split_camp_child(uuid,integer,jsonb,jsonb,uuid,text,timestamptz,jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;