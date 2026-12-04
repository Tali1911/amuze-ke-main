-- Allow 'weekend-tamasha' registrations in camp_registrations.
-- Keeps every existing camp type (including mid-term-may-june) and adds the new one.

ALTER TABLE public.camp_registrations
  DROP CONSTRAINT IF EXISTS camp_registrations_camp_type_check;

ALTER TABLE public.camp_registrations
  ADD CONSTRAINT camp_registrations_camp_type_check
  CHECK (camp_type IN (
    'easter',
    'summer',
    'end-year',
    'mid-term-1',
    'mid-term-2',
    'mid-term-3',
    'mid-term-october',
    'mid-term-feb-march',
    'mid-term-may-june',
    'day-camps',
    'little-forest',
    'homeschooling',
    'weekend-tamasha'
  ));

NOTIFY pgrst, 'reload schema';
