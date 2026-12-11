import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2, Save, UserPlus, UserCheck, MapPin, Tags, History } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { coachAttendanceService, attendanceError } from '@/services/coachAttendanceService';
import { validateCoachEdit, type AttendanceContext, type CoachDay, type CoachEdit } from '@/utils/coachAttendance';
import { toast } from 'sonner';
export function Choice({ label, value, options, onChange, disabled = false }: { label: string; value: string; options: { id: string; label: string }[]; onChange: (v: string) => void; disabled?: boolean }) {
  return <Select value={value || undefined} onValueChange={onChange} disabled={disabled}><SelectTrigger aria-label={label} className="min-w-0 w-full"><SelectValue placeholder={label}/></SelectTrigger><SelectContent>{options.map(o => <SelectItem key={o.id} value={o.id}>{o.label}</SelectItem>)}</SelectContent></Select>;
}
export function AttendanceEditor({ rows, context, onClose, onSave, busy }: { rows: CoachEdit[]; context: AttendanceContext; onClose: () => void; onSave: (rows: CoachEdit[]) => Promise<boolean>; busy: boolean }) {
  const [edit, setEdit] = useState<CoachEdit>({ ...rows[0], assignments: rows.length === 1 ? rows[0].assignments : [] });
  const [error,setError] = useState('');
  const update = (index: number, field: 'activity_id' | 'venue_id' | 'detail', value: string) => setEdit(e => ({ ...e, assignments: e.assignments.map((a,i) => i === index ? { ...a, [field]: value, ...(field === 'activity_id' ? { activity: context.activities.find(k=>k.id===value)?.label || '',code: context.activities.find(k=>k.id===value)?.code || '' } : field === 'venue_id' ? { venue: context.venues.find(k=>k.id===value)?.label || '' } : {}) } : a) }));
  const submit = async () => {
    const values = rows.map(r => ({ ...r, status: edit.status, notes: edit.notes, assignments: edit.assignments }));
    const problem = values.map(validateCoachEdit).find(Boolean);
    if (problem) { setError(problem); return; }
    if (await onSave(values)) onClose();
  };
  return <Dialog open onOpenChange={open => { if(!open && !busy) onClose(); }}><DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl flex-col p-0" onInteractOutside={e=>busy&&e.preventDefault()}>
    <DialogHeader className="shrink-0 border-b p-5 text-left"><DialogTitle>{rows.length > 1 ? `Mark ${rows.length} selected coaches` : context.roster.find(c=>c.id===edit.coach_id)?.name || 'Edit attendance'}</DialogTitle><DialogDescription>Daily attendance and assignments</DialogDescription></DialogHeader>
    <div className="min-h-0 space-y-5 overflow-y-auto p-5">
      <Label>Attendance</Label><div className="grid grid-cols-3 gap-2">{(['present','absent','unmarked'] as const).map(s=><Button key={s} disabled={busy} variant={edit.status===s?'default':'outline'} onClick={()=>setEdit(e=>({...e,status:s,assignments:s==='present'?e.assignments:[]}))} className="capitalize">{s}</Button>)}</div>
      {edit.status==='present' && <section className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><Label>Activities & venues</Label><Button variant="outline" size="sm" disabled={busy || edit.assignments.length >= 50} onClick={()=>setEdit(e=>({...e,assignments:[...e.assignments,{activity_id:'',venue_id:'',activity:'',venue:'',code:'',detail:''}]}))}><Plus/>Add assignment</Button></div>
        {edit.assignments.map((a,i)=><div key={i} className="space-y-3 border-b pb-4"><div className="flex items-center gap-2"><span className="text-xs text-muted-foreground">Assignment {i+1}</span><Button variant="ghost" size="icon" className="ml-auto" title="Remove assignment" aria-label={`Remove assignment ${i+1}`} disabled={busy} onClick={()=>setEdit(e=>({...e,assignments:e.assignments.filter((_,j)=>i!==j)}))}><Trash2/></Button></div><div className="grid gap-3 sm:grid-cols-2"><Choice label={`Activity ${i+1}`} value={a.activity_id} options={context.activities.filter(k=>k.is_active || k.id===a.activity_id)} onChange={v=>update(i,'activity_id',v)} disabled={busy}/><Choice label={`Venue ${i+1}`} value={a.venue_id} options={context.venues.filter(k=>k.is_active || k.id===a.venue_id)} onChange={v=>update(i,'venue_id',v)} disabled={busy}/></div><Label htmlFor={`assignment-${i}`}>{a.activity_id==='other'||a.venue_id==='other'?'Describe Other (required)':'Assignment note (optional)'}</Label><Input id={`assignment-${i}`} value={a.detail} maxLength={500} disabled={busy} onChange={e=>update(i,'detail',e.target.value)}/></div>)}
      </section>}
      <div className="space-y-2"><Label htmlFor="attendance-note">Daily notes (optional)</Label><Textarea id="attendance-note" maxLength={2000} value={edit.notes} disabled={busy} onChange={e=>setEdit(v=>({...v,notes:e.target.value}))}/></div>
      {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    </div><DialogFooter className="shrink-0 border-t p-4"><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={()=>void submit()} disabled={busy}><Save/>{busy?'Saving…':'Save attendance'}</Button></DialogFooter>
  </DialogContent></Dialog>;
}
export function AttendanceSettings({ context, onClose, onRefresh }: { context: AttendanceContext; onClose: ()=>void; onRefresh: ()=>Promise<unknown> }) {
  const [busy,setBusy]=useState(false);
  const [kind,setKind]=useState<'coach'|'activity'|'venue'>('coach');
  const [form,setForm]=useState({id:'',name:'',code:'',profile_id:'none'});
  const [marker,setMarker]=useState(context.marker?.id||'none');
  const run=async(k:'coach'|'activity'|'venue'|'marker',data:Record<string,unknown>)=>{ setBusy(true); try { await coachAttendanceService.manage(k,data); await onRefresh(); setForm({id:'',name:'',code:'',profile_id:'none'}); toast.success('Register settings saved'); } catch(e) { toast.error(attendanceError(e)); } finally { setBusy(false); } };
  const items = kind==='coach'?context.roster.map(r=>({...r,label:r.name,code:''})):kind==='activity'?context.activities:context.venues;
  return <Dialog open onOpenChange={o=>{if(!o&&!busy)onClose();}}><DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl flex-col p-0">
    <DialogHeader className="border-b p-5 text-left"><DialogTitle>Register settings</DialogTitle><DialogDescription>Coaches, activity keys, venues and attendance marker</DialogDescription></DialogHeader>
    <div className="min-h-0 overflow-y-auto p-5"><Tabs value={kind} onValueChange={v=>{setKind(v as typeof kind);setForm({id:'',name:'',code:'',profile_id:'none'});}}><TabsList className="grid w-full grid-cols-3"><TabsTrigger value="coach"><UserPlus className="mr-1 h-4 w-4"/>Coaches</TabsTrigger><TabsTrigger value="activity"><Tags className="mr-1 h-4 w-4"/>Activities</TabsTrigger><TabsTrigger value="venue"><MapPin className="mr-1 h-4 w-4"/>Venues</TabsTrigger></TabsList>
      <TabsContent value={kind} className="space-y-4"><div className="space-y-3 border-b pb-4">
        <Label htmlFor="roster-label">{kind==='coach'?'Coach name':'Label'}</Label><Input id="roster-label" value={form.name} maxLength={120} disabled={busy} onChange={e=>setForm(f=>({...f,name:e.target.value}))}/>
        {kind==='coach'?<><Label>Link staff profile (optional)</Label><Choice label="Staff profile" value={form.profile_id} options={[{id:'none',label:'No linked account'},...context.profiles.map(p=>({id:p.id,label:p.name}))]} disabled={busy} onChange={v=>setForm(f=>({...f,profile_id:v,name:v==='none'?f.name:context.profiles.find(p=>p.id===v)?.name||f.name}))}/></>:<><Label htmlFor="key-code">Short code (optional)</Label><Input id="key-code" maxLength={20} value={form.code} disabled={busy} onChange={e=>setForm(f=>({...f,code:e.target.value}))}/></>}
        <div className="flex gap-2"><Button disabled={busy||!form.name.trim()} onClick={()=>void run(kind,{...form,id:form.id||null,profile_id:form.profile_id==='none'?null:form.profile_id,is_active:form.id?items.find(i=>i.id===form.id)?.is_active??true:true})}><Save/>{form.id?'Save changes':`Add ${kind}`}</Button>{form.id&&<Button variant="ghost" onClick={()=>setForm({id:'',name:'',code:'',profile_id:'none'})}>Cancel edit</Button>}</div>
      </div><div className="divide-y">{items.map(item=><div key={item.id} className="flex flex-wrap items-center gap-2 py-3"><span className="min-w-0 flex-1 break-words text-sm">{item.label}{item.code&&` · ${item.code}`} {!item.is_active&&<Badge variant="outline">Inactive</Badge>}</span>{item.id!=='other'&&<><Button size="sm" variant="ghost" disabled={busy} onClick={()=>setForm({id:item.id,name:item.label,code:item.code,profile_id:kind==='coach'?context.roster.find(r=>r.id===item.id)?.profile_id||'none':'none'})}>Edit</Button><Button size="sm" variant="outline" disabled={busy} onClick={()=>void run(kind,{id:item.id,name:item.label,code:item.code,profile_id:kind==='coach'?context.roster.find(r=>r.id===item.id)?.profile_id:null,is_active:!item.is_active})}>{item.is_active?'Deactivate':'Restore'}</Button></>}</div>)}</div></TabsContent>
    </Tabs><section className="mt-6 space-y-3 border-t pt-5"><Label>Designated attendance marker</Label><Choice label="Attendance marker" value={marker} options={[{id:'none',label:'Administrators only'},...context.profiles.map(p=>({id:p.id,label:p.name}))]} onChange={setMarker} disabled={busy}/><Button variant="outline" disabled={busy} onClick={()=>void run('marker',{id:marker==='none'?null:marker})}><UserCheck/>Save marker</Button><p className="text-xs text-muted-foreground">Administrators retain access. Staff tab access controls where the marker sees this register.</p></section></div>
    <DialogFooter className="border-t p-4"><Button variant="outline" onClick={onClose} disabled={busy}>Done</Button></DialogFooter>
  </DialogContent></Dialog>;
}
export function AttendanceHistory({ row, onClose }: {row:CoachDay;onClose:()=>void}) {
  const history=useQuery({queryKey:['coach-attendance-audit',row.id],queryFn:()=>coachAttendanceService.audit(row.id)});
  return <Dialog open onOpenChange={o=>!o&&onClose()}><DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] flex-col"><DialogHeader><DialogTitle>Attendance history · {row.coach_name}</DialogTitle><DialogDescription>{row.date} · Latest 100 changes</DialogDescription></DialogHeader><div className="min-h-0 divide-y overflow-y-auto">{history.isLoading?<p>Loading history…</p>:history.error?<p role="alert">{attendanceError(history.error)}</p>:history.data?.length?history.data.map(h=><div key={h.id} className="space-y-1 py-3"><div className="flex items-center gap-2"><History className="h-4 w-4 text-primary"/><span className="text-sm font-medium">{h.changed_by_name||'Staff'} · {h.after_data.status}</span></div><p className="text-xs text-muted-foreground">{new Date(h.created_at).toLocaleString('en-GB',{timeZone:'Africa/Nairobi'})} EAT</p><p className="text-sm">{h.after_data.assignments.map(a=>`${a.activity} @ ${a.venue}${a.detail?` · ${a.detail}`:''}`).join('; ')}</p><p className="text-sm">{h.after_data.notes}</p></div>):<p>No recorded changes.</p>}</div></DialogContent></Dialog>;
}
