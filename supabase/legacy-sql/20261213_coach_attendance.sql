-- Admin coach register. Apply once to the existing hosted database.
-- Requires existing profiles, user_roles, has_role, and is_approved_staff helpers.
BEGIN;
CREATE TABLE public.coach_attendance_roster (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
 profile_id uuid UNIQUE REFERENCES public.profiles(id) ON DELETE SET NULL, is_active boolean NOT NULL DEFAULT true
);
GRANT SELECT ON public.coach_attendance_roster TO authenticated;
GRANT ALL ON public.coach_attendance_roster TO service_role;
ALTER TABLE public.coach_attendance_roster ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.coach_attendance_keys (
 id text PRIMARY KEY, label text NOT NULL CHECK(length(trim(label)) BETWEEN 1 AND 120), code text NOT NULL DEFAULT '', is_active boolean NOT NULL DEFAULT true
);
GRANT SELECT ON public.coach_attendance_keys TO authenticated;
GRANT ALL ON public.coach_attendance_keys TO service_role;
ALTER TABLE public.coach_attendance_keys ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.coach_attendance_venues (
 id text PRIMARY KEY, label text NOT NULL CHECK(length(trim(label)) BETWEEN 1 AND 120), code text NOT NULL DEFAULT '', is_active boolean NOT NULL DEFAULT true
);
GRANT SELECT ON public.coach_attendance_venues TO authenticated;
GRANT ALL ON public.coach_attendance_venues TO service_role;
ALTER TABLE public.coach_attendance_venues ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.coach_attendance_marker (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE
);
GRANT SELECT ON public.coach_attendance_marker TO authenticated;
GRANT ALL ON public.coach_attendance_marker TO service_role;
ALTER TABLE public.coach_attendance_marker ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.coach_attendance_days (
 date date PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(), created_by uuid NOT NULL REFERENCES auth.users(id)
);
GRANT SELECT ON public.coach_attendance_days TO authenticated;
GRANT ALL ON public.coach_attendance_days TO service_role;
ALTER TABLE public.coach_attendance_days ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.coach_attendance_entries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), date date NOT NULL REFERENCES public.coach_attendance_days(date),
 coach_id uuid NOT NULL REFERENCES public.coach_attendance_roster(id), coach_name text NOT NULL,
 status text NOT NULL DEFAULT 'unmarked' CHECK(status IN ('present','absent','unmarked')),
 notes text NOT NULL DEFAULT '' CHECK(length(notes)<=2000), assignments jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(assignments)='array'),
 version integer NOT NULL DEFAULT 0, marked_by uuid REFERENCES auth.users(id), marked_by_name text, updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(date,coach_id), CHECK(status='present' OR jsonb_array_length(assignments)=0)
);
GRANT SELECT ON public.coach_attendance_entries TO authenticated;
GRANT ALL ON public.coach_attendance_entries TO service_role;
ALTER TABLE public.coach_attendance_entries ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.coach_attendance_audit (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entry_id uuid REFERENCES public.coach_attendance_entries(id),
 action text NOT NULL, before_data jsonb, after_data jsonb, changed_by uuid NOT NULL REFERENCES auth.users(id), changed_by_name text,
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.coach_attendance_audit TO authenticated;
GRANT ALL ON public.coach_attendance_audit TO service_role;
ALTER TABLE public.coach_attendance_audit ENABLE ROW LEVEL SECURITY;
CREATE INDEX coach_attendance_entries_date ON public.coach_attendance_entries(date,coach_id);
CREATE INDEX coach_attendance_audit_entry ON public.coach_attendance_audit(entry_id,created_at);

CREATE FUNCTION public.coach_attendance_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT auth.uid() IS NOT NULL AND public.is_approved_staff(auth.uid()) AND
 (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'ceo'));
$$;
CREATE FUNCTION public.coach_attendance_allowed() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT auth.uid() IS NOT NULL AND public.is_approved_staff(auth.uid()) AND
 (public.coach_attendance_admin() OR EXISTS(SELECT 1 FROM public.coach_attendance_marker WHERE user_id=auth.uid()));
$$;
REVOKE ALL ON FUNCTION public.coach_attendance_admin(), public.coach_attendance_allowed() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.coach_attendance_admin(), public.coach_attendance_allowed() TO authenticated,service_role;
CREATE POLICY attendance_read ON public.coach_attendance_roster FOR SELECT TO authenticated USING ((SELECT public.coach_attendance_allowed()));
CREATE POLICY attendance_read ON public.coach_attendance_keys FOR SELECT TO authenticated USING ((SELECT public.coach_attendance_allowed()));
CREATE POLICY attendance_read ON public.coach_attendance_venues FOR SELECT TO authenticated USING ((SELECT public.coach_attendance_allowed()));
CREATE POLICY attendance_read ON public.coach_attendance_marker FOR SELECT TO authenticated USING ((SELECT public.coach_attendance_allowed()));
CREATE POLICY attendance_read ON public.coach_attendance_days FOR SELECT TO authenticated USING ((SELECT public.coach_attendance_allowed()));
CREATE POLICY attendance_read ON public.coach_attendance_entries FOR SELECT TO authenticated USING ((SELECT public.coach_attendance_allowed()));
CREATE POLICY attendance_read ON public.coach_attendance_audit FOR SELECT TO authenticated USING ((SELECT public.coach_attendance_allowed()));

INSERT INTO public.coach_attendance_keys(id,label,code,is_active) VALUES
 ('little-explorers','Little Explorers','L.E',true),('homeschooling','Homeschooling','HS',true),('training','Training','T',true),
 ('procurement-inventory','Procurement and Inventory','P&I',true),('tamasha','Tamasha','',true),('camp','Camp','',true),
 ('school-trip','School Trip','',true),('birthday','Birthday','',true),('team-building','Team Building','',true),
 ('bike-training','Bike Training','B.T',true),('painting-session','Painting Session','PS',true),('site-visit','Site Visit','SV',true),
 ('gates-bridges','Gates and Bridges','G&B',false),('other','Other','',true);
INSERT INTO public.coach_attendance_venues(id,label,code) VALUES
 ('ngong-sanctuary','Ngong Sanctuary','N.S'),('tigoni','Tigoni',''),('sigiria','Sigiria',''),('karura-gate-f','Karura Gate F',''),('other','Other','');
-- Attendance venues are explicit independent keys: no inventory-site merging or inferred Azariah classification.

CREATE FUNCTION public.coach_attendance_context() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT public.coach_attendance_allowed() THEN RAISE EXCEPTION 'Only administrators and the designated attendance marker can access this register.' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object(
 'roster',COALESCE((SELECT jsonb_agg(to_jsonb(r) ORDER BY name,id) FROM public.coach_attendance_roster r),'[]'),
 'activities',COALESCE((SELECT jsonb_agg(to_jsonb(k) ORDER BY label,id) FROM public.coach_attendance_keys k),'[]'),
 'venues',COALESCE((SELECT jsonb_agg(to_jsonb(v) ORDER BY label,id) FROM public.coach_attendance_venues v),'[]'),
 'can_manage',public.coach_attendance_admin(),
 'profiles',CASE WHEN public.coach_attendance_admin() THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',full_name) ORDER BY full_name,id) FROM public.profiles WHERE approval_status='approved' AND length(trim(full_name))>0),'[]') ELSE '[]'::jsonb END,
 'marker',(SELECT jsonb_build_object('id',m.user_id,'name',p.full_name) FROM public.coach_attendance_marker m JOIN public.profiles p ON p.id=m.user_id));
END $$;

CREATE FUNCTION public.coach_attendance_manage(p_kind text,p_data jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_id text; v_name text; v_before jsonb; v_after jsonb; v_profile uuid; v_actor text;
BEGIN
 IF NOT public.coach_attendance_admin() THEN RAISE EXCEPTION 'Only an approved administrator can change the roster, keys or marker.' USING ERRCODE='42501'; END IF;
 SELECT full_name INTO v_actor FROM public.profiles WHERE id=auth.uid();
 v_id:=NULLIF(p_data->>'id',''); v_name:=trim(p_data->>'name');
 IF p_kind='marker' THEN
  SELECT to_jsonb(m) INTO v_before FROM public.coach_attendance_marker m;
  IF v_id IS NULL THEN DELETE FROM public.coach_attendance_marker;
  ELSE
   IF NOT public.is_approved_staff(v_id::uuid) THEN RAISE EXCEPTION 'Choose an approved staff member.'; END IF;
   INSERT INTO public.coach_attendance_marker(user_id) VALUES(v_id::uuid) ON CONFLICT(singleton) DO UPDATE SET user_id=excluded.user_id;
  END IF;
  SELECT to_jsonb(m) INTO v_after FROM public.coach_attendance_marker m;
 ELSIF p_kind='coach' THEN
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Enter a coach name (up to 120 characters).'; END IF;
  v_profile:=NULLIF(p_data->>'profile_id','')::uuid;
  IF v_profile IS NOT NULL AND NOT public.is_approved_staff(v_profile) THEN RAISE EXCEPTION 'Choose an approved staff profile.'; END IF;
  IF v_id IS NULL THEN
   INSERT INTO public.coach_attendance_roster(name,profile_id) VALUES(v_name,v_profile) RETURNING to_jsonb(coach_attendance_roster.*) INTO v_after;
  ELSE
   SELECT to_jsonb(r) INTO v_before FROM public.coach_attendance_roster r WHERE id=v_id::uuid FOR UPDATE;
   IF v_before IS NULL THEN RAISE EXCEPTION 'Coach no longer exists.'; END IF;
   UPDATE public.coach_attendance_roster SET name=v_name,profile_id=v_profile,is_active=COALESCE((p_data->>'is_active')::boolean,true) WHERE id=v_id::uuid RETURNING to_jsonb(coach_attendance_roster.*) INTO v_after;
  END IF;
 ELSIF p_kind IN ('activity','venue') THEN
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Enter a label (up to 120 characters).'; END IF;
  IF length(COALESCE(p_data->>'code',''))>20 THEN RAISE EXCEPTION 'Code must be 20 characters or fewer.'; END IF;
  IF v_id='other' THEN RAISE EXCEPTION 'The Other option must remain available.'; END IF;
  v_id:=COALESCE(v_id,gen_random_uuid()::text);
  IF p_kind='activity' THEN
   SELECT to_jsonb(k) INTO v_before FROM public.coach_attendance_keys k WHERE id=v_id FOR UPDATE;
   INSERT INTO public.coach_attendance_keys(id,label,code,is_active) VALUES(v_id,v_name,COALESCE(p_data->>'code',''),COALESCE((p_data->>'is_active')::boolean,true))
    ON CONFLICT(id) DO UPDATE SET label=excluded.label,code=excluded.code,is_active=excluded.is_active RETURNING to_jsonb(coach_attendance_keys.*) INTO v_after;
  ELSE
   SELECT to_jsonb(v) INTO v_before FROM public.coach_attendance_venues v WHERE id=v_id FOR UPDATE;
   INSERT INTO public.coach_attendance_venues(id,label,code,is_active) VALUES(v_id,v_name,COALESCE(p_data->>'code',''),COALESCE((p_data->>'is_active')::boolean,true))
    ON CONFLICT(id) DO UPDATE SET label=excluded.label,code=excluded.code,is_active=excluded.is_active RETURNING to_jsonb(coach_attendance_venues.*) INTO v_after;
  END IF;
 ELSE RAISE EXCEPTION 'Unknown register setting.';
 END IF;
 INSERT INTO public.coach_attendance_audit(action,before_data,after_data,changed_by,changed_by_name) VALUES('manage_'||p_kind,v_before,v_after,auth.uid(),v_actor);
END $$;

CREATE FUNCTION public.coach_attendance_save(p_date date,p_rows jsonb) RETURNS SETOF public.coach_attendance_entries LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_row jsonb; v_assignment jsonb; v_entry public.coach_attendance_entries; v_before jsonb; v_actor text; v_status text;
 v_coach uuid; v_notes text; v_assignments jsonb; v_key public.coach_attendance_keys; v_venue public.coach_attendance_venues; v_detail text; v_seen text[]; v_signature text;
BEGIN
 IF NOT public.coach_attendance_allowed() THEN RAISE EXCEPTION 'Only administrators and the designated attendance marker can mark attendance.' USING ERRCODE='42501'; END IF;
 IF p_date IS NULL OR p_date>(now() AT TIME ZONE 'Africa/Nairobi')::date THEN RAISE EXCEPTION 'Choose today or an earlier date.'; END IF;
 IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Choose between 1 and 500 coaches.'; END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(p_rows)) <> (SELECT count(DISTINCT r->>'coach_id') FROM jsonb_array_elements(p_rows) r) THEN RAISE EXCEPTION 'A coach appears twice in this save.'; END IF;
 -- Serializes saves for a date, including first-day roster creation.
 PERFORM pg_advisory_xact_lock(hashtext('coach_attendance'),(p_date-DATE '2000-01-01'));
 SELECT full_name INTO v_actor FROM public.profiles WHERE id=auth.uid();
 INSERT INTO public.coach_attendance_days(date,created_by) VALUES(p_date,auth.uid()) ON CONFLICT(date) DO NOTHING;
 -- Snapshot roster only once. Later roster changes never manufacture historical absences.
 IF NOT EXISTS(SELECT 1 FROM public.coach_attendance_entries WHERE date=p_date) THEN
  INSERT INTO public.coach_attendance_entries(date,coach_id,coach_name) SELECT p_date,id,name FROM public.coach_attendance_roster WHERE is_active;
 END IF;
 FOR v_row IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
  v_coach:=(v_row->>'coach_id')::uuid;
  SELECT * INTO v_entry FROM public.coach_attendance_entries WHERE date=p_date AND coach_id=v_coach FOR UPDATE;
  IF NOT FOUND THEN
   -- Explicitly marked newly-added coaches may join a saved date; unselected coaches are not backfilled.
   INSERT INTO public.coach_attendance_entries(date,coach_id,coach_name) SELECT p_date,id,name FROM public.coach_attendance_roster WHERE id=v_coach AND is_active RETURNING * INTO v_entry;
   IF NOT FOUND THEN RAISE EXCEPTION 'Coach is missing or inactive.'; END IF;
  END IF;
  IF ((v_row->>'version') IS NULL AND v_entry.version<>0) OR ((v_row->>'version') IS NOT NULL AND (v_row->>'version')::integer<>v_entry.version) THEN
   RAISE EXCEPTION 'Attendance changed since you opened it. Refresh and review before saving.' USING ERRCODE='40001';
  END IF;
  v_before:=to_jsonb(v_entry); v_status:=v_row->>'status'; v_notes:=COALESCE(v_row->>'notes','');
  IF v_status IS NULL OR v_status NOT IN ('present','absent','unmarked') THEN RAISE EXCEPTION 'Choose a valid attendance status.'; END IF;
  IF length(v_notes)>2000 THEN RAISE EXCEPTION 'Notes must be 2000 characters or fewer.'; END IF;
  IF jsonb_typeof(v_row->'assignments') IS DISTINCT FROM 'array' OR jsonb_array_length(v_row->'assignments')>50 THEN RAISE EXCEPTION 'Provide an assignment list (maximum 50).'; END IF;
  IF v_status<>'present' AND jsonb_array_length(v_row->'assignments')>0 THEN RAISE EXCEPTION 'Only present coaches can have assignments.'; END IF;
  v_assignments:='[]'; v_seen:='{}';
  FOR v_assignment IN SELECT value FROM jsonb_array_elements(v_row->'assignments') LOOP
   SELECT * INTO v_key FROM public.coach_attendance_keys WHERE id=v_assignment->>'activity_id';
   IF NOT FOUND THEN RAISE EXCEPTION 'Choose a valid activity.'; END IF;
   SELECT * INTO v_venue FROM public.coach_attendance_venues WHERE id=v_assignment->>'venue_id';
   IF NOT FOUND THEN RAISE EXCEPTION 'Choose a valid venue.'; END IF;
   IF (NOT v_key.is_active OR NOT v_venue.is_active) AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_entry.assignments) a WHERE a->>'activity_id'=v_key.id AND a->>'venue_id'=v_venue.id) THEN RAISE EXCEPTION 'Choose an active activity and venue.'; END IF;
   v_detail:=trim(COALESCE(v_assignment->>'detail',''));
   IF length(v_detail)>500 OR ((v_key.id='other' OR v_venue.id='other') AND v_detail='') THEN RAISE EXCEPTION 'Describe Other (up to 500 characters).'; END IF;
   v_signature:=v_key.id||':'||v_venue.id||':'||lower(v_detail);
   IF v_signature=ANY(v_seen) THEN RAISE EXCEPTION 'Remove the repeated assignment.'; END IF;
   v_seen:=array_append(v_seen,v_signature);
   v_assignments:=v_assignments||jsonb_build_array(jsonb_build_object('activity_id',v_key.id,'venue_id',v_venue.id,'activity',v_key.label,'venue',v_venue.label,'code',v_key.code,'detail',v_detail));
  END LOOP;
  UPDATE public.coach_attendance_entries SET status=v_status,notes=v_notes,assignments=v_assignments,version=version+1,
   marked_by=auth.uid(),marked_by_name=v_actor,updated_at=clock_timestamp() WHERE id=v_entry.id RETURNING * INTO v_entry;
  INSERT INTO public.coach_attendance_audit(entry_id,action,before_data,after_data,changed_by,changed_by_name) VALUES(v_entry.id,'mark',v_before,to_jsonb(v_entry),auth.uid(),v_actor);
  RETURN NEXT v_entry;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.coach_attendance_context(), public.coach_attendance_manage(text,jsonb), public.coach_attendance_save(date,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.coach_attendance_context(), public.coach_attendance_manage(text,jsonb), public.coach_attendance_save(date,jsonb) TO authenticated,service_role;
COMMIT;
