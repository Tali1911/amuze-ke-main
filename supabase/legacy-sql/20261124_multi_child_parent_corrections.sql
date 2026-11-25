-- Apply after 20261124_parent_corrections.sql and 20261124_bulk_parent_corrections.sql.
-- Candidate matches are NOT family identity proof. Staff must review every child on each selected booking.
-- No booking policies, attendance links, receipt amounts or registration IDs change.
BEGIN;

CREATE OR REPLACE FUNCTION public.camp_parent_booking_matches(p_source jsonb, p_candidate jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT
    (nullif(regexp_replace(p_source->>'phone', '[^0-9]', '', 'g'), '') IS NOT NULL
      AND regexp_replace(p_source->>'phone', '[^0-9]', '', 'g') = regexp_replace(p_candidate->>'phone', '[^0-9]', '', 'g'))
    OR (nullif(lower(btrim(p_source->>'parent_name')), '') IS NOT NULL
      AND lower(btrim(p_source->>'parent_name')) = lower(btrim(p_candidate->>'parent_name')))
    OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_source->'children') s
        CROSS JOIN jsonb_array_elements(p_candidate->'children') c
      WHERE nullif(lower(btrim(s->>'childName')), '') IS NOT NULL
        AND lower(btrim(s->>'childName')) = lower(btrim(c->>'childName'))
    );
$$;
REVOKE ALL ON FUNCTION public.camp_parent_booking_matches(jsonb,jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.camp_parent_visit_candidates(p_registration_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE reg public.camp_registrations; result jsonb;
BEGIN
  PERFORM public.assert_parent_correction_staff(false);
  SELECT * INTO reg FROM public.camp_registrations WHERE id = p_registration_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registration not found.'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'registration_number', r.registration_number,
    'parent_name', r.parent_name, 'email', r.email, 'phone', r.phone, 'children', r.children,
    'updated_at', r.updated_at, 'created_at', r.created_at) ORDER BY r.created_at DESC, r.id), '[]'::jsonb)
    INTO result FROM public.camp_registrations r
    WHERE r.id = reg.id OR public.camp_parent_booking_matches(to_jsonb(reg), to_jsonb(r));
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.camp_parent_visit_candidates(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.camp_parent_visit_candidates(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.correct_camp_parent_visits(p_registration_id uuid, p_details jsonb, p_visits jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE source_reg public.camp_registrations; reg public.camp_registrations; visit jsonb; result jsonb; count_updated integer := 0;
BEGIN
  PERFORM public.assert_parent_correction_staff(false);
  PERFORM public.validate_camp_parent_details(p_details);
  IF jsonb_typeof(p_visits) IS DISTINCT FROM 'array' OR jsonb_array_length(p_visits) = 0 THEN
    RAISE EXCEPTION 'Select the visits to correct.';
  END IF;
  IF (SELECT count(DISTINCT v->>'id') FROM jsonb_array_elements(p_visits) v) <> jsonb_array_length(p_visits)
    OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_visits) v WHERE v->>'id' = p_registration_id::text)
    THEN RAISE EXCEPTION 'Include the current booking once in the selected visits.'; END IF;
  PERFORM 1 FROM public.camp_registrations WHERE id IN (SELECT (v->>'id')::uuid FROM jsonb_array_elements(p_visits) v)
    ORDER BY id FOR UPDATE;
  SELECT * INTO source_reg FROM public.camp_registrations WHERE id = p_registration_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registration not found.'; END IF;
  FOR visit IN SELECT v FROM jsonb_array_elements(p_visits) v LOOP
    SELECT * INTO reg FROM public.camp_registrations WHERE id = (visit->>'id')::uuid;
    IF NOT FOUND THEN RAISE EXCEPTION 'A selected visit no longer exists. Review the visits again.'; END IF;
    IF reg.updated_at IS DISTINCT FROM (visit->>'updated_at')::timestamptz
      OR reg.children::jsonb IS DISTINCT FROM visit->'children'
      OR reg.parent_name IS DISTINCT FROM visit->>'parent_name'
      OR reg.email IS DISTINCT FROM visit->>'email' OR reg.phone IS DISTINCT FROM visit->>'phone'
      THEN RAISE EXCEPTION 'A selected visit changed. Review the visits again.'; END IF;
    IF reg.id <> source_reg.id AND NOT coalesce(public.camp_parent_booking_matches(to_jsonb(source_reg), to_jsonb(reg)), false)
      THEN RAISE EXCEPTION 'Selected bookings must match the current phone, parent name or a child name. Review the family first.'; END IF;
    PERFORM public.correct_camp_parent(reg.id, p_details, reg.updated_at);
    count_updated := count_updated + 1;
  END LOOP;
  SELECT to_jsonb(r) INTO result FROM public.camp_registrations r WHERE id = p_registration_id;
  RETURN jsonb_build_object('registration', result, 'updated_count', count_updated);
END $$;
REVOKE ALL ON FUNCTION public.correct_camp_parent_visits(uuid,jsonb,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.correct_camp_parent_visits(uuid,jsonb,jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;