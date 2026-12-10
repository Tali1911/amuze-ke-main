import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/hooks/use-toast';
import { outstandingCheckouts, validateReturn, type InventoryItem, type InventoryLocation, type OpenCheckout } from '@/utils/inventory';
import type { InventoryDetail } from '@/utils/inventoryStatDetails';
import { DetailDownloads, DetailTable } from './InventoryStatDialog';

const qty = (n: number) => Number(n).toLocaleString('en-KE', { maximumFractionDigits: 2 });
const day = (iso: string) => new Date(iso).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' });

export interface ReturnSubmit { checkoutId: string; good: number; bad: number; reason: string; note: string }

/** Check in: items come back against the check-out they left on, at the location they left from. */
export const InventoryReturnDialog: React.FC<{
  open: boolean; onClose: () => void; busy: boolean;
  ledger: OpenCheckout[]; items: InventoryItem[]; locations: InventoryLocation[];
  defaultLocationId: string | null; defaultCheckoutId?: string;
  onSubmit: (r: ReturnSubmit) => void;
}> = ({ open, onClose, busy, ledger, items, locations, defaultLocationId, defaultCheckoutId, onSubmit }) => {
  const [locationId, setLocationId] = useState('');
  const [checkoutId, setCheckoutId] = useState('');
  const [form, setForm] = useState({ good: '', bad: '', reason: '', note: '' });

  useEffect(() => {
    if (!open) return;
    const preset = ledger.find(l => l.checkout.id === defaultCheckoutId);
    setLocationId(preset?.checkout.location_id || defaultLocationId || (locations.length === 1 ? locations[0].id : ''));
    setCheckoutId(preset?.checkout.id || '');
    setForm({ good: '', bad: '', reason: '', note: '' });
    // Only when the window opens: later refreshes must not wipe what staff typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const itemName = useMemo(() => new Map(items.map(i => [i.id, i])), [items]);
  const choices = useMemo(() => (locationId ? outstandingCheckouts(ledger, locationId) : []), [ledger, locationId]);
  const chosen = choices.find(c => c.checkout.id === checkoutId);
  const unit = chosen ? itemName.get(chosen.checkout.item_id)?.unit ?? '' : '';
  const bad = Number(form.bad || 0);

  const submit = () => {
    const good = Number(form.good || 0);
    const problem = !locationId ? 'Choose a location.' : validateReturn({ checkoutId, outstanding: chosen?.outstanding ?? 0, good, bad, reason: form.reason });
    if (problem) return void toast({ title: problem, variant: 'destructive' });
    onSubmit({ checkoutId, good, bad, reason: form.reason, note: form.note });
  };

  return (
    <Dialog open={open} onOpenChange={o => !o && onClose()}>
      <DialogContent className="flex max-h-[92dvh] w-[95vw] flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 px-6 pb-4 pt-6 pr-12">
          <DialogTitle>Check items back in</DialogTitle>
          <DialogDescription>Items are checked in against the check-out they left on. Anything that comes back bad stays on record against the person it was given to.</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-4">
          <div className="space-y-1.5">
            <Label>Location</Label>
            <Select value={locationId} onValueChange={v => { setLocationId(v); setCheckoutId(''); }}>
              <SelectTrigger aria-label="Location"><SelectValue placeholder="Choose a location" /></SelectTrigger>
              <SelectContent>{locations.map(l => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {locationId && choices.length === 0 ? (
            <p className="rounded-md border p-3 text-sm text-muted-foreground">Nothing is checked out from this location, so there is nothing to check in. New purchases go in with “Add new stock”.</p>
          ) : (
            <div className="space-y-1.5">
              <Label>Check-out</Label>
              <Select value={checkoutId} onValueChange={setCheckoutId} disabled={!locationId}>
                <SelectTrigger aria-label="Check-out" className="h-auto min-h-10 whitespace-normal text-left"><SelectValue placeholder="Which check-out is coming back?" /></SelectTrigger>
                <SelectContent>
                  {choices.map(c => (
                    <SelectItem key={c.checkout.id} value={c.checkout.id}>
                      {itemName.get(c.checkout.item_id)?.name ?? 'Removed item'} · {qty(c.outstanding)} of {qty(c.quantity)} expected · {c.checkout.assigned_to} · {day(c.checkout.created_at)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {chosen && (
            <>
              <p className="text-sm text-muted-foreground">
                Given to <span className="font-medium text-foreground">{chosen.checkout.assigned_to}</span> · checked out {qty(chosen.quantity)} {unit} ·
                {' '}still expected back: <span className="font-medium text-foreground">{qty(chosen.outstanding)} {unit}</span>
              </p>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="inv-rgood">Came back good</Label>
                  <Input id="inv-rgood" type="number" min="0" step="any" value={form.good} onChange={e => setForm({ ...form, good: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="inv-rbad">Came back bad</Label>
                  <Input id="inv-rbad" type="number" min="0" step="any" value={form.bad} onChange={e => setForm({ ...form, bad: e.target.value })} />
                </div>
              </div>
              {bad > 0 && (
                <div className="space-y-1.5">
                  <Label htmlFor="inv-rreason">Reason for damage / wear (required)</Label>
                  <Textarea id="inv-rreason" rows={2} value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} />
                  <p className="text-xs text-muted-foreground">Recorded against: {chosen.checkout.assigned_to}</p>
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="inv-rnote">Note (optional)</Label>
                <Textarea id="inv-rnote" rows={2} value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} />
              </div>
            </>
          )}
        </div>
        <DialogFooter className="shrink-0 gap-2 border-t bg-background px-6 py-4">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={busy || !chosen}>{busy ? 'Saving…' : 'Check in'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** The "Checked out" tab: who holds what, and damage on record against each person. */
export const InventoryCheckoutsTab: React.FC<{
  ready: boolean; open: OpenCheckout[]; outstanding: InventoryDetail; damage: InventoryDetail; busy: boolean;
  onReturn: (checkoutId: string) => void; onClose: (checkoutId: string) => void;
}> = ({ ready, open, outstanding, damage, busy, onReturn, onClose }) => {
  if (!ready) {
    return (
      <Card><CardContent className="pt-6">
        <p className="font-medium">Check-out and return tracking is not set up in the database yet.</p>
        <p className="mt-1 text-sm text-muted-foreground">Once it is, every check-out will show here with the person it was given to until the items come back.</p>
      </CardContent></Card>
    );
  }
  return (
    <div className="min-w-0 space-y-4">
      <Card className="min-w-0 max-w-full">
        <CardHeader className="p-3 sm:p-6">
          <CardTitle className="text-lg">Still expected back ({open.length})</CardTitle>
          <p className="text-sm text-muted-foreground">{outstanding.description}</p>
          <div className="flex flex-wrap gap-2"><DetailDownloads detail={outstanding} /></div>
        </CardHeader>
        <CardContent className="min-w-0 p-3 pt-0 sm:p-6 sm:pt-0">
          <DetailTable section={outstanding.sections[0]} action={i => (
            <>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => onReturn(open[i].checkout.id)}>Check in</Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => onClose(open[i].checkout.id)}>Used up</Button>
            </>
          )} />
        </CardContent>
      </Card>
      <Card className="min-w-0 max-w-full">
        <CardHeader className="p-3 sm:p-6">
          <CardTitle className="text-lg">Damage and loss by person</CardTitle>
          <p className="text-sm text-muted-foreground">{damage.description}</p>
          <div className="flex flex-wrap gap-2"><DetailDownloads detail={damage} /></div>
        </CardHeader>
        <CardContent className="min-w-0 space-y-4 p-3 pt-0 sm:p-6 sm:pt-0">
          {damage.sections[1].rows.length === 0
            ? <p className="py-6 text-center text-sm text-muted-foreground">{damage.sections[1].empty}</p>
            : damage.sections.map(s => <DetailTable key={s.title} section={s} />)}
        </CardContent>
      </Card>
    </div>
  );
};
