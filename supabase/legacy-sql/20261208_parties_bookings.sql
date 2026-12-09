-- Birthday parties: new booking fields, enquiry/paid status, and venue + date + time-slot locking.
-- Safe to run more than once. Run after 20261130_event_custom_location.sql and
-- 20261207_team_building_bookings.sql (parties reuse its locked-dates table).
-- Existing columns, rows and policies are kept.

DO $$
BEGIN
  IF to_regclass('public.team_building_locked_dates') IS NULL THEN
    RAISE EXCEPTION 'Run 20261207_team_building_bookings.sql first: the locked-dates table is missing.';
  END IF;
END $$;

-- 1. New booking columns ------------------------------------------------------------------
ALTER TABLE public.parties_registrations
  ADD COLUMN IF NOT EXISTS children_count integer,
  ADD COLUMN IF NOT EXISTS adults_billed integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS package text,
  ADD COLUMN IF NOT EXISTS extras jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS start_time time,
  ADD COLUMN IF NOT EXISTS end_time time,
  ADD COLUMN IF NOT EXISTS venue text,
  ADD COLUMN IF NOT EXISTS estimated_total numeric,
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid',
  ADD COLUMN IF NOT EXISTS paystack_reference text,
  ADD COLUMN IF NOT EXISTS quote_number text,
  ADD COLUMN IF NOT EXISTS qr_code text,
  ADD COLUMN IF NOT EXISTS date_conflict boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS admin_notes text,
  ADD COLUMN IF NOT EXISTS custom_location text;

-- Occasion is optional (Birthday by default); the old Half-Day/Full-Day package and the single guest count are no longer required.
ALTER TABLE public.parties_registrations
  ALTER COLUMN occasion DROP NOT NULL,
  ALTER COLUMN occasion SET DEFAULT 'birthday',
  ALTER COLUMN package_type DROP NOT NULL,
  ALTER COLUMN guests_number DROP NOT NULL,
  ALTER COLUMN status SET DEFAULT 'enquiry';

-- Replace the CHECKs on the columns whose allowed values change (names differ between installs).
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT DISTINCT con.conname
    FROM pg_constraint con
    JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = ANY (con.conkey)
    WHERE con.contype = 'c'
      AND con.conrelid = 'public.parties_registrations'::regclass
      AND a.attname IN ('occasion', 'package_type', 'package', 'location', 'custom_location', 'status',
                        'payment_status', 'children_count', 'adults_billed', 'start_time', 'end_time')
  LOOP
    EXECUTE format('ALTER TABLE public.parties_registrations DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.parties_registrations
  ADD CONSTRAINT parties_registrations_location_check
    CHECK (location IN ('karura-f', 'ngong', 'tigoni', 'other', 'overnight')),
  ADD CONSTRAINT parties_registrations_custom_location_check
    CHECK (
      (location = 'other' AND char_length(btrim(coalesce(custom_location, ''))) BETWEEN 1 AND 200)
      OR (location <> 'other' AND custom_location IS NULL)
    ),
  ADD CONSTRAINT parties_registrations_package_check
    CHECK (package IS NULL OR package IN ('little-explorers', 'pick-and-play', 'amuse-party', 'ultimate-celebration')),
  ADD CONSTRAINT parties_registrations_status_check
    CHECK (status IN ('enquiry', 'paid', 'cancelled', 'pending', 'confirmed')),
  ADD CONSTRAINT parties_registrations_payment_status_check
    CHECK (payment_status IN ('unpaid', 'paid', 'refunded')),
  ADD CONSTRAINT parties_registrations_children_count_check
    CHECK (children_count IS NULL OR children_count BETWEEN 1 AND 100000),
  ADD CONSTRAINT parties_registrations_adults_billed_check
    CHECK (adults_billed BETWEEN 0 AND 100000),
  ADD CONSTRAINT parties_registrations_times_check
    CHECK (start_time IS NULL OR end_time IS NULL OR start_time < end_time);

CREATE UNIQUE INDEX IF NOT EXISTS parties_registrations_quote_number_key
  ON public.parties_registrations (quote_number) WHERE quote_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS parties_registrations_event_idx
  ON public.parties_registrations (location, event_date);

-- 2. Shared locked-dates table: which programme a lock belongs to, and a party's time slot ----
ALTER TABLE public.team_building_locked_dates
  ADD COLUMN IF NOT EXISTS program text NOT NULL DEFAULT 'team-building',
  ADD COLUMN IF NOT EXISTS start_time time,
  ADD COLUMN IF NOT EXISTS end_time time,
  ADD COLUMN IF NOT EXISTS party_registration_id uuid REFERENCES public.parties_registrations(id) ON DELETE SET NULL;

ALTER TABLE public.team_building_locked_dates
  DROP CONSTRAINT IF EXISTS team_building_locked_dates_program_check,
  DROP CONSTRAINT IF EXISTS team_building_locked_dates_party_slot_check;
ALTER TABLE public.team_building_locked_dates
  ADD CONSTRAINT team_building_locked_dates_program_check
    CHECK (program IN ('team-building', 'parties')),
  ADD CONSTRAINT team_building_locked_dates_party_slot_check
    CHECK (program <> 'parties' OR (start_time IS NOT NULL AND end_time IS NOT NULL AND start_time < end_time));

-- Team Building keeps one live lock per venue and day. Parties are checked by time slot in the trigger below.
DROP INDEX IF EXISTS public.team_building_locked_dates_one_lock;
CREATE UNIQUE INDEX team_building_locked_dates_one_lock
  ON public.team_building_locked_dates (venue, event_date)
  WHERE status = 'locked' AND program = 'team-building';
CREATE INDEX IF NOT EXISTS team_building_locked_dates_party_idx
  ON public.team_building_locked_dates (party_registration_id);
CREATE INDEX IF NOT EXISTS team_building_locked_dates_program_idx
  ON public.team_building_locked_dates (program, venue, event_date);

-- Team Building's own checks now look only at Team Building locks, so a party never blocks a team day.
CREATE OR REPLACE FUNCTION public.team_building_unavailable_dates(p_venue text)
RETURNS TABLE (event_date date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT d.event_date
  FROM public.team_building_locked_dates d
  WHERE d.status = 'locked' AND d.program = 'team-building' AND d.venue = p_venue AND d.event_date >= current_date
  ORDER BY d.event_date
$$;
REVOKE ALL ON FUNCTION public.team_building_unavailable_dates(text) FROM public;
GRANT EXECUTE ON FUNCTION public.team_building_unavailable_dates(text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.team_building_guard_insert()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role'
     AND NOT (auth.uid() IS NOT NULL AND public.is_approved_staff(auth.uid())) THEN
    NEW.status := 'enquiry';
    NEW.payment_status := 'unpaid';
    NEW.paystack_reference := NULL;
    NEW.paid_at := NULL;
    NEW.date_conflict := false;
    NEW.admin_notes := NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.team_building_locked_dates d
    WHERE d.status = 'locked' AND d.program = 'team-building' AND d.venue = NEW.location AND d.event_date = NEW.event_date
  ) THEN
    RAISE EXCEPTION 'TB_DATE_LOCKED' USING ERRCODE = 'P0001',
      HINT = 'This date is no longer available at this venue. Please choose another date.';
  END IF;
  RETURN NEW;
END $$;

-- 3. Party slot rules -----------------------------------------------------------------------
-- "Max parties per day" for a venue, from the saved Parties page settings (0 = no daily limit).
CREATE OR REPLACE FUNCTION public.parties_max_per_day(p_venue text)
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT coalesce(
    (
      SELECT CASE WHEN (v ->> 'maxPerDay') ~ '^\d{1,3}$' THEN (v ->> 'maxPerDay')::integer END
      FROM public.content_items ci,
           LATERAL (SELECT (ci.metadata::jsonb) -> 'pageConfig' -> 'pricing' -> 'venues' AS venues) s,
           LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s.venues) = 'array' THEN s.venues ELSE '[]'::jsonb END) v
      WHERE ci.slug = 'parties-page' AND ci.content_type = 'experience_page' AND v ->> 'key' = p_venue
      LIMIT 1
    ),
    CASE WHEN p_venue = 'karura-f' THEN 1 ELSE 0 END
  )
$$;
REVOKE ALL ON FUNCTION public.parties_max_per_day(text) FROM public;

-- NULL when the slot is free; otherwise why it is not.
CREATE OR REPLACE FUNCTION public.parties_slot_problem(p_venue text, p_date date, p_start time, p_end time, p_ignore uuid DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_max integer := public.parties_max_per_day(p_venue);
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.team_building_locked_dates d
  WHERE d.status = 'locked' AND d.program = 'parties' AND d.venue = p_venue AND d.event_date = p_date
    AND (p_ignore IS NULL OR d.id <> p_ignore);
  IF v_max > 0 AND v_count >= v_max THEN RETURN 'PARTY_DAY_FULL'; END IF;
  IF p_start IS NOT NULL AND p_end IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.team_building_locked_dates d
    WHERE d.status = 'locked' AND d.program = 'parties' AND d.venue = p_venue AND d.event_date = p_date
      AND (p_ignore IS NULL OR d.id <> p_ignore)
      AND d.start_time < p_end AND p_start < d.end_time
  ) THEN RETURN 'PARTY_SLOT_TAKEN'; END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.parties_slot_problem(text, date, time, time, uuid) FROM public;

-- Every party lock (paid booking or staff lock) passes here, one at a time per venue and day.
CREATE OR REPLACE FUNCTION public.parties_lock_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_problem text;
BEGIN
  IF NEW.program <> 'parties' OR NEW.status <> 'locked' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'locked' AND OLD.program = 'parties' AND OLD.venue = NEW.venue
     AND OLD.event_date = NEW.event_date AND OLD.start_time = NEW.start_time AND OLD.end_time = NEW.end_time THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('party-slot:' || NEW.venue || ':' || NEW.event_date::text));
  v_problem := public.parties_slot_problem(NEW.venue, NEW.event_date, NEW.start_time, NEW.end_time, NEW.id);
  IF v_problem IS NOT NULL THEN
    RAISE EXCEPTION '%', v_problem USING ERRCODE = '23505',
      HINT = 'Another party already holds this time, or the venue is full for the day.';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS parties_lock_guard ON public.team_building_locked_dates;
CREATE TRIGGER parties_lock_guard
  BEFORE INSERT OR UPDATE ON public.team_building_locked_dates
  FOR EACH ROW EXECUTE FUNCTION public.parties_lock_guard();

-- Public read of taken slots only: no notes, booking links or staff ids leave the database.
CREATE OR REPLACE FUNCTION public.parties_unavailable_slots(p_venue text)
RETURNS TABLE (event_date date, start_time time, end_time time, day_full boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT d.event_date, d.start_time, d.end_time,
         (m.max_per_day > 0 AND count(*) OVER (PARTITION BY d.event_date) >= m.max_per_day) AS day_full
  FROM public.team_building_locked_dates d
  CROSS JOIN (SELECT public.parties_max_per_day(p_venue) AS max_per_day) m
  WHERE d.status = 'locked' AND d.program = 'parties' AND d.venue = p_venue AND d.event_date >= current_date
  ORDER BY d.event_date, d.start_time
$$;
REVOKE ALL ON FUNCTION public.parties_unavailable_slots(text) FROM public;
GRANT EXECUTE ON FUNCTION public.parties_unavailable_slots(text) TO anon, authenticated, service_role;

-- 4. Server-side checks on every new party booking ---------------------------------------------
CREATE OR REPLACE FUNCTION public.parties_guard_insert()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_problem text;
BEGIN
  -- Only staff and the payment function may set payment or booking state; a public booking is an unpaid enquiry.
  IF coalesce(auth.role(), '') <> 'service_role'
     AND NOT (auth.uid() IS NOT NULL AND public.is_approved_staff(auth.uid())) THEN
    NEW.status := 'enquiry';
    NEW.payment_status := 'unpaid';
    NEW.paystack_reference := NULL;
    NEW.paid_at := NULL;
    NEW.date_conflict := false;
    NEW.admin_notes := NULL;
  END IF;

  -- Re-check availability at submit time, whatever the date picker showed.
  v_problem := public.parties_slot_problem(NEW.location, NEW.event_date, NEW.start_time, NEW.end_time);
  IF v_problem IS NOT NULL THEN
    RAISE EXCEPTION '%', v_problem USING ERRCODE = 'P0001',
      HINT = 'This time is no longer available at this venue. Please choose another time or date.';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS parties_guard_insert ON public.parties_registrations;
CREATE TRIGGER parties_guard_insert
  BEFORE INSERT ON public.parties_registrations
  FOR EACH ROW EXECUTE FUNCTION public.parties_guard_insert();

NOTIFY pgrst, 'reload schema';
