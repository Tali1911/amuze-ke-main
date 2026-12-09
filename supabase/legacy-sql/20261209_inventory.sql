-- Inventory by location: items, stores, per-store quantities and an insert-only movement history.
-- Quantities change only through inventory_move and inventory_transfer, so stock never goes negative
-- and every change leaves a history line. Safe to run more than once.

-- 1. Tables ----------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.inventory_locations TO authenticated;
GRANT ALL ON public.inventory_locations TO service_role;
ALTER TABLE public.inventory_locations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "staff_all" ON public.inventory_locations;
CREATE POLICY "staff_all" ON public.inventory_locations FOR ALL TO authenticated
  USING (public.is_approved_staff(auth.uid())) WITH CHECK (public.is_approved_staff(auth.uid()));

CREATE TABLE IF NOT EXISTS public.inventory_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text NOT NULL DEFAULT 'Other',
  unit text NOT NULL DEFAULT 'pcs',
  reorder_level numeric NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  avg_cost numeric NOT NULL DEFAULT 0 CHECK (avg_cost >= 0),
  supplier text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.inventory_items TO authenticated;
GRANT ALL ON public.inventory_items TO service_role;
ALTER TABLE public.inventory_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "staff_all" ON public.inventory_items;
CREATE POLICY "staff_all" ON public.inventory_items FOR ALL TO authenticated
  USING (public.is_approved_staff(auth.uid())) WITH CHECK (public.is_approved_staff(auth.uid()));

CREATE TABLE IF NOT EXISTS public.inventory_stock (
  item_id uuid NOT NULL REFERENCES public.inventory_items(id),
  location_id uuid NOT NULL REFERENCES public.inventory_locations(id),
  quantity numeric NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, location_id)
);
-- Read-only for staff: the functions below are the only way to change a quantity.
GRANT SELECT ON public.inventory_stock TO authenticated;
GRANT ALL ON public.inventory_stock TO service_role;
ALTER TABLE public.inventory_stock ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "staff_read" ON public.inventory_stock;
CREATE POLICY "staff_read" ON public.inventory_stock FOR SELECT TO authenticated
  USING (public.is_approved_staff(auth.uid()));

CREATE TABLE IF NOT EXISTS public.inventory_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL REFERENCES public.inventory_items(id),
  location_id uuid NOT NULL REFERENCES public.inventory_locations(id),
  kind text NOT NULL CHECK (kind IN ('in', 'out', 'adjust', 'transfer_in', 'transfer_out')),
  reason text,
  quantity numeric NOT NULL,          -- signed change: positive adds stock, negative removes it
  balance_after numeric NOT NULL CHECK (balance_after >= 0),
  unit_cost numeric,
  supplier text,
  reference text,
  note text,
  transfer_id uuid,
  logged_by uuid,
  logged_by_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Read-only for staff: history is never edited or deleted.
GRANT SELECT ON public.inventory_transactions TO authenticated;
GRANT ALL ON public.inventory_transactions TO service_role;
ALTER TABLE public.inventory_transactions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "staff_read" ON public.inventory_transactions;
CREATE POLICY "staff_read" ON public.inventory_transactions FOR SELECT TO authenticated
  USING (public.is_approved_staff(auth.uid()));
CREATE INDEX IF NOT EXISTS inventory_transactions_created_idx ON public.inventory_transactions (created_at DESC);
CREATE INDEX IF NOT EXISTS inventory_transactions_item_idx ON public.inventory_transactions (item_id);

-- 2. Retire only when empty ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.inventory_retire_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_left numeric;
BEGIN
  IF OLD.is_active AND NOT NEW.is_active THEN
    IF TG_TABLE_NAME = 'inventory_items' THEN
      SELECT coalesce(sum(quantity), 0) INTO v_left FROM public.inventory_stock WHERE item_id = NEW.id;
    ELSE
      SELECT coalesce(sum(quantity), 0) INTO v_left FROM public.inventory_stock WHERE location_id = NEW.id;
    END IF;
    IF v_left > 0 THEN
      RAISE EXCEPTION 'INVENTORY_NOT_EMPTY: check out or transfer the remaining stock first';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS inventory_items_retire_guard ON public.inventory_items;
CREATE TRIGGER inventory_items_retire_guard BEFORE UPDATE ON public.inventory_items
  FOR EACH ROW EXECUTE FUNCTION public.inventory_retire_guard();
DROP TRIGGER IF EXISTS inventory_locations_retire_guard ON public.inventory_locations;
CREATE TRIGGER inventory_locations_retire_guard BEFORE UPDATE ON public.inventory_locations
  FOR EACH ROW EXECUTE FUNCTION public.inventory_retire_guard();

-- 3. Check in, check out and stock take ------------------------------------------------------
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
  SELECT quantity INTO v_current FROM public.inventory_stock
    WHERE item_id = p_item AND location_id = p_location FOR UPDATE;

  v_delta := CASE p_kind WHEN 'in' THEN p_quantity WHEN 'out' THEN -p_quantity ELSE p_quantity - v_current END;
  v_new := v_current + v_delta;
  IF v_new < 0 THEN
    RAISE EXCEPTION 'INVENTORY_INSUFFICIENT: only % % at this location', v_current, v_item.unit;
  END IF;

  IF p_kind = 'in' AND p_unit_cost IS NOT NULL AND p_unit_cost >= 0 THEN
    SELECT coalesce(sum(quantity), 0) INTO v_total FROM public.inventory_stock WHERE item_id = p_item;
    UPDATE public.inventory_items
      SET avg_cost = round((v_total * avg_cost + p_quantity * p_unit_cost) / (v_total + p_quantity), 2),
          supplier = coalesce(nullif(trim(p_supplier), ''), supplier),
          updated_at = now()
      WHERE id = p_item;
  END IF;

  UPDATE public.inventory_stock SET quantity = v_new, updated_at = now()
    WHERE item_id = p_item AND location_id = p_location;
  INSERT INTO public.inventory_transactions
    (item_id, location_id, kind, reason, quantity, balance_after, unit_cost, supplier, reference, note, logged_by, logged_by_name)
  VALUES
    (p_item, p_location, p_kind, nullif(trim(p_reason), ''), v_delta, v_new,
     CASE WHEN p_kind = 'in' THEN p_unit_cost END, nullif(trim(p_supplier), ''),
     nullif(trim(p_reference), ''), nullif(trim(p_note), ''), auth.uid(), nullif(trim(p_name), ''));
  RETURN v_new;
END $$;
REVOKE ALL ON FUNCTION public.inventory_move(uuid, uuid, text, numeric, text, numeric, text, text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.inventory_move(uuid, uuid, text, numeric, text, numeric, text, text, text, text) TO authenticated, service_role;

-- 4. Transfer between locations --------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.inventory_transfer(
  p_item uuid, p_from uuid, p_to uuid, p_quantity numeric, p_note text DEFAULT NULL, p_name text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_unit text;
  v_from numeric;
  v_to numeric;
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

  SELECT unit INTO v_unit FROM public.inventory_items WHERE id = p_item AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVENTORY_ITEM_MISSING'; END IF;
  IF (SELECT count(*) FROM public.inventory_locations WHERE id IN (p_from, p_to) AND is_active) <> 2 THEN
    RAISE EXCEPTION 'INVENTORY_LOCATION_MISSING';
  END IF;

  INSERT INTO public.inventory_stock (item_id, location_id) VALUES (p_item, p_from), (p_item, p_to)
    ON CONFLICT DO NOTHING;
  -- The item row lock above serialises movements of this item, so the two rows are read safely.
  SELECT quantity INTO v_from FROM public.inventory_stock WHERE item_id = p_item AND location_id = p_from FOR UPDATE;
  SELECT quantity INTO v_to FROM public.inventory_stock WHERE item_id = p_item AND location_id = p_to FOR UPDATE;
  IF v_from < p_quantity THEN
    RAISE EXCEPTION 'INVENTORY_INSUFFICIENT: only % % at this location', v_from, v_unit;
  END IF;

  UPDATE public.inventory_stock SET quantity = v_from - p_quantity, updated_at = now()
    WHERE item_id = p_item AND location_id = p_from;
  UPDATE public.inventory_stock SET quantity = v_to + p_quantity, updated_at = now()
    WHERE item_id = p_item AND location_id = p_to;
  INSERT INTO public.inventory_transactions
    (item_id, location_id, kind, reason, quantity, balance_after, note, transfer_id, logged_by, logged_by_name)
  VALUES
    (p_item, p_from, 'transfer_out', 'Transfer', -p_quantity, v_from - p_quantity, nullif(trim(p_note), ''), v_transfer, auth.uid(), nullif(trim(p_name), '')),
    (p_item, p_to, 'transfer_in', 'Transfer', p_quantity, v_to + p_quantity, nullif(trim(p_note), ''), v_transfer, auth.uid(), nullif(trim(p_name), ''));
  RETURN v_transfer;
END $$;
REVOKE ALL ON FUNCTION public.inventory_transfer(uuid, uuid, uuid, numeric, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.inventory_transfer(uuid, uuid, uuid, numeric, text, text) TO authenticated, service_role;

-- 5. Starting locations ----------------------------------------------------------------------
INSERT INTO public.inventory_locations (name) VALUES ('Karura Gate F'), ('Ngong Sanctuary'), ('Main Store')
  ON CONFLICT (name) DO NOTHING;
