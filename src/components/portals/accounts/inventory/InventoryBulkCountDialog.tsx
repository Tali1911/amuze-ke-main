import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/hooks/use-toast';
import { inventoryService } from '@/services/inventoryService';
import {
  countSummary, inventoryErrorMessage, validateCountRow,
  type CountLine, type CountRow, type InventoryItem, type InventoryLocation, type InventoryStockRow,
} from '@/utils/inventory';
import { InventoryCountRows } from './InventoryCountRows';

/** One editable table of a location's items, saved as a single count. */
export const InventoryBulkCountDialog: React.FC<{
  open: boolean; onClose: () => void; onSaved: () => Promise<unknown> | void;
  items: InventoryItem[]; stock: InventoryStockRow[]; locations: InventoryLocation[];
  defaultLocationId: string | null; staffName: string;
}> = ({ open, onClose, onSaved, items, stock, locations, defaultLocationId, staffName }) => {
  const [locationId, setLocationId] = useState('');
  const [edits, setEdits] = useState<Record<string, Partial<CountRow>>>({});
  const [showAll, setShowAll] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) { setLocationId(defaultLocationId || (locations.length === 1 ? locations[0].id : '')); setEdits({}); setNote(''); setShowAll(false); }
  }, [open, defaultLocationId, locations]);

  const shown = useMemo(() => {
    const held = new Map(stock.filter(s => s.location_id === locationId).map(s => [s.item_id, s]));
    return items.filter(i => showAll || held.has(i.id) || edits[i.id]).map(item => ({ item, held: held.get(item.id) }));
  }, [items, stock, locationId, showAll, edits]);

  const lines: CountLine[] = useMemo(() => shown.map(({ item, held }) => {
    const row: CountRow = {
      name: item.name, quantity: Number(held?.quantity) || 0, neutral: Number(held?.qty_neutral) || 0, bad: Number(held?.qty_bad) || 0,
      ...edits[item.id],
    };
    const problem = validateCountRow(row);
    const same = !!held && Number(held.quantity) === row.quantity && (Number(held.qty_neutral) || 0) === row.neutral && (Number(held.qty_bad) || 0) === row.bad;
    // An item not kept here and left untouched is not part of the count.
    const untouched = !held && !edits[item.id];
    return { row, itemId: item.id, status: problem ? 'held' : untouched ? 'skipped' : same ? 'unchanged' : 'changed', problem: problem ?? undefined };
  }), [shown, edits]);

  const summary = countSummary(lines);
  const sendable = lines.filter(l => l.status === 'changed' || l.status === 'unchanged');

  const save = async () => {
    setBusy(true);
    try {
      const result = await inventoryService.bulkCount({
        locationId, note: note.trim() || 'Bulk count', name: staffName,
        rows: sendable.map(l => ({ item_id: l.itemId!, name: l.row.name, quantity: l.row.quantity, neutral: l.row.neutral, bad: l.row.bad, unit: null, price: null, description: null })),
      });
      toast({ title: 'Count saved', description: `${result.changed} changed, ${result.unchanged} confirmed with no change.` });
      onClose();
      await onSaved();
    } catch (e) {
      toast({ title: 'Not saved', description: inventoryErrorMessage(e instanceof Error ? e.message : ''), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={o => !o && onClose()}>
      <DialogContent className="flex h-[92dvh] w-[95vw] max-w-4xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 px-6 pb-4 pt-6 pr-12">
          <DialogTitle>Bulk count</DialogTitle>
          <DialogDescription>Type what you counted at one location and save the whole count in one go. Good is whatever is not Neutral or Bad.</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="space-y-1.5 sm:w-64">
            <Label>Location</Label>
            <Select value={locationId} onValueChange={v => { setLocationId(v); setEdits({}); }}>
              <SelectTrigger aria-label="Count location"><SelectValue placeholder="Choose a location" /></SelectTrigger>
              <SelectContent>{locations.map(l => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={showAll} onCheckedChange={v => setShowAll(v === true)} />
            Also show items not kept at this location
          </label>
        </div>
        {!locationId ? (
          <p className="py-6 text-center text-muted-foreground">Choose a location to start counting.</p>
        ) : lines.length === 0 ? (
          <p className="py-6 text-center text-muted-foreground">Nothing is kept here yet. Tick the box above to count items from the full list.</p>
        ) : (
          <>
            <InventoryCountRows lines={lines}
              onChange={(i, patch) => setEdits(e => ({ ...e, [lines[i].itemId!]: { ...e[lines[i].itemId!], ...patch } }))} />
            <p className="text-sm text-muted-foreground">
              {summary.changed} will change · {summary.unchanged} confirmed with no change{summary.held ? ` · ${summary.held} need correcting` : ''}
            </p>
          </>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="inv-bulk-note">Note (optional)</Label>
          <Input id="inv-bulk-note" placeholder="e.g. Weekly count" value={note} onChange={e => setNote(e.target.value)} />
        </div>
        </div>
        <DialogFooter className="shrink-0 gap-2 border-t bg-background px-6 py-4">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void save()} disabled={busy || !locationId || summary.held > 0 || sendable.length === 0}>
            {busy ? 'Saving…' : 'Save count'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
