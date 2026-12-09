-- Inventory, matched to the stock sheets staff already keep: a Good / Neutral / Bad split per item and
-- location, a description, the date each count was last confirmed, and one routine that saves a whole
-- sheet (or on-screen count) at once. Run after 20261209_inventory.sql. Safe to run more than once.

-- 1. Columns ---------------------------------------------------------------------------------
ALTER TABLE public.inventory_items ADD COLUMN IF NOT EXISTS description text;

ALTER TABLE public.inventory_stock
  ADD COLUMN IF NOT EXISTS qty_neutral numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS qty_bad numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_counted_at timestamptz;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_stock_condition_check') THEN
    -- Good is whatever is not Neutral or Bad, so the three always add up to the quantity.
    ALTER TABLE public.inventory_stock ADD CONSTRAINT inventory_stock_condition_check
      CHECK (qty_neutral >= 0 AND qty_bad >= 0 AND qty_neutral + qty_bad <= quantity);
  END IF;
END $$;

ALTER TABLE public.inventory_transactions
  ADD COLUMN IF NOT EXISTS neutral_after numeric,
  ADD COLUMN IF NOT EXISTS bad_after numeric,
  ADD COLUMN IF NOT EXISTS batch_id uuid;
CREATE INDEX IF NOT EXISTS inventory_transactions_batch_idx ON public.inventory_transactions (batch_id);

-- 2. Name matching: capitals, spaces, punctuation and a trailing "s" are ignored ---------------
-- Must stay identical to normalizeItemName in src/utils/inventory.ts.
CREATE OR REPLACE FUNCTION public.inventory_norm_name(p_name text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public
AS $$ SELECT regexp_replace(regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]+', '', 'g'), 's$', '') $$;

-- 3. Check in, check out and stock take, keeping the condition split valid ---------------------
CREATE OR REPLACE FUNCTION public.inventory_move(
  p_item uuid, p_location uuid, p_kind text, p_quantity numeric,
  p_reason text DEFAULT NULL, p_unit_cost numeric DEFAULT NULL, p_supplier text DEFAULT NULL,
  p_reference text DEFAULT NULL, p_note text DEFAULT NULL, p_name text DEFAULT NULL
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
    (item_id, location_id, kind, reason, quantity, balance_after, neutral_after, bad_after, unit_cost, supplier, reference, note, logged_by, logged_by_name)
  VALUES
    (p_item, p_location, p_kind, nullif(trim(p_reason), ''), v_delta, v_new, v_neutral, v_bad,
     CASE WHEN p_kind = 'in' THEN p_unit_cost END, nullif(trim(p_supplier), ''),
     nullif(trim(p_reference), ''), nullif(trim(p_note), ''), auth.uid(), nullif(trim(p_name), ''));
  RETURN v_new;
END $$;
REVOKE ALL ON FUNCTION public.inventory_move(uuid, uuid, text, numeric, text, numeric, text, text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.inventory_move(uuid, uuid, text, numeric, text, numeric, text, text, text, text) TO authenticated, service_role;

-- 4. Transfer units of one condition between locations ----------------------------------------
DROP FUNCTION IF EXISTS public.inventory_transfer(uuid, uuid, uuid, numeric, text, text);
CREATE OR REPLACE FUNCTION public.inventory_transfer(
  p_item uuid, p_from uuid, p_to uuid, p_quantity numeric, p_note text DEFAULT NULL, p_name text DEFAULT NULL,
  p_condition text DEFAULT 'good'
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_unit text;
  v_from public.inventory_stock%ROWTYPE;
  v_to public.inventory_stock%ROWTYPE;
  v_available numeric;
  v_neutral numeric := 0;
  v_bad numeric := 0;
  v_transfer uuid := gen_random_uuid();
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_approved_staff(auth.uid()) THEN
    RAISE EXCEPTION 'INVENTORY_NOT_ALLOWED: staff only';
  END IF;
  IF p_from = p_to THEN
    RAISE EXCEPTION 'INVENTORY_SAME_LOCATION: choose two different locations';
  END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'INVENTORY_BAD_QUANTITY: enter a quantity above zero';
  END IF;
  IF p_condition NOT IN ('good', 'neutral', 'bad') THEN
    RAISE EXCEPTION 'INVENTORY_BAD_CONDITION: choose good, neutral or bad';
  END IF;

  SELECT unit INTO v_unit FROM public.inventory_items WHERE id = p_item AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVENTORY_ITEM_MISSING'; END IF;
  IF (SELECT count(*) FROM public.inventory_locations WHERE id IN (p_from, p_to) AND is_active) <> 2 THEN
    RAISE EXCEPTION 'INVENTORY_LOCATION_MISSING';
  END IF;

  INSERT INTO public.inventory_stock (item_id, location_id) VALUES (p_item, p_from), (p_item, p_to)
    ON CONFLICT DO NOTHING;
  -- The item row lock above serialises movements of this item, so the two rows are read safely.
  SELECT * INTO v_from FROM public.inventory_stock WHERE item_id = p_item AND location_id = p_from FOR UPDATE;
  SELECT * INTO v_to FROM public.inventory_stock WHERE item_id = p_item AND location_id = p_to FOR UPDATE;
  v_available := CASE p_condition WHEN 'neutral' THEN v_from.qty_neutral WHEN 'bad' THEN v_from.qty_bad
                 ELSE v_from.quantity - v_from.qty_neutral - v_from.qty_bad END;
  IF v_available < p_quantity THEN
    RAISE EXCEPTION 'INVENTORY_INSUFFICIENT: only % % in % condition at this location', v_available, v_unit, p_condition;
  END IF;
  IF p_condition = 'neutral' THEN v_neutral := p_quantity; END IF;
  IF p_condition = 'bad' THEN v_bad := p_quantity; END IF;

  UPDATE public.inventory_stock
    SET quantity = quantity - p_quantity, qty_neutral = qty_neutral - v_neutral, qty_bad = qty_bad - v_bad, updated_at = now()
    WHERE item_id = p_item AND location_id = p_from;
  UPDATE public.inventory_stock
    SET quantity = quantity + p_quantity, qty_neutral = qty_neutral + v_neutral, qty_bad = qty_bad + v_bad, updated_at = now()
    WHERE item_id = p_item AND location_id = p_to;
  INSERT INTO public.inventory_transactions
    (item_id, location_id, kind, reason, quantity, balance_after, neutral_after, bad_after, note, transfer_id, logged_by, logged_by_name)
  VALUES
    (p_item, p_from, 'transfer_out', 'Transfer', -p_quantity, v_from.quantity - p_quantity, v_from.qty_neutral - v_neutral, v_from.qty_bad - v_bad,
     nullif(trim(p_note), ''), v_transfer, auth.uid(), nullif(trim(p_name), '')),
    (p_item, p_to, 'transfer_in', 'Transfer', p_quantity, v_to.quantity + p_quantity, v_to.qty_neutral + v_neutral, v_to.qty_bad + v_bad,
     nullif(trim(p_note), ''), v_transfer, auth.uid(), nullif(trim(p_name), ''));
  RETURN v_transfer;
END $$;
REVOKE ALL ON FUNCTION public.inventory_transfer(uuid, uuid, uuid, numeric, text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.inventory_transfer(uuid, uuid, uuid, numeric, text, text, text) TO authenticated, service_role;

-- 5. Change condition without changing the quantity -------------------------------------------
CREATE OR REPLACE FUNCTION public.inventory_set_condition(
  p_item uuid, p_location uuid, p_neutral numeric, p_bad numeric, p_note text DEFAULT NULL, p_name text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_quantity numeric;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_approved_staff(auth.uid()) THEN
    RAISE EXCEPTION 'INVENTORY_NOT_ALLOWED: staff only';
  END IF;
  PERFORM 1 FROM public.inventory_items WHERE id = p_item AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVENTORY_ITEM_MISSING'; END IF;
  SELECT quantity INTO v_quantity FROM public.inventory_stock
    WHERE item_id = p_item AND location_id = p_location FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVENTORY_INSUFFICIENT: nothing is held at this location'; END IF;
  IF p_neutral IS NULL OR p_bad IS NULL OR p_neutral < 0 OR p_bad < 0 OR p_neutral + p_bad > v_quantity THEN
    RAISE EXCEPTION 'INVENTORY_BAD_CONDITION: neutral and bad cannot add up to more than the % held', v_quantity;
  END IF;

  UPDATE public.inventory_stock SET qty_neutral = p_neutral, qty_bad = p_bad, updated_at = now()
    WHERE item_id = p_item AND location_id = p_location;
  INSERT INTO public.inventory_transactions
    (item_id, location_id, kind, reason, quantity, balance_after, neutral_after, bad_after, note, logged_by, logged_by_name)
  VALUES (p_item, p_location, 'adjust', 'Condition change', 0, v_quantity, p_neutral, p_bad,
          nullif(trim(p_note), ''), auth.uid(), nullif(trim(p_name), ''));
END $$;
REVOKE ALL ON FUNCTION public.inventory_set_condition(uuid, uuid, numeric, numeric, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.inventory_set_condition(uuid, uuid, numeric, numeric, text, text) TO authenticated, service_role;

-- 6. Bulk count: one sheet, or one on-screen count, saved completely or not at all -------------
-- p_rows: [{ item_id?, name, quantity, neutral, bad, unit?, category?, price?, description? }]
-- An item missing from p_rows is left alone; zero must be sent to empty it.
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

    -- An empty price or description leaves the saved one alone.
    IF (v_price IS NOT NULL AND v_price >= 0) OR coalesce(trim(v_row->>'description'), '') <> '' THEN
      UPDATE public.inventory_items
        SET avg_cost = CASE WHEN v_price IS NOT NULL AND v_price >= 0 THEN v_price ELSE avg_cost END,
            description = coalesce(nullif(trim(v_row->>'description'), ''), description),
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
