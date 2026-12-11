import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarCheck, Check, X, Clock, Users, Layers, Plus, Settings2, RefreshCw, FileSpreadsheet, FileDown, ChevronLeft, ChevronRight, History, Pencil, Search, ArrowUpRight, MapPin, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { coachAttendanceService, attendanceError } from '@/services/coachAttendanceService';
import { activityTone, coachEditOf, coachBreakdown, coachReportRows, coachSummary, filterCoachDays, kenyaToday, validateCoachEdit, type CoachDay, type CoachEdit, type CoachStatus } from '@/utils/coachAttendance';
import { downloadCoachAttendance } from '@/utils/coachAttendanceExport';
import { formatLocalDate, parseLocalDate } from '@/utils/dateUtils';
import { AttendanceEditor, AttendanceHistory, AttendanceSettings, Choice } from './AttendanceDialogs';
import { toast } from 'sonner';
export default function CoachAttendance() {
  const cache = useQueryClient();
  const [tab,setTab]=useState('daily');
  const [day,setDay]=useState(kenyaToday);
  const [start,setStart]=useState(kenyaToday);
  const [end,setEnd]=useState(kenyaToday);
  const [coach,setCoach]=useState('all'); const [venue,setVenue]=useState('all'); const [activity,setActivity]=useState('all');
  const [search,setSearch]=useState(''); const [selected,setSelected]=useState<string[]>([]);
  const [editor,setEditor]=useState<CoachEdit[]|null>(null); const [settings,setSettings]=useState(false); const [history,setHistory]=useState<CoachDay|null>(null);
  const [busy,setBusy]=useState(false); const [detail,setDetail]=useState<{title:string;rows:CoachDay[]}|null>(null);
  const context=useQuery({queryKey:['coach-attendance-context'],queryFn:()=>coachAttendanceService.context(),retry:false});
  const range = tab==='daily'?{start:day,end:day}:{start,end};
  const queryKey=['coach-attendance',range.start,range.end];
  const data=useQuery({queryKey,queryFn:()=>coachAttendanceService.load(range.start,range.end),enabled:!!context.data && range.start<=range.end,retry:false});
  const rows=useMemo(()=>data.data||[],[data.data]);
  const register=useMemo(()=>{
    const stored=new Map(rows.filter(r=>r.date===day).map(r=>[r.coach_id,r]));
    const hasSnapshot=stored.size>0;
    for(const c of context.data?.roster||[]) if(c.is_active&&!stored.has(c.id)&&(day===kenyaToday()||!hasSnapshot)) stored.set(c.id,{id:'',coach_id:c.id,coach_name:c.name,date:day,status:'unmarked',notes:'',assignments:[],version:0,marked_by:null,marked_by_name:null,updated_at:''});
    return [...stored.values()].sort((a,b)=>a.coach_name.localeCompare(b.coach_name));
  },[rows,day,context.data]);
  const visible=filterCoachDays(tab==='daily'?register:rows,{...range,coach,venue,activity}).filter(r=>r.coach_name.toLowerCase().includes(search.toLowerCase()));
  const summary=coachSummary(visible);
  const scope=`${range.start} – ${range.end} | Coach: ${context.data?.roster.find(c=>c.id===coach)?.name||'All'} | Venue: ${context.data?.venues.find(v=>v.id===venue)?.label||'All'} | Activity: ${context.data?.activities.find(a=>a.id===activity)?.label||'All'}${search?` | Search: ${search}`:''}`;
  const ready=!!context.data && !data.isLoading && !data.isFetching && !data.error && !busy && range.start<=range.end;
  const editOf=(r:CoachDay):CoachEdit=>coachEditOf(r,register);
  const save=async(values:CoachEdit[]):Promise<boolean>=>{
    const problem=values.map(validateCoachEdit).find(Boolean); if(problem){toast.error(problem);return false;}
    setBusy(true); await cache.cancelQueries({queryKey});
    const before=cache.getQueryData<CoachDay[]>(queryKey)||[];
    const optimistic=[...before.filter(r=>!values.some(v=>v.coach_id===r.coach_id)),...values.map(v=>({...register.find(r=>r.coach_id===v.coach_id),...v,date:day,updated_at:new Date().toISOString()}) as CoachDay)];
    cache.setQueryData(queryKey,optimistic);
    try {
      const saved=await coachAttendanceService.save(day,values);
      cache.setQueryData<CoachDay[]>(queryKey,current=>[...(current||[]).filter(r=>!saved.some(s=>s.coach_id===r.coach_id)),...saved]);
      await cache.invalidateQueries({queryKey:['coach-attendance']});
      await cache.invalidateQueries({queryKey:['coach-attendance-audit']});
      setSelected([]); toast.success(`${saved.length} coach${saved.length===1?'':'es'} saved`); return true;
    }catch(e){cache.setQueryData(queryKey,before);toast.error(attendanceError(e));return false;}finally{setBusy(false);}
  };
  const quick=(r:CoachDay,status:CoachStatus)=>{
    if(r.assignments.length&&status!=='present'){setEditor([{...editOf(r),status,assignments:[]}]);return;}
    void save([{...editOf(r),status}]);
  };
  const changeDay=(value:string)=>{setDay(value);setSelected([]);};
  const shiftDay=(amount:number)=>{const date=parseLocalDate(day);date.setDate(date.getDate()+amount);changeDay(`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`);};
  const exportRows=(items:CoachDay[],format:'xlsx'|'pdf')=>{try{downloadCoachAttendance(items,scope,format);}catch(e){toast.error(attendanceError(e));}};
  const selectedVisible=visible.filter(r=>selected.includes(r.coach_id));
  const toggle=(id:string)=>setSelected(s=>s.includes(id)?s.filter(v=>v!==id):[...s,id]);
  const stats=[{key:'present' as const,label:tab==='daily'?'Present coaches':'Present coach-days',icon:Check,tone:'text-primary'},{key:'absent' as const,label:tab==='daily'?'Absent coaches':'Absent coach-days',icon:X,tone:'text-destructive'},{key:'unmarked' as const,label:tab==='daily'?'Unmarked coaches':'Unmarked coach-days',icon:Clock,tone:'text-muted-foreground'},{key:'assignments' as const,label:'Assignments',icon:Layers,tone:'text-primary'}];
  if(context.isLoading)return <div className="space-y-5"><Skeleton className="h-24 w-full"/><Skeleton className="h-16 w-full"/><Skeleton className="h-96 w-full"/></div>;
  if(context.error)return <section className="space-y-4 border-l-4 border-secondary py-5 pl-5"><h2 className="text-2xl font-semibold">Coach attendance</h2><p role="alert" className="max-w-2xl text-muted-foreground">{attendanceError(context.error)}</p><Button variant="outline" onClick={()=>void context.refetch()}><RefreshCw/>Try again</Button></section>;
  const ctx=context.data; if(!ctx)return null;
  return <div className="min-w-0 space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-5"><div className="flex items-center gap-3"><div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><CalendarCheck className="h-6 w-6"/></div><div><p className="text-xs font-medium uppercase text-muted-foreground">Daily field register</p><h2 className="text-2xl font-bold sm:text-3xl">Coach attendance</h2></div></div><div className="flex flex-wrap gap-2">{ctx.can_manage&&<Button variant="outline" onClick={()=>setSettings(true)} disabled={busy}><Settings2/>Manage register</Button>}<Button variant="ghost" size="icon" title="Refresh register" aria-label="Refresh register" disabled={busy} onClick={()=>void Promise.all([context.refetch(),data.refetch()])}><RefreshCw className={data.isFetching?'animate-spin motion-reduce:animate-none':''}/></Button></div></header>
    <Tabs value={tab} onValueChange={v=>{if(!busy){setTab(v);setSelected([]);}}} className="space-y-5"><div className="flex flex-wrap items-center justify-between gap-3"><TabsList><TabsTrigger value="daily" disabled={busy}><CalendarCheck className="mr-2 h-4 w-4"/>Daily register</TabsTrigger><TabsTrigger value="reports" disabled={busy}><Layers className="mr-2 h-4 w-4"/>Dashboard & reports</TabsTrigger></TabsList><div className="flex gap-2"><Button variant="outline" size="sm" disabled={!ready||!visible.length} onClick={()=>exportRows(visible,'xlsx')}><FileSpreadsheet/>Excel</Button><Button variant="outline" size="sm" disabled={!ready||!visible.length} onClick={()=>exportRows(visible,'pdf')}><FileDown/>PDF</Button></div></div>
    <section className="space-y-4 border-l-4 border-primary bg-muted/40 p-4 sm:p-5">
      {tab==='daily'?<div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-lg font-semibold">{formatLocalDate(day,'EEEE, d MMMM yyyy')}</p><p className="text-xs text-muted-foreground">{ctx.marker?`Attendance marker: ${ctx.marker.name}`:'Administrator register'} · Kenya time</p></div><div className="flex items-center gap-1"><Button variant="ghost" size="icon" title="Previous day" aria-label="Previous day" disabled={busy} onClick={()=>shiftDay(-1)}><ChevronLeft/></Button><Input aria-label="Attendance date" type="date" value={day} max={kenyaToday()} className="w-40" disabled={busy} onChange={e=>e.target.value&&changeDay(e.target.value)}/><Button variant="ghost" size="icon" title="Next day" aria-label="Next day" disabled={busy||day>=kenyaToday()} onClick={()=>shiftDay(1)}><ChevronRight/></Button></div></div>:<div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1"><Label htmlFor="report-start">From</Label><Input id="report-start" type="date" value={start} max={end} onChange={e=>e.target.value&&setStart(e.target.value)}/></div><div className="space-y-1"><Label htmlFor="report-end">To</Label><Input id="report-end" type="date" value={end} min={start} max={kenyaToday()} onChange={e=>e.target.value&&setEnd(e.target.value)}/></div></div>}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground"/><Input aria-label="Search coaches" placeholder="Search coaches" value={search} className="pl-9" disabled={busy} onChange={e=>{setSearch(e.target.value);setSelected([]);}}/></div><Choice label="Coach filter" value={coach} options={[{id:'all',label:'All coaches'},...ctx.roster.map(c=>({id:c.id,label:c.name}))]} disabled={busy} onChange={v=>{setCoach(v);setSelected([]);}}/><Choice label="Venue filter" value={venue} options={[{id:'all',label:'All venues'},...ctx.venues]} disabled={busy} onChange={v=>{setVenue(v);setSelected([]);}}/><Choice label="Activity filter" value={activity} options={[{id:'all',label:'All activities'},...ctx.activities]} disabled={busy} onChange={v=>{setActivity(v);setSelected([]);}}/></div>
    </section>
    <div aria-label="Activity key" className="flex flex-wrap items-center gap-2"><span className="text-xs font-medium text-muted-foreground">Activity key</span>{ctx.activities.filter(a=>a.is_active&&a.id!=='other').map(a=><Badge key={a.id} variant="outline" className={`whitespace-normal ${activityTone(a.id)}`}>{a.code?`${a.code} · ${a.label}`:a.label}</Badge>)}</div>
    {data.error?<p role="alert" className="text-destructive">{attendanceError(data.error)}</p>:range.start>range.end?<p role="alert" className="text-destructive">The end date must be on or after the start date.</p>:<>
    <section className="grid grid-cols-2 gap-0 divide-x border-y lg:grid-cols-4">{stats.map(s=><Button key={s.key} variant="ghost" className="h-auto min-h-24 justify-start whitespace-normal rounded-none p-3 text-left sm:p-5" disabled={!ready} onClick={()=>setDetail({title:s.label,rows:s.key==='assignments'?visible.filter(r=>r.assignments.length):visible.filter(r=>r.status===s.key)})}><div className="flex w-full items-start justify-between gap-2"><div><s.icon className={`mb-2 h-4 w-4 ${s.tone}`}/><span className="block text-3xl font-semibold">{data.isLoading?'—':summary[s.key]}</span><span className="text-xs text-muted-foreground sm:text-sm">{s.label}</span></div><ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground"/></div></Button>)}</section>
    <TabsContent value="daily" className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><Checkbox aria-label="Select visible coaches" disabled={!ready||!visible.length} checked={selectedVisible.length===visible.length&&visible.length>0?true:selectedVisible.length?'indeterminate':false} onCheckedChange={v=>setSelected(v?visible.map(r=>r.coach_id):[])}/><span className="text-sm text-muted-foreground">{selectedVisible.length?`${selectedVisible.length} selected`:`${visible.length} coaches`}</span></div><Button disabled={!ready||!selectedVisible.length} onClick={()=>setEditor(selectedVisible.map(editOf))}><Save/>Mark selected</Button></div>
      {data.isLoading?<Skeleton className="h-64 w-full"/>:!visible.length?<div className="space-y-3 py-12 text-center"><Users className="mx-auto h-8 w-8 text-primary"/><h3 className="font-semibold">{ctx.roster.length?'No coaches match these filters':'Your coach register is ready to start'}</h3>{ctx.can_manage&&!ctx.roster.length&&<Button onClick={()=>setSettings(true)}><Plus/>Add coaches</Button>}</div>:<div className="divide-y border-y">{visible.map(r=><article key={r.coach_id} className="grid min-w-0 gap-3 py-4 sm:grid-cols-[minmax(170px,1fr)_minmax(200px,2fr)_auto] sm:items-center"><div className="flex items-center gap-3"><Checkbox aria-label={`Select ${r.coach_name}`} disabled={!ready} checked={selected.includes(r.coach_id)} onCheckedChange={()=>toggle(r.coach_id)}/><div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-primary">{r.coach_name.split(' ').slice(0,2).map(n=>n[0]).join('')}</div><div className="min-w-0"><p className="break-words font-medium">{r.coach_name}</p><span className={`text-xs capitalize ${r.status==='present'?'text-primary':r.status==='absent'?'text-destructive':'text-muted-foreground'}`}>{r.status}</span></div></div><div className="min-w-0 space-y-2 pl-7 sm:pl-0">{r.assignments.length?<div className="flex flex-wrap gap-2">{r.assignments.map((a,i)=><Badge key={i} variant="outline" className={`max-w-full whitespace-normal break-words ${activityTone(a.activity_id)}`} title={a.detail}><span>{a.code||a.activity} <span className="font-normal">· {a.venue}</span>{a.detail&&<span className="block font-normal">{a.detail}</span>}</span></Badge>)}</div>:<span className="text-xs text-muted-foreground">{r.status==='present'?'No assignments recorded':'—'}</span>}{r.notes&&<p className="break-words text-xs text-muted-foreground">{r.notes}</p>}</div><div className="flex flex-wrap items-center gap-1 pl-7 sm:justify-end sm:pl-0"><Button variant={r.status==='present'?'default':'outline'} size="icon" className="h-9 w-9" aria-label={`Mark ${r.coach_name} present`} title="Mark present" disabled={!ready} onClick={()=>quick(r,'present')}><Check/></Button><Button variant={r.status==='absent'?'destructive':'outline'} size="icon" className="h-9 w-9" aria-label={`Mark ${r.coach_name} absent`} title="Mark absent" disabled={!ready} onClick={()=>quick(r,'absent')}><X/></Button><Button variant="ghost" size="sm" disabled={!ready} onClick={()=>setEditor([editOf(r)])}><Pencil/>Edit</Button><Button variant="ghost" size="icon" className="h-9 w-9" title="Attendance history" aria-label={`History for ${r.coach_name}`} disabled={!r.id||busy} onClick={()=>setHistory(r)}><History/></Button></div></article>)}</div>}
    </TabsContent>
    <TabsContent value="reports" className="space-y-6"><div className="grid gap-6 lg:grid-cols-3">{(['date','venue','activity'] as const).map(kind=><section key={kind} className="min-w-0"><h3 className="mb-3 flex items-center gap-2 border-b pb-3 font-semibold"><MapPin className="h-4 w-4 text-primary"/>By {kind}</h3><div className="space-y-1">{coachBreakdown(visible,kind).map(g=><Button key={g.id} variant="ghost" className="h-auto w-full justify-between whitespace-normal px-0 py-3 text-left" disabled={!ready} onClick={()=>setDetail({title:g.label,rows:kind==='date'?visible.filter(r=>r.date===g.id):filterCoachDays(visible,{...range,coach:'all',venue:kind==='venue'?g.id:'all',activity:kind==='activity'?g.id:'all'})})}><span className="min-w-0 flex-1 break-words">{g.label}</span><span className="ml-3 shrink-0 text-sm text-muted-foreground">{g.present} present · {g.assignments} assignments</span></Button>)}{!visible.length&&<p className="py-8 text-sm text-muted-foreground">No attendance recorded for this selection.</p>}</div></section>)}</div><p className="text-xs text-muted-foreground">Present totals count each coach once per date. Venue totals are non-additive; coaches may work at several venues.</p><ReportTable rows={visible}/></TabsContent>
    </>}
    </Tabs>
    {busy&&<p role="status" className="text-sm text-primary">Saving attendance…</p>}
    {editor&&<AttendanceEditor rows={editor} context={ctx} busy={busy} onClose={()=>setEditor(null)} onSave={save}/>}
    {settings&&<AttendanceSettings context={ctx} onClose={()=>setSettings(false)} onRefresh={()=>context.refetch()}/>}
    {history&&<AttendanceHistory row={history} onClose={()=>setHistory(null)}/>}
    {detail&&<Dialog open onOpenChange={o=>!o&&setDetail(null)}><DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-5xl flex-col"><DialogHeader><DialogTitle>{detail.title}</DialogTitle><DialogDescription>{scope}</DialogDescription></DialogHeader><div className="flex gap-2"><Button variant="outline" disabled={!detail.rows.length} onClick={()=>exportRows(detail.rows,'xlsx')}><FileSpreadsheet/>Excel</Button><Button variant="outline" disabled={!detail.rows.length} onClick={()=>exportRows(detail.rows,'pdf')}><FileDown/>PDF</Button></div><div className="min-h-0 overflow-auto"><ReportTable rows={detail.rows}/></div></DialogContent></Dialog>}
  </div>;
}
function ReportTable({rows}:{rows:CoachDay[]}) {
  return <div className="max-w-full overflow-x-auto border-y"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-muted"><tr>{['Date','Coach','Attendance','Activity','Venue','Notes','Marked by'].map(h=><th key={h} className="px-3 py-3 font-medium">{h}</th>)}</tr></thead><tbody className="divide-y">{coachReportRows(rows).map((r,i)=><tr key={i}>{r.slice(0,7).map((v,j)=><td key={j} className="max-w-64 break-words px-3 py-3 align-top">{v}</td>)}</tr>)}</tbody></table>{!rows.length&&<p className="p-6 text-sm text-muted-foreground">No matching records.</p>}</div>;
}
