import { test, expect } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
const admin='10000000-0000-4000-8000-000000000001', marker='10000000-0000-4000-8000-000000000002', coach='10000000-0000-4000-8000-000000000003';
const a='20000000-0000-4000-8000-000000000001',b='20000000-0000-4000-8000-000000000002';
async function setup(){
 const db=new PGlite();
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
 CREATE TABLE auth.users(id uuid PRIMARY KEY); CREATE TABLE public.profiles(id uuid PRIMARY KEY,full_name text,approval_status text);
 CREATE TABLE public.user_roles(user_id uuid,role text);
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 CREATE FUNCTION public.has_role(u uuid,r text) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=u AND role=r)$$;
 CREATE FUNCTION public.is_approved_staff(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id=u AND approval_status='approved')$$;
 INSERT INTO auth.users VALUES('${admin}'),('${marker}'),('${coach}');
 INSERT INTO profiles VALUES('${admin}','Admin','approved'),('${marker}','Marker','approved'),('${coach}','Coach','approved');
 INSERT INTO user_roles VALUES('${admin}','admin'),('${marker}','accounts'),('${coach}','coach');`);
 await db.exec(readFileSync('supabase/legacy-sql/20261213_coach_attendance.sql','utf8'));
 await db.exec(`INSERT INTO coach_attendance_roster(id,name) VALUES('${a}','Alice'),('${b}','Brian'); SELECT set_config('request.jwt.claim.sub','${admin}',false);`);
 return db;
}
const edits=(id=a,version:number|null=null,status='present',assignments:unknown[]=[{activity_id:'little-explorers',venue_id:'ngong-sanctuary',detail:''},{activity_id:'homeschooling',venue_id:'sigiria',detail:''}])=>({coach_id:id,status,version,notes:'',assignments});
async function save(db:PGlite,rows:unknown[]){return db.query<{status:string;version:number;assignments:unknown[]}>('select * from coach_attendance_save(current_date,$1::jsonb)',[JSON.stringify(rows)]);}
test('SQL: starts empty, snapshots roster, supports multiple assignments and audits the marker',async()=>{
 const db=await setup();try{
 expect((await db.query('select * from coach_attendance_entries')).rows).toHaveLength(0);
 const result=await save(db,[edits()]);expect(result.rows[0].assignments).toHaveLength(2);expect(result.rows[0].version).toBe(1);
 const entries=await db.query<{status:string}>('select status from coach_attendance_entries order by coach_name');expect(entries.rows.map(r=>r.status)).toEqual(['present','unmarked']);
 expect((await db.query('select * from coach_attendance_audit')).rows).toHaveLength(1);
 }finally{await db.close();}
});
test('SQL: bulk save is transactional and stale corrections cannot overwrite records',async()=>{
 const db=await setup();try{
 await save(db,[edits()]);
 await expect(save(db,[edits(b,0,'absent',[]),edits(a,0,'absent',[])])).rejects.toThrow('changed since');
 const result=await db.query<{status:string}>('select status from coach_attendance_entries order by coach_name');expect(result.rows.map(r=>r.status)).toEqual(['present','unmarked']);
 await expect(save(db,[edits(a,null)])).rejects.toThrow('changed since');
 }finally{await db.close();}
});
test('SQL: only admins and one designated marker can record everyone',async()=>{
 const db=await setup();try{
 await db.query('select coach_attendance_manage($1,$2::jsonb)',['marker',JSON.stringify({id:marker})]);
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[marker]);
 expect((await save(db,[edits()])).rows).toHaveLength(1);
 await expect(db.query('select coach_attendance_manage($1,$2::jsonb)',['marker',JSON.stringify({id:coach})])).rejects.toThrow('Only an approved administrator');
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[coach]);await expect(save(db,[edits(b,0,'absent',[])])).rejects.toThrow('designated attendance marker');
 await expect(db.query('select coach_attendance_context()')).rejects.toThrow('designated attendance marker');
 }finally{await db.close();}
});
test('SQL: requires Other detail, valid keys and no assignments on absence',async()=>{
 const db=await setup();try{
 await expect(save(db,[edits(a,null,'present',[{activity_id:'other',venue_id:'sigiria'}])])).rejects.toThrow('Describe Other');
 await expect(save(db,[edits(a,null,'absent')])).rejects.toThrow('Only present');
 await expect(save(db,[edits(a,null,'present',[{activity_id:'gates-bridges',venue_id:'sigiria'}])])).rejects.toThrow('active activity');
 await expect(save(db,[edits(a,null,'present',[{activity_id:'camp',venue_id:'sigiria'},{activity_id:'camp',venue_id:'sigiria'}])])).rejects.toThrow('repeated');
 expect((await db.query('select * from coach_attendance_days')).rows).toHaveLength(0);
 }finally{await db.close();}
});
test('SQL: roster changes do not fabricate historical absences and stored labels stay unchanged',async()=>{
 const db=await setup();try{
 await save(db,[edits()]);
 await db.query('select coach_attendance_manage($1,$2::jsonb)',['coach',JSON.stringify({name:'New coach'})]);
 await db.query('select coach_attendance_manage($1,$2::jsonb)',['activity',JSON.stringify({id:'homeschooling',name:'Renamed',code:'HS'})]);
 const result=await db.query<{assignments:{activity:string}[]}>('select assignments from coach_attendance_entries where coach_id=$1',[a]);expect(result.rows[0].assignments[1].activity).toBe('Homeschooling');
 expect((await db.query('select * from coach_attendance_entries')).rows).toHaveLength(2);
 }finally{await db.close();}
});
test('SQL: an explicitly marked new coach persists on an existing past-date snapshot',async()=>{
 const db=await setup();try{
  await save(db,[edits()]);
  await db.query('select coach_attendance_manage($1,$2::jsonb)',['coach',JSON.stringify({name:'New coach'})]);
  const added=await db.query<{id:string}>("select id from coach_attendance_roster where name='New coach'");
  const result=await save(db,[edits(added.rows[0].id,null,'present',[])]);
  expect(result.rows[0].status).toBe('present');expect(result.rows[0].version).toBe(1);
  const entries=await db.query<{coach_name:string;status:string}>('select coach_name,status from coach_attendance_entries order by coach_name');
  expect(entries.rows).toEqual([{coach_name:'Alice',status:'present'},{coach_name:'Brian',status:'unmarked'},{coach_name:'New coach',status:'present'}]);
 }finally{await db.close();}
});
test('SQL: grants permit authenticated reads but block direct writes and public access',async()=>{
 const db=await setup();try{
 await save(db,[edits()]);
 await db.exec('SET ROLE authenticated');expect((await db.query('select * from coach_attendance_entries')).rows).toHaveLength(2);
 await expect(db.query("update coach_attendance_entries set status='absent'")).rejects.toThrow('permission denied');
 await db.exec('RESET ROLE');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[coach]);await db.exec('SET ROLE authenticated');expect((await db.query('select * from coach_attendance_entries')).rows).toHaveLength(0);
 await db.exec('RESET ROLE; SET ROLE anon');await expect(db.query('select * from coach_attendance_entries')).rejects.toThrow('permission denied');
 await expect(db.query('select coach_attendance_context()')).rejects.toThrow('permission denied');
 }finally{await db.close();}
});
