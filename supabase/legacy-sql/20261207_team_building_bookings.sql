-- Team Building: new booking fields, enquiry/paid status, and venue + date locking.
-- Safe to run more than once. Run after 20261008_lockdown_registration_finance_rls.sql
-- and 20261130_event_custom_location.sql. Existing columns, rows and policies are kept.

-- 1. New booking columns ------------------------------------------------------------------
ALTER TABLE public.team_building_registrations
  ADD COLUMN IF NOT EXISTS organisation text,
  ADD COLUMN IF NOT EXISTS contact_person text,
  ADD COLUMN IF NOT EXISTS group_size integer,
  ADD COLUMN IF NOT EXISTS format text,
  ADD COLUMN IF NOT EXISTS programme text,
  ADD COLUMN IF NOT EXISTS team_change_note text,
  ADD COLUMN IF NOT EXISTS venue text,
  ADD COLUMN IF NOT EXISTS extras jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS estimated_total numeric,
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid',
  ADD COLUMN IF NOT EXISTS paystack_reference text,
  ADD COLUMN IF NOT EXISTS quote_number text,
  ADD COLUMN IF NOT EXISTS qr_code text,
  ADD COLUMN IF NOT EXISTS date_conflict boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS custom_location text;

-- The old form's Occasion / Package / Age range are no longer required.
ALTER TABLE public.team_building_registrations
  ALTER COLUMN occasion DROP NOT NULL,
  ALTER COLUMN package DROP NOT NULL,
  ALTER COLUMN age_range DROP NOT NULL,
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
      AND con.conrelid = 'public.team_building_registrations'::regclass
      AND a.attname IN ('location', 'custom_location', 'status', 'payment_status', 'format', 'group_size')
  LOOP
    EXECUTE format('ALTER TABLE public.team_building_registrations DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.team_building_registrations
  ADD CONSTRAINT team_building_registrations_location_check
    CHECK (location IN ('karura-gate-f', 'karura-gate-a', 'tigoni', 'ngong', 'rowallan', 'bracken-hurst', 'other')),
  ADD CONSTRAINT team_building_registrations_custom_location_check
    CHECK (
      (location = 'other' AND char_length(btrim(coalesce(custom_location, ''))) BETWEEN 1 AND 200)
      OR (location <> 'other' AND custom_location IS NULL)
    ),
  ADD CONSTRAINT team_building_registrations_status_check
    CHECK (status IN ('enquiry', 'paid', 'cancelled', 'pending', 'confirmed')),
  ADD CONSTRAINT team_building_registrations_payment_status_check
    CHECK (payment_status IN ('unpaid', 'paid', 'refunded')),
  ADD CONSTRAINT team_building_registrations_format_check
    CHECK (format IS NULL OR format IN ('2-3-hours', 'half-day', 'full-day', 'overnight')),
  ADD CONSTRAINT team_building_registrations_group_size_check
    CHECK (group_size IS NULL OR group_size BETWEEN 1 AND 100000);

CREATE UNIQUE INDEX IF NOT EXISTS team_building_registrations_quote_number_key
  ON public.team_building_registrations (quote_number) WHERE quote_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS team_building_registrations_event_idx
  ON public.team_building_registrations (location, event_date);

-- 2. Locked dates ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.team_building_locked_dates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_date date NOT NULL,
  venue text NOT NULL,
  status text NOT NULL DEFAULT 'locked' CHECK (status IN ('locked', 'released')),
  source text NOT NULL CHECK (source IN ('paid', 'cms')),
  registration_id uuid REFERENCES public.team_building_registrations(id) ON DELETE SET NULL,
  note text,
  created_by uuid,
  released_by uuid,
  released_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Staff only: the table holds booking links and notes. The public reads dates through the function below.
REVOKE ALL ON public.team_building_locked_dates FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.team_building_locked_dates TO authenticated;
GRANT ALL ON public.team_building_locked_dates TO service_role;
ALTER TABLE public.team_building_locked_dates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "staff_all" ON public.team_building_locked_dates;
CREATE POLICY "staff_all" ON public.team_building_locked_dates
  FOR ALL TO authenticated
  USING (public.is_approved_staff(auth.uid()))
  WITH CHECK (public.is_approved_staff(auth.uid()));

-- One live lock per venue and day: a second payment or staff lock for the same day is rejected.
CREATE UNIQUE INDEX IF NOT EXISTS team_building_locked_dates_one_lock
  ON public.team_building_locked_dates (venue, event_date) WHERE status = 'locked';
CREATE INDEX IF NOT EXISTS team_building_locked_dates_registration_idx
  ON public.team_building_locked_dates (registration_id);
CREATE INDEX IF NOT EXISTS team_building_locked_dates_date_idx
  ON public.team_building_locked_dates (event_date);

-- Public read of dates only: no notes, booking links or staff ids leave the database.
CREATE OR REPLACE FUNCTION public.team_building_unavailable_dates(p_venue text)
RETURNS TABLE (event_date date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT d.event_date
  FROM public.team_building_locked_dates d
  WHERE d.status = 'locked' AND d.venue = p_venue AND d.event_date >= current_date
  ORDER BY d.event_date
$$;
REVOKE ALL ON FUNCTION public.team_building_unavailable_dates(text) FROM public;
GRANT EXECUTE ON FUNCTION public.team_building_unavailable_dates(text) TO anon, authenticated, service_role;

-- 3. Server-side checks on every new booking -------------------------------------------------
CREATE OR REPLACE FUNCTION public.team_building_guard_insert()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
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
  IF EXISTS (
    SELECT 1 FROM public.team_building_locked_dates d
    WHERE d.status = 'locked' AND d.venue = NEW.location AND d.event_date = NEW.event_date
  ) THEN
    RAISE EXCEPTION 'TB_DATE_LOCKED' USING ERRCODE = 'P0001',
      HINT = 'This date is no longer available at this venue. Please choose another date.';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS team_building_guard_insert ON public.team_building_registrations;
CREATE TRIGGER team_building_guard_insert
  BEFORE INSERT ON public.team_building_registrations
  FOR EACH ROW EXECUTE FUNCTION public.team_building_guard_insert();

NOTIFY pgrst, 'reload schema';
