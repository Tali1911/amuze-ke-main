import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/hooks/use-toast';
import { inventoryService } from '@/services/inventoryService';
import { parseInventoryWorkbook } from '@/utils/inventorySheet';
import {
  countIsReady, countPayload, countSummary, diffCount, inventoryErrorMessage, normalizeItemName,
  type CountRow, type InventoryItem, type InventoryLocation, type InventoryStockRow,
} from '@/utils/inventory';
import { InventoryCountRows } from './InventoryCountRows';

const NEW = '__new';
const SKIP = '__skip';
interface ImportSheet { name: string; rows: CountRow[]; target: string; problem?: string }

const titleCase = (s: string) => s.toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase());

/** Upload the stock workbook (one sheet per location), review every row, then apply. */
export const InventoryImportDialog: React.FC<{
  open: boolean; onClose: () => void; onSaved: () => Promise<unknown> | void;
  items: InventoryItem[]; stock: InventoryStockRow[]; locations: InventoryLocation[]; staffName: string;
}> = ({ open, onClose, onSaved, items, stock, locations, staffName }) => {
  const [fileName, setFileName] = useState('');
  const [sheets, setSheets] = useState<ImportSheet[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (open) { setFileName(''); setSheets([]); } }, [open]);

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed = parseInventoryWorkbook(await file.arrayBuffer());
      setFileName(file.name);
      setSheets(parsed.map(s => ({
        ...s,
        // A sheet is matched to a location only when the names are the same; otherwise staff choose.
        target: s.rows.length === 0 ? SKIP : locations.find(l => normalizeItemName(l.name) === normalizeItemName(s.name))?.id ?? '',
      })));
    } catch {
      toast({ title: 'That file could not be read', description: 'Upload an Excel workbook (.xlsx) in the stock sheet layout.', variant: 'destructive' });
    }
  };

  const sheetCounts = useMemo(() => {
    const where = new Map<string, string[]>();
    sheets.forEach(s => { if (s.target !== SKIP) s.rows.forEach(r => { if (!r.skip) { const k = normalizeItemName(r.name); where.set(k, [...(where.get(k) || []), s.name]); } }); });
    return where;
  }, [sheets]);

  const views = useMemo(() => sheets.map(s => {
    const lines = diffCount(s.rows, items, stock, s.target && s.target !== NEW && s.target !== SKIP ? s.target : null);
    return { sheet: s, lines, summary: countSummary(lines) };
  }), [sheets, items, stock]);

  const active = views.filter(v => v.sheet.target !== SKIP);
  const ready = active.length > 0 && active.every(v => v.sheet.target !== '' && countIsReady(v.lines) && countPayload(v.lines).length > 0);
  const undecided = active.reduce((n, v) => n + v.summary.held, 0);

  const patchRow = (sheetIndex: number, rowIndex: number, patch: Partial<CountRow>) =>
    setSheets(all => all.map((s, i) => i !== sheetIndex ? s : {
      ...s,
      // Once staff correct a row, the numbers they typed replace what the sheet said.
      rows: s.rows.map((r, j) => j !== rowIndex ? r : { ...r, ...patch, ...('skip' in patch || 'name' in patch ? {} : { statedGood: null, quantityText: undefined }) }),
    }));
  const setTarget = (sheetIndex: number, target: string) => setSheets(all => all.map((s, i) => i === sheetIndex ? { ...s, target } : s));

  const apply = async () => {
    setBusy(true);
    const saved: string[] = [];
    let failed = '';
    try {
      for (const [index, sheet] of sheets.entries()) {
        if (sheet.target === SKIP) continue;
        failed = sheet.name;
        let locationId = sheet.target;
        if (locationId === NEW) {
          locationId = await inventoryService.createLocation(titleCase(sheet.name));
          setTarget(index, locationId); // so a retry does not create it twice
        }
        // Items an earlier sheet just created are matched by name in the database.
        const lines = diffCount(sheet.rows, items, stock, locationId);
        await inventoryService.bulkCount({ locationId, rows: countPayload(lines), note: `Imported from ${fileName}`, name: staffName });
        saved.push(sheet.name);
      }
      toast({ title: 'Spreadsheet imported', description: `Saved ${saved.join(', ')}.` });
      onClose();
    } catch (e) {
      toast({
        title: `"${failed}" was not saved`,
        description: `${inventoryErrorMessage(e instanceof Error ? e.message : '')}${saved.length ? ` Already saved: ${saved.join(', ')}.` : ''}`,
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
      await onSaved();
    }
  };

  return (
    <Dialog open={open} onOpenChange={o => !o && onClose()}>
      <DialogContent className="flex h-[92dvh] w-[95vw] max-w-5xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 px-6 pb-4 pt-6 pr-12">
          <DialogTitle>Import spreadsheet</DialogTitle>
          <DialogDescription>
            Upload the Master Inventory Register, or the older workbook with one sheet per location. Choose the location each sheet belongs to; the Summary, Priced Items and Notes sheets are reports and are not imported. Nothing is saved until you press Apply, and an item that is not on a sheet is left as it is.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-4">
        <div className="space-y-1.5">
          <Label htmlFor="inv-import-file">Stock workbook (.xlsx)</Label>
          <Input id="inv-import-file" type="file" accept=".xlsx,.xls" onChange={e => void readFile(e.target.files?.[0])} />
        </div>

        {views.length > 0 && (
          <Tabs defaultValue={views[0].sheet.name}>
            <TabsList className="flex-wrap h-auto">
              {views.map(v => (
                <TabsTrigger key={v.sheet.name} value={v.sheet.name}>
                  {v.sheet.name}{v.sheet.target !== SKIP && v.summary.held > 0 ? ` (${v.summary.held})` : ''}
                </TabsTrigger>
              ))}
            </TabsList>
            {views.map((v, sheetIndex) => (
              <TabsContent key={v.sheet.name} value={v.sheet.name} className="space-y-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <div className="space-y-1.5 sm:w-72">
                    <Label>Save this sheet to</Label>
                    <Select value={v.sheet.target} onValueChange={t => setTarget(sheetIndex, t)}>
                      <SelectTrigger aria-label={`Location for sheet ${v.sheet.name}`}><SelectValue placeholder="Choose a location" /></SelectTrigger>
                      <SelectContent>
                        {locations.map(l => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}
                        {!locations.some(l => normalizeItemName(l.name) === normalizeItemName(v.sheet.name)) && (
                          <SelectItem value={NEW}>Create location “{titleCase(v.sheet.name)}”</SelectItem>
                        )}
                        <SelectItem value={SKIP}>Skip this sheet</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {v.sheet.target !== SKIP && (
                    <div className="flex flex-wrap gap-2">
                      <Badge>{v.summary.new} new</Badge>
                      <Badge variant="secondary">{v.summary.changed} will change</Badge>
                      <Badge variant="outline">{v.summary.unchanged} no change</Badge>
                      {v.summary.held > 0 && <Badge variant="destructive">{v.summary.held} need a decision</Badge>}
                      {v.summary.skipped > 0 && <Badge variant="outline">{v.summary.skipped} skipped</Badge>}
                    </div>
                  )}
                </div>
                {v.sheet.problem ? (
                  <p className="text-sm text-destructive">{v.sheet.problem}</p>
                ) : v.sheet.target === SKIP ? (
                  <p className="py-6 text-center text-muted-foreground">This sheet will not be imported.</p>
                ) : (
                  <InventoryCountRows lines={v.lines} editableName allowSkip
                    onChange={(rowIndex, patch) => patchRow(sheetIndex, rowIndex, patch)}
                    hint={line => {
                      const others = (sheetCounts.get(normalizeItemName(line.row.name)) || []).filter(n => n !== v.sheet.name);
                      const also = others.length ? `Same item as on ${[...new Set(others)].join(', ')}` : '';
                      const unit = line.row.unit && line.row.unit !== 'pcs' ? `Counted in ${line.row.unit}` : '';
                      return [line.row.category, also, unit].filter(Boolean).join(' · ') || undefined;
                    }} />
                )}
              </TabsContent>
            ))}
          </Tabs>
        )}

        </div>
        <DialogFooter className="shrink-0 gap-2 border-t bg-background px-6 py-4 sm:items-center">
          {views.length > 0 && !ready && (
            <p className="text-sm text-muted-foreground sm:mr-auto">
              {undecided > 0 ? `${undecided} row${undecided === 1 ? '' : 's'} need a number or a skip before you can apply.` : 'Choose a location for every sheet before you apply.'}
            </p>
          )}
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void apply()} disabled={busy || !ready}>{busy ? 'Saving…' : 'Apply'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
