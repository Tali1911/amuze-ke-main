-- Party and Team Building bookings: let a client name their own venue.
-- Safe to run more than once. No policy or grant changes.

ALTER TABLE public.parties_registrations ADD COLUMN IF NOT EXISTS custom_location text;
ALTER TABLE public.team_building_registrations ADD COLUMN IF NOT EXISTS custom_location text;

-- Remove every existing CHECK that involves the location column (names differ between installs).
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT DISTINCT con.conrelid::regclass AS tbl, con.conname
    FROM pg_constraint con
    JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = ANY (con.conkey)
    WHERE con.contype = 'c'
      AND con.conrelid IN ('public.parties_registrations'::regclass, 'public.team_building_registrations'::regclass)
      AND a.attname IN ('location', 'custom_location')
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.tbl, c.conname);
  END LOOP;
END $$;

ALTER TABLE public.parties_registrations
  ADD CONSTRAINT parties_registrations_location_check
    CHECK (location IN ('karura-f', 'tigoni', 'other')),
  ADD CONSTRAINT parties_registrations_custom_location_check
    CHECK (
      (location = 'other' AND char_length(btrim(coalesce(custom_location, ''))) BETWEEN 1 AND 200)
      OR (location <> 'other' AND custom_location IS NULL)
    );

ALTER TABLE public.team_building_registrations
  ADD CONSTRAINT team_building_registrations_location_check
    CHECK (location IN ('karura-gate-f', 'karura-gate-a', 'tigoni', 'ngong', 'other')),
  ADD CONSTRAINT team_building_registrations_custom_location_check
    CHECK (
      (location = 'other' AND char_length(btrim(coalesce(custom_location, ''))) BETWEEN 1 AND 200)
      OR (location <> 'other' AND custom_location IS NULL)
    );

NOTIFY pgrst, 'reload schema';
