import { useEffect, useState } from 'react';
import { Pencil, Save, Mail, Phone, CheckCheck, ListX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { CampRegistration } from '@/types/campRegistration';
import { parentCorrectionService, ParentVisit } from '@/services/parentCorrectionService';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { filterParentVisits, parentDetailsSchema, setVisibleParentVisitSelection } from '@/utils/parentCorrection';
import { ParentContactFields } from './ParentContactFields';
import { toast } from 'sonner';

export function ParentDetailsEditor({ registration, onUpdated, disabled }: {
  registration: CampRegistration; onUpdated: (registration: CampRegistration) => void; disabled: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [bulk, setBulk] = useState(false);
  const [loadingVisits, setLoadingVisits] = useState(false);
  const [visits, setVisits] = useState<ParentVisit[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [visitFilter, setVisitFilter] = useState('');
  useEffect(() => {
    setBulk(false); setVisits([]); setSelected([]); setVisitFilter('');
  }, [registration, editing]);
  useEffect(() => {
    if (!bulk || !registration.id) return;
    let active = true;
    setLoadingVisits(true); setError(''); setVisits([]); setSelected([]); setVisitFilter('');
    parentCorrectionService.getParentVisits(registration.id)
      .then(rows => { if (active) { setVisits(rows); setSelected(registration.id ? [registration.id] : []); } })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : 'Could not load visits.'); })
      .finally(() => { if (active) setLoadingVisits(false); });
    return () => { active = false; };
  }, [bulk, registration.id]);
  const [details, setDetails] = useState({ parent_name: registration.parent_name, email: registration.email, phone: registration.phone });
  useEffect(() => {
    setDetails({ parent_name: registration.parent_name, email: registration.email, phone: registration.phone });
    setEditing(false); setError('');
  }, [registration]);

  const filteredVisits = filterParentVisits(visits, visitFilter);
  const visibleIds = filteredVisits.map(visit => visit.id);
  const allShownSelected = visibleIds.every(id => selected.includes(id));
  const hasShownSelection = visibleIds.some(id => id !== registration.id && selected.includes(id));
  const hiddenSelectedCount = selected.filter(id => !visibleIds.includes(id)).length;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = parentDetailsSchema.safeParse(details);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message || 'Check the parent details.'); return; }
    if (!registration.id) { setError('Missing registration.'); return; }
    if (bulk && (loadingVisits || !visits.length || !selected.includes(registration.id))) {
      setError('Review the visits before saving.'); return;
    }
    setSaving(true); setError('');
    try {
      const contacts = { parent_name: parsed.data.parent_name || '', email: parsed.data.email || '', phone: parsed.data.phone || '' };
      if (bulk) {
        const result = await parentCorrectionService.updateParentVisits(registration.id, contacts, visits.filter(visit => selected.includes(visit.id)));
        onUpdated(result.registration); toast.success(`Parent details corrected on ${result.updated_count} visits`);
      } else {
        const updated = await parentCorrectionService.updateParent(registration.id, contacts, registration.updated_at || null);
        onUpdated(updated); toast.success('Parent details and linked accounts records updated');
      }
      setEditing(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save parent details.'); }
    finally { setSaving(false); }
  };

  if (editing) return <form onSubmit={save} className="space-y-4">
    <ParentContactFields value={details} onChange={setDetails} disabled={saving} prefix="edit-parent" />
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Checkbox id="parent-all-visits" checked={bulk} disabled={saving} onCheckedChange={value => setBulk(value === true)} />
        <Label htmlFor="parent-all-visits">Also correct other bookings for this family</Label>
      </div>
      {bulk && <div className="space-y-3">
        <p className="text-sm text-muted-foreground">Select a booking only if every child listed belongs to this parent. Shared company contacts or matching names do not confirm a family. Reassign unrelated children separately.</p>
        {loadingVisits ? <p role="status">Loading matching visits…</p> : <>
          <div className="space-y-2">
            <Label htmlFor="parent-visit-filter">Filter bookings</Label>
            <Input id="parent-visit-filter" type="search" value={visitFilter} disabled={saving}
              placeholder="Child, parent, email, phone or booking number"
              onChange={event => setVisitFilter(event.target.value)} />
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" disabled={saving || !filteredVisits.length || allShownSelected}
                onClick={() => { if (registration.id) setSelected(ids => setVisibleParentVisitSelection(ids, visibleIds, registration.id, true)); }}>
                <CheckCheck className="h-4 w-4 mr-2" />Select All
              </Button>
              <Button type="button" variant="outline" size="sm" disabled={saving || !hasShownSelection}
                onClick={() => { if (registration.id) setSelected(ids => setVisibleParentVisitSelection(ids, visibleIds, registration.id, false)); }}>
                <ListX className="h-4 w-4 mr-2" />Deselect Shown
              </Button>
            </div>
          </div>
          <p role="status" className="text-sm font-medium">{selected.length} of {visits.length} visits selected · {filteredVisits.length} shown</p>
          {hiddenSelectedCount > 0 && <p className="text-sm text-muted-foreground">{hiddenSelectedCount} selected {hiddenSelectedCount === 1 ? 'booking is' : 'bookings are'} outside this filter{!visibleIds.includes(registration.id || '') ? ', including the current booking' : ''}.</p>}
          {!filteredVisits.length && <p className="text-sm text-muted-foreground">No bookings match this filter.</p>}
          <div className="max-h-60 overflow-y-auto space-y-3">
            {filteredVisits.map(visit => <div key={visit.id} className="flex items-start gap-3 border-b pb-3">
              <Checkbox id={`visit-${visit.id}`} checked={selected.includes(visit.id)} disabled={saving || visit.id === registration.id}
                onCheckedChange={checked => setSelected(ids => checked === true ? [...ids, visit.id] : ids.filter(id => id !== visit.id))} />
              <Label htmlFor={`visit-${visit.id}`} className="min-w-0 space-y-1 leading-normal">
                <span className="block font-semibold break-words">{visit.registration_number}{visit.id === registration.id ? ' (current)' : ''}</span>
                <span className="block break-words">Children: {visit.children.map(child => child.childName || 'Name unavailable').join(', ') || 'No children listed'}</span>
                <span className="block break-words">{visit.parent_name} · {visit.phone}</span>
                <span className="block break-all text-muted-foreground">{visit.email}</span>
                <span className="block break-words text-muted-foreground">{[...new Set(visit.children.flatMap(child => child.selectedDates || []))].sort().join(', ') || visit.created_at?.slice(0, 10) || 'Date unavailable'}</span>
              </Label>
            </div>)}
          </div>
        </>}
      </div>}
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={saving || (bulk && (loadingVisits || !visits.length))}><Save className="h-4 w-4 mr-2" />{saving ? 'Saving…' : bulk ? `Save ${selected.length} Selected Visits` : 'Save Parent Details'}</Button>
      <Button type="button" variant="outline" disabled={saving} onClick={() => { setEditing(false); setError(''); }}>Cancel</Button>
    </div>
  </form>;

  return <div className="space-y-3">
    <div className="grid grid-cols-2 gap-4">
      <div><Label className="text-muted-foreground">Name</Label><p className="font-medium break-words">{registration.parent_name}</p></div>
      <div><Label className="text-muted-foreground">Email</Label><p className="font-medium flex items-center gap-2 break-all"><Mail className="h-4 w-4 shrink-0" />{registration.email}</p></div>
      <div><Label className="text-muted-foreground">Phone</Label><p className="font-medium flex items-center gap-2"><Phone className="h-4 w-4 shrink-0" />{registration.phone}</p></div>
      <div><Label className="text-muted-foreground">Camp Type</Label><p className="font-medium capitalize">{registration.camp_type.replace(/-/g, ' ')}</p></div>
    </div>
    <Button variant="outline" size="sm" disabled={disabled} onClick={() => {
      setDetails({ parent_name: registration.parent_name, email: registration.email, phone: registration.phone }); setEditing(true);
    }}><Pencil className="h-4 w-4 mr-2" />Edit Parent Details</Button>
  </div>;
}