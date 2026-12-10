-- Inventory, matched to the Master Inventory Register and the check-out / return rules:
-- every check-out names who was given the items, a check-in is a return against one check-out at its
-- location, and damaged returns stay on record against that person. Bulk saves also keep the
-- register's category and unit. Run after 20261210_inventory_conditions.sql. Safe to run more than once.

-- 1. Columns ---------------------------------------------------------------------------------
ALTER TABLE public.inventory_transactions
  ADD COLUMN IF NOT EXISTS assigned_to text,
  ADD COLUMN IF NOT EXISTS expects_return boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS checkout_id uuid REFERENCES public.inventory_transactions(id),
  -- How much of the check-out a return or a close accounts for.
  ADD COLUMN IF NOT EXISTS settled_qty numeric CHECK (settled_qty IS NULL OR settled_qty > 0),
  ADD COLUMN IF NOT EXISTS returned_bad numeric CHECK (returned_bad IS NULL OR returned_bad >= 0);
CREATE INDEX IF NOT EXISTS inventory_transactions_checkout_idx ON public.inventory_transactions (checkout_id);

ALTER TABLE public.inventory_transactions DROP CONSTRAINT IF EXISTS inventory_transactions_kind_check;
ALTER TABLE public.inventory_transactions ADD CONSTRAINT inventory_transactions_kind_check
  CHECK (kind IN ('in', 'out', 'adjust', 'transfer_in', 'transfer_out', 'return', 'close'));

-- 2. Check out now needs the person, a typed reason for "Other" and a note for damage -----------
DROP FUNCTION IF EXISTS public.inventory_move(uuid, uuid, text, numeric, text, numeric, text, text, text, text);
CREATE OR REPLACE FUNCTION public.inventory_move(
  p_item uuid, p_location uuid, p_kind text, p_quantity numeric,
  p_reason text DEFAULT NULL, p_unit_cost numeric DEFAULT NULL, p_supplier text DEFAULT NULL,
  p_reference text DEFAULT NULL, p_note text DEFAULT NULL, p_name text DEFAULT NULL,
  p_assigned_to text DEFAULT NULL
) RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_item public.inventory_items%ROWTYPE;
  v_current numeric;
  v_neutral numeric;
  v_bad numeric;
  v_good numeric;
  v_take numeric;
  v_total numeric;
  v_delta numeric;
  v_new numeric;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_approved_staff(auth.uid()) THEN
    RAISE EXCEPTION 'INVENTORY_NOT_ALLOWED: staff only';
  END IF;
  IF p_kind NOT IN ('in', 'out', 'adjust') THEN
    RAISE EXCEPTION 'INVENTORY_BAD_KIND';
  END IF;
  IF p_quantity IS NULL OR p_quantity < 0 OR (p_kind <> 'adjust' AND p_quantity = 0) THEN
    RAISE EXCEPTION 'INVENTORY_BAD_QUANTITY: enter a quantity above zero';
  END IF;
  IF p_kind = 'out' AND coalesce(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'INVENTORY_REASON_REQUIRED: choose a reason';
  END IF;
  IF p_kind = 'out' AND coalesce(trim(p_assigned_to), '') = '' THEN
    RAISE EXCEPTION 'INVENTORY_ASSIGNEE_REQUIRED: say who the items were given to';
  END IF;
  -- "Other" must be sent as "Other: <what staff typed>".
  IF p_kind = 'out' AND trim(p_reason) ~* '^other\s*:?\s*$' THEN
    RAISE EXCEPTION 'INVENTORY_REASON_REQUIRED: type the reason for "Other"';
  END IF;
  IF p_kind = 'out' AND trim(p_reason) = 'Damaged / worn out' AND coalesce(trim(p_note), '') = '' THEN
    RAISE EXCEPTION 'INVENTORY_NOTE_REQUIRED: add a note describing the damage';
  END IF;
  IF p_kind = 'adjust' AND coalesce(trim(p_note), '') = '' THEN
    RAISE EXCEPTION 'INVENTORY_NOTE_REQUIRED: add a note explaining the count';
  END IF;

  SELECT * INTO v_item FROM public.inventory_items WHERE id = p_item AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVENTORY_ITEM_MISSING'; END IF;
  PERFORM 1 FROM public.inventory_locations WHERE id = p_location AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVENTORY_LOCATION_MISSING'; END IF;

  INSERT INTO public.inventory_stock (item_id, location_id) VALUES (p_item, p_location)
    ON CONFLICT DO NOTHING;
  SELECT quantity, qty_neutral, qty_bad INTO v_current, v_neutral, v_bad FROM public.inventory_stock
    WHERE item_id = p_item AND location_id = p_location FOR UPDATE;

  v_delta := CASE p_kind WHEN 'in' THEN p_quantity WHEN 'out' THEN -p_quantity ELSE p_quantity - v_current END;
  v_new := v_current + v_delta;
  IF v_new < 0 THEN
    RAISE EXCEPTION 'INVENTORY_INSUFFICIENT: only % % at this location', v_current, v_item.unit;
  END IF;

  IF p_kind = 'out' THEN
    v_good := v_current - v_neutral - v_bad;
    IF trim(p_reason) = 'Damaged / worn out' THEN
      -- Damaged stock leaves the Bad pile first, then Neutral, then Good.
      v_take := least(v_bad, p_quantity);
      v_bad := v_bad - v_take;
      v_neutral := v_neutral - least(v_neutral, p_quantity - v_take);
    ELSE
      -- Everything else uses up Good first, then Neutral, then Bad.
      v_take := least(v_good, p_quantity);
      v_bad := v_bad - greatest(p_quantity - v_take - v_neutral, 0);
      v_neutral := v_neutral - least(v_neutral, p_quantity - v_take);
    END IF;
  ELSIF p_kind = 'adjust' THEN
    v_bad := least(v_bad, v_new);
    v_neutral := least(v_neutral, v_new - v_bad);
  END IF;

  IF p_kind = 'in' AND p_unit_cost IS NOT NULL AND p_unit_cost >= 0 THEN
    SELECT coalesce(sum(quantity), 0) INTO v_total FROM public.inventory_stock WHERE item_id = p_item;
    UPDATE public.inventory_items
      SET avg_cost = round((v_total * avg_cost + p_quantity * p_unit_cost) / (v_total + p_quantity), 2),
          supplier = coalesce(nullif(trim(p_supplier), ''), supplier),
          updated_at = now()
      WHERE id = p_item;
  END IF;

  UPDATE public.inventory_stock
    SET quantity = v_new, qty_neutral = v_neutral, qty_bad = v_bad, updated_at = now(),
        last_counted_at = CASE WHEN p_kind = 'adjust' THEN now() ELSE last_counted_at END
    WHERE item_id = p_item AND location_id = p_location;
  INSERT INTO public.inventory_transactions
    (item_id, location_id, kind, reason, quantity, balance_after, neutral_after, bad_after, unit_cost, supplier, reference, note, logged_by, logged_by_name, assigned_to, expects_return)
  VALUES
    (p_item, p_location, p_kind, nullif(trim(p_reason), ''), v_delta, v_new, v_neutral, v_bad,
     CASE WHEN p_kind = 'in' THEN p_unit_cost END, nullif(trim(p_supplier), ''),
     nullif(trim(p_reference), ''), nullif(trim(p_note), ''), auth.uid(), nullif(trim(p_name), ''),
     CASE WHEN p_kind = 'out' THEN trim(p_assigned_to) END,
     -- Written-off stock is not expected back; everything else is.
     p_kind = 'out' AND trim(p_reason) NOT IN ('Lost', 'Damaged / worn out'));
  RETURN v_new;
END $$;
REVOKE ALL ON FUNCTION public.inventory_move(uuid, uuid, text, numeric, text, numeric, text, text, text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.inventory_move(uuid, uuid, text, numeric, text, numeric, text, text, text, text, text) TO authenticated, service_role;

-- 3. Check in: a return against one check-out, at the location it left from ---------------------
CREATE OR REPLACE FUNCTION public.inventory_return(
  p_checkout uuid, p_good numeric, p_bad numeric,
  p_reason text DEFAULT NULL, p_note text DEFAULT NULL, p_name text DEFAULT NULL
) RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_out public.inventory_transactions%ROWTYPE;
  v_settled numeric;
  v_outstanding numeric;
  v_good numeric := coalesce(p_good, 0);
  v_bad numeric := coalesce(p_bad, 0);
  v_stock public.inventory_stock%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_approved_staff(auth.uid()) THEN
    RAISE EXCEPTION 'INVENTORY_NOT_ALLOWED: staff only';
  END IF;
  IF v_good < 0 OR v_bad < 0 OR v_good + v_bad <= 0 THEN
    RAISE EXCEPTION 'INVENTORY_BAD_QUANTITY: enter how many came back';
  END IF;
  -- Locking the check-out row stops two returns counting the same items.
  SELECT * INTO v_out FROM public.inventory_transactions WHERE id = p_checkout FOR UPDATE;
  IF NOT FOUND OR v_out.kind <> 'out' OR NOT v_out.expects_return THEN
    RAISE EXCEPTION 'INVENTORY_NO_CHECKOUT: items can only be checked in against a check-out';
  END IF;
  SELECT coalesce(sum(settled_qty), 0) INTO v_settled FROM public.inventory_transactions WHERE checkout_id = p_checkout;
  v_outstanding := abs(v_out.quantity) - v_settled;
  IF v_good + v_bad > v_outstanding THEN
    RAISE EXCEPTION 'INVENTORY_OVER_RETURN: only % still expected back', v_outstanding;
  END IF;
  IF v_bad > 0 AND coalesce(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'INVENTORY_REASON_REQUIRED: give the reason for the damage or wear';
  END IF;

  INSERT INTO public.inventory_stock (item_id, location_id) VALUES (v_out.item_id, v_out.location_id)
    ON CONFLICT DO NOTHING;
  SELECT * INTO v_stock FROM public.inventory_stock
    WHERE item_id = v_out.item_id AND location_id = v_out.location_id FOR UPDATE;
  UPDATE public.inventory_stock
    SET quantity = v_stock.quantity + v_good + v_bad, qty_bad = v_stock.qty_bad + v_bad, updated_at = now()
    WHERE item_id = v_out.item_id AND location_id = v_out.location_id;
  INSERT INTO public.inventory_transactions
    (item_id, location_id, kind, reason, quantity, balance_after, neutral_after, bad_after, note,
     logged_by, logged_by_name, assigned_to, checkout_id, settled_qty, returned_bad)
  VALUES
    (v_out.item_id, v_out.location_id, 'return', CASE WHEN v_bad > 0 THEN trim(p_reason) END, v_good + v_bad,
     v_stock.quantity + v_good + v_bad, v_stock.qty_neutral, v_stock.qty_bad + v_bad, nullif(trim(p_note), ''),
     auth.uid(), nullif(trim(p_name), ''), v_out.assigned_to, p_checkout, v_good + v_bad, v_bad);
  RETURN v_outstanding - v_good - v_bad;
END $$;
REVOKE ALL ON FUNCTION public.inventory_return(uuid, numeric, numeric, text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.inventory_return(uuid, numeric, numeric, text, text, text) TO authenticated, service_role;

-- 4. Close a check-out whose items were used up and will not come back --------------------------
CREATE OR REPLACE FUNCTION public.inventory_close_checkout(
  p_checkout uuid, p_note text, p_name text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_out public.inventory_transactions%ROWTYPE;
  v_outstanding numeric;
  v_stock public.inventory_stock%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_approved_staff(auth.uid()) THEN
    RAISE EXCEPTION 'INVENTORY_NOT_ALLOWED: staff only';
  END IF;
  IF coalesce(trim(p_note), '') = '' THEN
    RAISE EXCEPTION 'INVENTORY_NOTE_REQUIRED: say why the items are not coming back';
  END IF;
  SELECT * INTO v_out FROM public.inventory_transactions WHERE id = p_checkout FOR UPDATE;
  IF NOT FOUND OR v_out.kind <> 'out' OR NOT v_out.expects_return THEN
    RAISE EXCEPTION 'INVENTORY_NO_CHECKOUT: that check-out was not found';
  END IF;
  SELECT abs(v_out.quantity) - coalesce(sum(settled_qty), 0) INTO v_outstanding
    FROM public.inventory_transactions WHERE checkout_id = p_checkout;
  IF v_outstanding <= 0 THEN
    RAISE EXCEPTION 'INVENTORY_NO_CHECKOUT: nothing is still expected back';
  END IF;
  SELECT * INTO v_stock FROM public.inventory_stock
    WHERE item_id = v_out.item_id AND location_id = v_out.location_id;
  INSERT INTO public.inventory_transactions
    (item_id, location_id, kind, reason, quantity, balance_after, neutral_after, bad_after, note,
     logged_by, logged_by_name, assigned_to, checkout_id, settled_qty)
  VALUES
    (v_out.item_id, v_out.location_id, 'close', 'Used up, not returning', 0, coalesce(v_stock.quantity, 0),
     coalesce(v_stock.qty_neutral, 0), coalesce(v_stock.qty_bad, 0), trim(p_note),
     auth.uid(), nullif(trim(p_name), ''), v_out.assigned_to, p_checkout, v_outstanding);
END $$;
REVOKE ALL ON FUNCTION public.inventory_close_checkout(uuid, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.inventory_close_checkout(uuid, text, text) TO authenticated, service_role;

-- 5. Bulk count keeps the register's category and unit ------------------------------------------
-- p_rows: [{ item_id?, name, quantity, neutral, bad, unit?, category?, price?, description? }]
CREATE OR REPLACE FUNCTION public.inventory_bulk_count(
  p_location uuid, p_rows jsonb, p_note text DEFAULT NULL, p_name text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_row jsonb;
  v_item uuid;
  v_label text;
  v_qty numeric;
  v_neutral numeric;
  v_bad numeric;
  v_price numeric;
  v_stock public.inventory_stock%ROWTYPE;
  v_seen uuid[] := '{}';
  v_batch uuid := gen_random_uuid();
  v_created int := 0;
  v_changed int := 0;
  v_unchanged int := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_approved_staff(auth.uid()) THEN
    RAISE EXCEPTION 'INVENTORY_NOT_ALLOWED: staff only';
  END IF;
  PERFORM 1 FROM public.inventory_locations WHERE id = p_location AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVENTORY_LOCATION_MISSING'; END IF;
  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) = 0 THEN
    RAISE EXCEPTION 'INVENTORY_BAD_ROW: there is nothing to save';
  END IF;
  IF jsonb_array_length(p_rows) > 2000 THEN
    RAISE EXCEPTION 'INVENTORY_BAD_ROW: save at most 2000 rows at a time';
  END IF;
  -- One bulk save at a time, so two uploads cannot both create the same new item.
  PERFORM pg_advisory_xact_lock(hashtext('inventory_bulk_count'));

  FOR v_row IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    v_label := trim(coalesce(v_row->>'name', ''));
    v_qty := (v_row->>'quantity')::numeric;
    v_neutral := coalesce((v_row->>'neutral')::numeric, 0);
    v_bad := coalesce((v_row->>'bad')::numeric, 0);
    v_price := (v_row->>'price')::numeric;
    IF v_qty IS NULL OR v_qty < 0 OR v_neutral < 0 OR v_bad < 0 OR v_neutral + v_bad > v_qty THEN
      RAISE EXCEPTION 'INVENTORY_BAD_ROW: check the quantity and condition numbers for "%"', v_label;
    END IF;

    v_item := NULL;
    IF coalesce(v_row->>'item_id', '') <> '' THEN
      SELECT id INTO v_item FROM public.inventory_items WHERE id = (v_row->>'item_id')::uuid AND is_active FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'INVENTORY_ITEM_MISSING'; END IF;
    ELSE
      IF v_label = '' THEN RAISE EXCEPTION 'INVENTORY_BAD_ROW: a row has no item name'; END IF;
      SELECT id INTO v_item FROM public.inventory_items
        WHERE is_active AND public.inventory_norm_name(name) = public.inventory_norm_name(v_label)
        ORDER BY created_at LIMIT 1 FOR UPDATE;
      IF v_item IS NULL THEN
        INSERT INTO public.inventory_items (name, category, unit, description)
        VALUES (v_label, coalesce(nullif(trim(v_row->>'category'), ''), 'Other'),
                coalesce(nullif(trim(v_row->>'unit'), ''), 'pcs'), nullif(trim(v_row->>'description'), ''))
        RETURNING id INTO v_item;
        v_created := v_created + 1;
      END IF;
    END IF;
    IF v_item = ANY (v_seen) THEN
      RAISE EXCEPTION 'INVENTORY_DUPLICATE_ROW: "%" is listed more than once', v_label;
    END IF;
    v_seen := v_seen || v_item;

    -- An empty price, description, category or unit leaves the saved one alone.
    IF (v_price IS NOT NULL AND v_price >= 0) OR coalesce(trim(v_row->>'description'), '') <> ''
       OR coalesce(trim(v_row->>'category'), '') <> '' OR coalesce(trim(v_row->>'unit'), '') <> '' THEN
      UPDATE public.inventory_items
        SET avg_cost = CASE WHEN v_price IS NOT NULL AND v_price >= 0 THEN v_price ELSE avg_cost END,
            description = coalesce(nullif(trim(v_row->>'description'), ''), description),
            -- The register states a category and unit per line; an empty cell keeps the saved one.
            category = coalesce(nullif(trim(v_row->>'category'), ''), category),
            unit = coalesce(nullif(trim(v_row->>'unit'), ''), unit),
            updated_at = now()
        WHERE id = v_item;
    END IF;

    INSERT INTO public.inventory_stock (item_id, location_id) VALUES (v_item, p_location) ON CONFLICT DO NOTHING;
    SELECT * INTO v_stock FROM public.inventory_stock WHERE item_id = v_item AND location_id = p_location FOR UPDATE;
    IF v_stock.quantity = v_qty AND v_stock.qty_neutral = v_neutral AND v_stock.qty_bad = v_bad THEN
      v_unchanged := v_unchanged + 1;
      UPDATE public.inventory_stock SET last_counted_at = now() WHERE item_id = v_item AND location_id = p_location;
    ELSE
      v_changed := v_changed + 1;
      UPDATE public.inventory_stock
        SET quantity = v_qty, qty_neutral = v_neutral, qty_bad = v_bad, updated_at = now(), last_counted_at = now()
        WHERE item_id = v_item AND location_id = p_location;
      INSERT INTO public.inventory_transactions
        (item_id, location_id, kind, reason, quantity, balance_after, neutral_after, bad_after, note, batch_id, logged_by, logged_by_name)
      VALUES (v_item, p_location, 'adjust', 'Bulk count', v_qty - v_stock.quantity, v_qty, v_neutral, v_bad,
              nullif(trim(p_note), ''), v_batch, auth.uid(), nullif(trim(p_name), ''));
    END IF;
  END LOOP;

  RETURN jsonb_build_object('batch_id', v_batch, 'created', v_created, 'changed', v_changed, 'unchanged', v_unchanged);
END $$;
REVOKE ALL ON FUNCTION public.inventory_bulk_count(uuid, jsonb, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.inventory_bulk_count(uuid, jsonb, text, text) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
