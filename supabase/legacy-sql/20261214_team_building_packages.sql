-- Team Building: package tiers (Team Starter, Team Challenge, Team Ultimate) and the add-on
-- included in Team Ultimate. Safe to run more than once. Run after 20261207_team_building_bookings.sql.

ALTER TABLE public.team_building_registrations
  ADD COLUMN IF NOT EXISTS included_addon text;

-- The old form allowed only its own package names; replace that rule (names differ between installs).
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT DISTINCT con.conname
    FROM pg_constraint con
    JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = ANY (con.conkey)
    WHERE con.contype = 'c'
      AND con.conrelid = 'public.team_building_registrations'::regclass
      AND a.attname IN ('package', 'included_addon')
  LOOP
    EXECUTE format('ALTER TABLE public.team_building_registrations DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

-- Older bookings keep the package names of the form they were made with.
ALTER TABLE public.team_building_registrations
  ADD CONSTRAINT team_building_registrations_package_check
    CHECK (package IS NULL OR package IN ('starter', 'challenge', 'ultimate', 'adventure', 'bushcraft', 'nature-carnival', 'family-corporate')),
  ADD CONSTRAINT team_building_registrations_included_addon_check
    CHECK (included_addon IS NULL OR included_addon IN ('archery', 'painting', 'mountain-biking'));

NOTIFY pgrst, 'reload schema';
