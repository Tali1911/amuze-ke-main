import { describe, test, expect } from 'bun:test';
import * as XLSX from 'xlsx';
import { coachSummary, coachDailyRegister, coachEditOf, coachBreakdown, filterCoachDays, validateCoachEdit, kenyaToday, coachReportRows, coachMatrix, type CoachDay, type CoachAssignment } from '../../src/utils/coachAttendance';
import { attendanceWorkbook } from '../../src/utils/coachAttendanceExport';
const le:CoachAssignment={activity_id:'little-explorers',venue_id:'ngong',activity:'Little Explorers',venue:'Ngong Sanctuary',code:'L.E',detail:''};
const hs:CoachAssignment={activity_id:'homeschooling',venue_id:'sigiria',activity:'Homeschooling',venue:'Sigiria',code:'HS',detail:''};
const row=(id:string,status:CoachDay['status'],assignments:CoachAssignment[]=[],date='2026-12-11'):CoachDay=>({id,coach_id:id,coach_name:id,date,status,assignments,notes:'',version:1,marked_by:'admin',marked_by_name:'Admin',updated_at:'2026-12-11T06:00:00Z'});
const rows=[row('a','present',[le,hs]),row('b','absent'),row('c','unmarked')];
const filters={start:'2026-12-11',end:'2026-12-11',coach:'all',venue:'all',activity:'all'};
describe('Coach register rules',()=>{
 test('a newly added active coach appears unmarked on an already-saved past date',()=>{
  const register=coachDailyRegister(rows,[{id:'a',name:'Alice',profile_id:null,is_active:true},{id:'d',name:'New coach',profile_id:null,is_active:true}], '2026-12-11');
  expect(register.find(r=>r.coach_id==='d')).toMatchObject({status:'unmarked',id:'',date:'2026-12-11'});
  expect(register.find(r=>r.coach_id==='a')).toBe(rows[0]);
 });
 test('several activities per coach per day count once for presence',()=>{expect(coachSummary(rows)).toEqual({present:1,absent:1,unmarked:1,assignments:2});});
 test('one coach at two venues appears in both without inflating the global total',()=>{expect(coachBreakdown(rows,'venue').map(g=>g.present)).toEqual([1,1]);expect(coachSummary(rows).present).toBe(1);});
 test('absence is explicit and an unmarked entry is not absent',()=>{expect(coachSummary([rows[2]]).absent).toBe(0);expect(coachSummary([rows[2]]).unmarked).toBe(1);});
 test('coach-day totals remain distinct across dates',()=>{expect(coachSummary([...rows,row('a','present',[le],'2026-12-12')]).present).toBe(2);});
 test('combined coach date activity and venue filters match the same assignment',()=>{expect(filterCoachDays(rows,{...filters,coach:'a',activity:'little-explorers',venue:'sigiria'})).toEqual([]);expect(filterCoachDays(rows,{...filters,coach:'a',activity:'homeschooling',venue:'sigiria'})[0].assignments).toEqual([hs]);});
 test('date filter excludes outside days',()=>{expect(filterCoachDays([...rows,row('d','present',[],'2026-12-10')],filters)).toHaveLength(3);});
 test('present coach can have multiple assignments',()=>{expect(validateCoachEdit({coach_id:'a',status:'present',assignments:[le,hs],notes:'',version:1})).toBeNull();});
 test('absent coach cannot have activities',()=>{expect(validateCoachEdit({coach_id:'a',status:'absent',assignments:[le],notes:'',version:1})).toContain('Only present');});
 test('Other requires a custom description',()=>{expect(validateCoachEdit({coach_id:'a',status:'present',assignments:[{...le,activity_id:'other'}],notes:'',version:1})).toContain('Describe');});
 test('repeated assignments are rejected',()=>{expect(validateCoachEdit({coach_id:'a',status:'present',assignments:[le,le],notes:'',version:1})).toContain('repeated');});
 test('Kenya midnight determines the current attendance date',()=>{expect(kenyaToday(new Date('2026-12-10T21:01:00Z'))).toBe('2026-12-11');});
 test('report includes all assignments but summary counts coach once',()=>{expect(coachReportRows(rows)).toHaveLength(4);const wb=attendanceWorkbook(rows,'Selected day');const summary=XLSX.utils.sheet_to_json(wb.Sheets.Summary,{header:1});expect(summary).toContainEqual(['Present coach-days',1]);expect(summary).toContainEqual(['Assignments',2]);});
 test('monthly matrix distinguishes no record from absence',()=>{const matrix=coachMatrix([...rows,row('d','present',[hs],'2026-12-12')]);expect(matrix.rows.find(r=>r[0]==='b')?.slice(1)).toEqual(['absent','No record']);});
 test('filtered export contains only matching assignments and scope',()=>{const filtered=filterCoachDays(rows,{...filters,venue:'sigiria'});const wb=attendanceWorkbook(filtered,'Sigiria');expect(XLSX.utils.sheet_to_json(wb.Sheets['Daily records'],{header:1})).toHaveLength(2);expect(coachSummary(filtered).assignments).toBe(1);});
});

test("editing under a venue filter preserves assignments at other venues",()=>{const filtered=filterCoachDays(rows,{...filters,venue:"sigiria"})[0];expect(filtered.assignments).toHaveLength(1);expect(coachEditOf(filtered,rows).assignments).toEqual([le,hs]);});
test('new past-date rows save without a version while existing rows keep stale-save protection',()=>{
 const register=coachDailyRegister(rows,[{id:'a',name:'Alice',profile_id:null,is_active:true},{id:'d',name:'New coach',profile_id:null,is_active:true}],'2026-12-11');
 expect(coachEditOf(register.find(r=>r.coach_id==='d')!,register).version).toBeNull();
 expect(coachEditOf(register.find(r=>r.coach_id==='a')!,register).version).toBe(1);
});
