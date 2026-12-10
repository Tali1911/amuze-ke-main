import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import * as XLSX from 'xlsx';
import { ArrowLeftRight, ClipboardCheck, Download, ListChecks, MapPin, Minus, Package, PackagePlus, Pencil, Plus, Search, Archive, Upload, Wrench } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { useSupabaseAuth } from '@/hooks/useSupabaseAuth';
import { inventoryService, INVENTORY_HISTORY_LIMIT } from '@/services/inventoryService';
import {
  INVENTORY_CATEGORIES, INVENTORY_KIND_LABELS, INVENTORY_OUT_REASONS, INVENTORY_UNITS, STOCK_STATUS_LABELS,
  inventoryErrorMessage, isLoss, itemStatus, itemTotal, quantityAt, stockTakeDifference,
  validateMove, validateTransfer, CONDITION_LABELS, INVENTORY_CONDITIONS, conditionAt, validateCondition,
  DAMAGED_REASON, OTHER_REASON, checkoutLedger, checkoutReason, outstandingCheckouts,
  type InventoryCondition, type InventoryItem, type InventoryMoveKind, type StockStatus,
} from '@/utils/inventory';
import { buildMasterRegisterWorkbook, registerLines } from '@/utils/inventorySheet';
import { downloadInventoryReport, inventoryFileDate } from '@/utils/inventoryReportExport';
import { damageDetail, inventoryStatDetail, outstandingDetail, type StatKey } from '@/utils/inventoryStatDetails';
import { InventoryStatDialog, detailFigure } from './InventoryStatDialog';
import { InventoryCheckoutsTab, InventoryReturnDialog } from './InventoryCheckouts';
import { InventoryBulkCountDialog } from './InventoryBulkCountDialog';
import { InventoryImportDialog } from './InventoryImportDialog';

const ALL = 'all';
const kes = (n: number) => `KES ${Math.round(n).toLocaleString('en-KE')}`;
const qty = (n: number) => Number(n).toLocaleString('en-KE', { maximumFractionDigits: 2 });
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const when = (iso: string) => new Date(iso).toLocaleString('en-KE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const STATUS_VARIANT: Record<StockStatus, 'outline' | 'secondary' | 'destructive'> = { in: 'outline', low: 'secondary', out: 'destructive' };
const MOVE_TITLES: Record<InventoryMoveKind, string> = { in: 'Add new stock', out: 'Check stock out', adjust: 'Stock take (physical count)' };

const emptyItem = { id: '', name: '', category: INVENTORY_CATEGORIES[0] as string, unit: INVENTORY_UNITS[0] as string, reorder_level: '', supplier: '', description: '' };
const emptyMove = { itemId: '', locationId: '', quantity: '', reason: '', customReason: '', assignedTo: '', unitCost: '', supplier: '', reference: '', note: '' };
const emptyTransfer = { itemId: '', fromId: '', toId: '', quantity: '', note: '', condition: 'good' as InventoryCondition };
const emptyCondition = { itemId: '', locationId: '', neutral: '', bad: '', note: '' };

const Field: React.FC<{ label: string; htmlFor?: string; children: React.ReactNode }> = ({ label, htmlFor, children }) => (
  <div className="space-y-1.5">
    <Label htmlFor={htmlFor}>{label}</Label>
    {children}
  </div>
);

const Pick: React.FC<{
  label: string; value: string; onChange: (v: string) => void; placeholder: string;
  options: { value: string; label: string }[];
}> = ({ label, value, onChange, placeholder, options }) => (
  <Field label={label}>
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label}><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent>
        {options.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  </Field>
);

export const InventoryManagement: React.FC = () => {
  const { user } = useSupabaseAuth();
  const queryClient = useQueryClient();
  const { data, isLoading, isFetching, error } = useQuery({ queryKey: ['inventory'], queryFn: () => inventoryService.load() });

  const [location, setLocation] = useState(ALL);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState(ALL);
  const [historyKind, setHistoryKind] = useState(ALL);
  const [itemForm, setItemForm] = useState<typeof emptyItem | null>(null);
  const [moveKind, setMoveKind] = useState<InventoryMoveKind | null>(null);
  const [moveForm, setMoveForm] = useState(emptyMove);
  const [transferForm, setTransferForm] = useState<typeof emptyTransfer | null>(null);
  const [locationsOpen, setLocationsOpen] = useState(false);
  const [newLocation, setNewLocation] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(ALL);
  const [conditionForm, setConditionForm] = useState<typeof emptyCondition | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const [statOpen, setStatOpen] = useState<StatKey | null>(null);
  const [returnOpen, setReturnOpen] = useState<{ checkoutId?: string } | null>(null);

  const staffName = (user?.user_metadata?.full_name as string) || user?.email || '';
  const locationId = location === ALL ? null : location;

  const locations = useMemo(() => data?.locations ?? [], [data]);
  const activeLocations = useMemo(() => locations.filter(l => l.is_active), [locations]);
  const items = useMemo(() => (data?.items ?? []).filter(i => i.is_active), [data]);
  const stock = useMemo(() => data?.stock ?? [], [data]);
  const itemById = useMemo(() => new Map((data?.items ?? []).map(i => [i.id, i])), [data]);
  const locationById = useMemo(() => new Map(locations.map(l => [l.id, l])), [locations]);

  // Each figure is the total of the records its panel lists, so the two can never disagree.
  const details = useMemo(() => {
    const ctx = { items, allItems: data?.items ?? [], stock, locations, locationId, monthMoves: data?.monthLosses ?? [] };
    return (['value', 'low', 'items', 'losses'] as StatKey[]).map(key => inventoryStatDetail(key, ctx));
  }, [items, stock, locations, locationId, data]);

  const scopeName = locationId ? locationById.get(locationId)?.name ?? '' : 'all locations';
  const ledger = useMemo(() => checkoutLedger(data?.checkouts ?? [], data?.settlements ?? []), [data]);
  const openCheckouts = useMemo(() => outstandingCheckouts(ledger, locationId), [ledger, locationId]);
  const outstanding = useMemo(() => outstandingDetail(openCheckouts, data?.items ?? [], locations, scopeName), [openCheckouts, data, locations, scopeName]);
  const damage = useMemo(() => damageDetail([...(data?.checkouts ?? []), ...(data?.settlements ?? [])], data?.items ?? [], locations, locationId, scopeName),
    [data, locations, locationId, scopeName]);
  const categories = useMemo(() => [...new Set([...INVENTORY_CATEGORIES, ...items.map(i => i.category)])], [items]);

  const shownItems = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items.filter(i =>
      (category === ALL || i.category === category) &&
      (show === ALL || (show === 'low' ? itemStatus(i, stock, locationId) !== 'in' : conditionAt(stock, i.id, locationId).bad > 0)) &&
      (!term || i.name.toLowerCase().includes(term) || (i.supplier || '').toLowerCase().includes(term) || (i.description || '').toLowerCase().includes(term)));
  }, [items, search, category, show, stock, locationId]);

  const shownHistory = useMemo(() => (data?.history ?? []).filter(t =>
    (!locationId || t.location_id === locationId) &&
    (historyKind === ALL || (historyKind === 'loss' ? isLoss(t)
      : historyKind === 'transfer' ? t.kind.startsWith('transfer') : historyKind === 'return' ? t.kind === 'return' || t.kind === 'close' : t.kind === historyKind))),
  [data, locationId, historyKind]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['inventory'] });
  const fail = (e: unknown) => toast({ title: 'Not saved', description: inventoryErrorMessage(e instanceof Error ? e.message : ''), variant: 'destructive' });
  const run = async (work: () => Promise<void>, done: string, close: () => void) => {
    setBusy(true);
    try {
      await work();
      toast({ title: done });
      close();
      await refresh();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const openMove = (kind: InventoryMoveKind, itemId = '') => {
    setMoveForm({ ...emptyMove, itemId, locationId: locationId || (activeLocations.length === 1 ? activeLocations[0].id : '') });
    setMoveKind(kind);
  };
  const openTransfer = (itemId = '') => setTransferForm({ ...emptyTransfer, itemId, fromId: locationId || '' });

  const moveItem = itemById.get(moveForm.itemId);
  const moveAvailable = moveForm.itemId && moveForm.locationId ? quantityAt(stock, moveForm.itemId, moveForm.locationId) : 0;
  const transferAvailable = transferForm?.itemId && transferForm.fromId
    ? conditionAt(stock, transferForm.itemId, transferForm.fromId)[transferForm.condition] : 0;
  const conditionHeld = conditionForm?.itemId && conditionForm.locationId ? conditionAt(stock, conditionForm.itemId, conditionForm.locationId) : null;

  const openCondition = (itemId: string, atLocation: string) => {
    const c = atLocation ? conditionAt(stock, itemId, atLocation) : null;
    setConditionForm({ ...emptyCondition, itemId, locationId: atLocation, neutral: c ? String(c.neutral) : '', bad: c ? String(c.bad) : '' });
  };
  const submitCondition = () => {
    if (!conditionForm || !conditionHeld) return void toast({ title: 'Choose a location.', variant: 'destructive' });
    const neutral = Number(conditionForm.neutral || 0), bad = Number(conditionForm.bad || 0);
    const problem = validateCondition(conditionHeld.quantity, neutral, bad);
    if (problem) return void toast({ title: problem, variant: 'destructive' });
    void run(() => inventoryService.setCondition({ itemId: conditionForm.itemId, locationId: conditionForm.locationId, neutral, bad, note: conditionForm.note, name: staffName }),
      'Condition updated', () => setConditionForm(null));
  };
  const downloadSheet = () => {
    if (activeLocations.length === 0) return void toast({ title: 'Add a location first.', variant: 'destructive' });
    const date = inventoryFileDate();
    const wb = buildMasterRegisterWorkbook(registerLines(locations, items, stock, locationId),
      { scope: locationId ? locationById.get(locationId)?.name ?? '' : 'All locations', withLocation: !locationId, date });
    XLSX.writeFile(wb, `Amuse_Kenya_Master_Inventory_Register_${date}.xlsx`);
  };
  const downloadReport = () => {
    if (!data || isFetching || shownItems.length === 0) return;
    setReportBusy(true);
    const filters = [
      category === ALL ? 'All categories' : category,
      show === ALL ? 'All items' : show === 'low' ? 'Low or out of stock' : 'Needs attention (bad condition)',
      search.trim() ? `Search: ${search.trim()}` : '',
    ].filter(Boolean).join(' | ');
    void downloadInventoryReport({ items: shownItems, stock, locations, locationId, filters })
      .catch(() => toast({ title: 'Report could not be downloaded. Please try again.', variant: 'destructive' }))
      .finally(() => setReportBusy(false));
  };

  const submitMove = () => {
    if (!moveKind) return;
    const quantity = moveForm.quantity === '' ? NaN : Number(moveForm.quantity);
    const problem = validateMove({ kind: moveKind, itemId: moveForm.itemId, locationId: moveForm.locationId, quantity, reason: moveForm.reason, note: moveForm.note, available: moveAvailable, assignedTo: moveForm.assignedTo, customReason: moveForm.customReason });
    if (problem) return void toast({ title: problem, variant: 'destructive' });
    void run(() => inventoryService.move({
      itemId: moveForm.itemId, locationId: moveForm.locationId, kind: moveKind, quantity,
      reason: moveKind === 'in' ? 'Purchase / delivery' : moveKind === 'adjust' ? 'Stock take' : checkoutReason(moveForm.reason, moveForm.customReason),
      assignedTo: moveForm.assignedTo,
      unitCost: moveKind === 'in' && moveForm.unitCost !== '' ? Number(moveForm.unitCost) : null,
      supplier: moveForm.supplier, reference: moveForm.reference, note: moveForm.note, name: staffName,
    }), moveKind === 'in' ? 'New stock added' : moveKind === 'out' ? 'Stock checked out' : 'Stock take saved', () => setMoveKind(null));
  };

  const closeCheckout = (checkoutId: string) => {
    const note = window.prompt('Why are these items not coming back? (for example: used up during the camp)')?.trim();
    if (!note) return;
    void run(() => inventoryService.closeCheckout({ checkoutId, note, name: staffName }), 'Check-out closed', () => undefined);
  };

  const submitTransfer = () => {
    if (!transferForm) return;
    const quantity = transferForm.quantity === '' ? NaN : Number(transferForm.quantity);
    const problem = validateTransfer({ itemId: transferForm.itemId, fromId: transferForm.fromId, toId: transferForm.toId, quantity, available: transferAvailable });
    if (problem) return void toast({ title: transferForm.condition === 'good' ? problem : problem.replace('available', `in ${CONDITION_LABELS[transferForm.condition].toLowerCase()} condition`), variant: 'destructive' });
    void run(() => inventoryService.transfer({ ...transferForm, quantity, name: staffName }), 'Stock transferred', () => setTransferForm(null));
  };

  const submitItem = () => {
    if (!itemForm) return;
    if (!itemForm.name.trim()) return void toast({ title: 'Give the item a name.', variant: 'destructive' });
    void run(() => inventoryService.saveItem({ ...itemForm, id: itemForm.id || undefined, reorder_level: Number(itemForm.reorder_level) || 0 }),
      itemForm.id ? 'Item updated' : 'Item added. Use “Add new stock” to record how many you have.', () => setItemForm(null));
  };

  const retireItem = (i: InventoryItem) => {
    if (itemTotal(stock, i.id) > 0) return void toast({ title: 'There is still stock left. Check it out or transfer it first.', variant: 'destructive' });
    if (!window.confirm(`Retire "${i.name}"? Its history is kept.`)) return;
    void run(() => inventoryService.retireItem(i.id), 'Item retired', () => undefined);
  };

  const itemOptions = items.map(i => ({ value: i.id, label: i.name }));
  const locationOptions = activeLocations.map(l => ({ value: l.id, label: l.name }));

  if (isLoading) {
    return <div className="space-y-4"><h2 className="text-2xl font-bold">Inventory</h2><p className="text-muted-foreground">Loading stock…</p></div>;
  }
  if (error) {
    return (
      <div className="space-y-4">
        <h2 className="text-2xl font-bold">Inventory</h2>
        <Card><CardContent className="pt-6">
          <p className="font-medium text-destructive">Inventory could not be loaded.</p>
          <p className="text-sm text-muted-foreground mt-1">{inventoryErrorMessage(error instanceof Error ? error.message : '')}</p>
          <Button variant="outline" className="mt-4" onClick={() => void refresh()}>Try again</Button>
        </CardContent></Card>
      </div>
    );
  }

  return (
    <div className="min-w-0 max-w-full space-y-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-2xl font-bold">Inventory</h2>
          <p className="text-muted-foreground">Check stock in and out at each location — every movement is on record, with who was given the items.</p>
        </div>
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end">
          <div className="w-full min-w-0 sm:w-56">
            <Pick label="Location" value={location} onChange={setLocation} placeholder="All locations"
              options={[{ value: ALL, label: 'All locations' }, ...locationOptions]} />
          </div>
          <Button variant="outline" onClick={() => setLocationsOpen(true)}><MapPin className="h-4 w-4 mr-2" />Manage locations</Button>
        </div>
      </div>

      <div className="grid min-w-0 grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
        {details.map(d => {
          const warn = d.key === 'low' && d.value > 0;
          return (
            <button key={d.key} type="button" onClick={() => setStatOpen(d.key as StatKey)} aria-label={`${d.title}: ${detailFigure(d)}. Show the records`}
              className="min-w-0 cursor-pointer rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
              <Card className="h-full min-w-0 transition-shadow hover:shadow-md">
                <CardContent className="p-3 sm:p-6">
                  <p className="text-sm text-muted-foreground">{d.title}</p>
                  <p className={`break-words text-lg font-bold sm:text-2xl ${warn ? 'text-destructive' : ''}`}>{detailFigure(d)}</p>
                  <p className="mt-1 text-xs text-muted-foreground">View and download</p>
                </CardContent>
              </Card>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-2 [&>button]:h-auto [&>button]:min-h-11 [&>button]:whitespace-normal [&>button]:py-2 [&>button>svg]:shrink-0 sm:flex sm:flex-wrap">
        <Button onClick={() => setReturnOpen({})}><Plus className="h-4 w-4 mr-2" />Check in</Button>
        <Button variant="secondary" onClick={() => openMove('out')}><Minus className="h-4 w-4 mr-2" />Check out</Button>
        <Button variant="outline" onClick={() => openMove('in')}><PackagePlus className="h-4 w-4 mr-2" />Add new stock</Button>
        <Button variant="outline" onClick={() => openTransfer()}><ArrowLeftRight className="h-4 w-4 mr-2" />Transfer</Button>
        <Button variant="outline" onClick={() => openMove('adjust')}><ClipboardCheck className="h-4 w-4 mr-2" />Stock take</Button>
        <Button variant="outline" onClick={() => setItemForm({ ...emptyItem })}><Package className="h-4 w-4 mr-2" />New item</Button>
      </div>
      <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2 [&>button]:h-auto [&>button]:min-h-11 [&>button]:whitespace-normal [&>button]:py-2 [&>button>svg]:shrink-0 sm:flex sm:flex-wrap">
        <Button variant="outline" onClick={() => setBulkOpen(true)}><ListChecks className="h-4 w-4 mr-2" />Bulk count</Button>
        <Button variant="outline" onClick={() => setImportOpen(true)}><Upload className="h-4 w-4 mr-2" />Import spreadsheet</Button>
        <Button variant="outline" onClick={downloadSheet}><Download className="h-4 w-4 mr-2" />Download stock sheet</Button>
        <Button variant="outline" onClick={downloadReport} disabled={isFetching || reportBusy || shownItems.length === 0}><Download className="h-4 w-4 mr-2" />{reportBusy ? 'Preparing report…' : 'Download report (PDF)'}</Button>
      </div>

      <Tabs defaultValue="stock" className="min-w-0 max-w-full">
        <TabsList>
          <TabsTrigger value="stock">Stock</TabsTrigger>
          <TabsTrigger value="checkouts">Checked out{openCheckouts.length ? ` (${openCheckouts.length})` : ''}</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>

        <TabsContent value="stock" className="min-w-0 max-w-full">
          <Card className="min-w-0 max-w-full">
            <CardHeader className="p-3 sm:p-6">
              <CardTitle className="text-lg">{locationId ? `Stock at ${locationById.get(locationId)?.name ?? ''}` : 'Stock at all locations'}</CardTitle>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative min-w-0 flex-1">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input aria-label="Search items" placeholder="Search items…" className="pl-9" value={search} onChange={e => setSearch(e.target.value)} />
                </div>
                <div className="sm:w-56">
                  <Select value={category} onValueChange={setCategory}>
                    <SelectTrigger aria-label="Category"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL}>All categories</SelectItem>
                      {categories.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="sm:w-48">
                  <Select value={show} onValueChange={setShow}>
                    <SelectTrigger aria-label="Show"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL}>All items</SelectItem>
                      <SelectItem value="low">Low or out of stock</SelectItem>
                      <SelectItem value="bad">Needs attention (bad condition)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardHeader>
            <CardContent className="min-w-0 p-3 pt-0 sm:p-6 sm:pt-0">
              {shownItems.length === 0 ? (
                <p className="py-8 text-center text-muted-foreground">
                  {items.length === 0 ? 'No items yet. Add your first item with "New item".' : 'No items match your search.'}
                </p>
              ) : (
                  <Table className="min-w-[1350px]" containerClassName="max-w-full overscroll-x-contain" containerProps={{ tabIndex: 0, role: 'region', 'aria-label': 'Inventory stock table' }}>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Item</TableHead>
                        <TableHead>{locationId ? 'Quantity' : 'Quantity by location'}</TableHead>
                        <TableHead className="text-right">Good</TableHead>
                        <TableHead className="text-right">Neutral</TableHead>
                        <TableHead className="text-right">Bad</TableHead>
                        <TableHead className="text-right">Price per unit</TableHead>
                        <TableHead className="text-right">Total amount</TableHead>
                        <TableHead>Description</TableHead>
                        <TableHead>Date updated</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {shownItems.map(i => {
                        const status = itemStatus(i, stock, locationId);
                        const c = conditionAt(stock, i.id, locationId);
                        return (
                          <TableRow key={i.id}>
                            <TableCell className="min-w-[11rem]">
                              <p className="font-medium">{i.name}</p>
                              <p className="text-xs text-muted-foreground">{i.category} · warn below {qty(i.reorder_level)} {i.unit}</p>
                            </TableCell>
                            <TableCell className="whitespace-nowrap">
                              {locationId ? (
                                <span className="font-medium">{qty(quantityAt(stock, i.id, locationId))} {i.unit}</span>
                              ) : (
                                <div className="space-y-0.5">
                                  {activeLocations.map(l => (
                                    <p key={l.id} className="text-sm"><span className="text-muted-foreground">{l.name}:</span> {qty(quantityAt(stock, i.id, l.id))}</p>
                                  ))}
                                  <p className="text-sm font-medium">Total: {qty(itemTotal(stock, i.id))} {i.unit}</p>
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="text-right">{qty(c.good)}</TableCell>
                            <TableCell className="text-right">{qty(c.neutral)}</TableCell>
                            <TableCell className={`text-right ${c.bad > 0 ? 'font-semibold text-destructive' : ''}`}>{qty(c.bad)}</TableCell>
                            <TableCell className="text-right whitespace-nowrap">{Number(i.avg_cost) ? kes(i.avg_cost) : '—'}</TableCell>
                            <TableCell className="text-right whitespace-nowrap">{Number(i.avg_cost) ? kes(c.quantity * Number(i.avg_cost)) : '—'}</TableCell>
                            <TableCell className="max-w-[14rem] text-sm text-muted-foreground">{i.description || '—'}</TableCell>
                            <TableCell className="whitespace-nowrap">{day(c.lastCounted)}</TableCell>
                            <TableCell className="whitespace-nowrap"><Badge variant={STATUS_VARIANT[status]}>{STOCK_STATUS_LABELS[status]}</Badge></TableCell>
                            <TableCell className="text-right whitespace-nowrap">
                              <Button size="sm" variant="ghost" aria-label={`Add new stock of ${i.name}`} onClick={() => openMove('in', i.id)}><PackagePlus className="h-4 w-4" /></Button>
                              <Button size="sm" variant="ghost" aria-label={`Check out ${i.name}`} onClick={() => openMove('out', i.id)}><Minus className="h-4 w-4" /></Button>
                              <Button size="sm" variant="ghost" aria-label={`Transfer ${i.name}`} onClick={() => openTransfer(i.id)}><ArrowLeftRight className="h-4 w-4" /></Button>
                              <Button size="sm" variant="ghost" aria-label={`Change condition of ${i.name}`} onClick={() => openCondition(i.id, locationId || '')}><Wrench className="h-4 w-4" /></Button>
                              <Button size="sm" variant="ghost" aria-label={`Edit ${i.name}`}
                                onClick={() => setItemForm({ id: i.id, name: i.name, category: i.category, unit: i.unit, reorder_level: String(i.reorder_level), supplier: i.supplier || '', description: i.description || '' })}>
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button size="sm" variant="ghost" aria-label={`Retire ${i.name}`} onClick={() => retireItem(i)}><Archive className="h-4 w-4" /></Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="checkouts" className="min-w-0 max-w-full">
          <InventoryCheckoutsTab ready={data?.returnsReady ?? false} open={openCheckouts} outstanding={outstanding} damage={damage} busy={busy}
            onReturn={checkoutId => setReturnOpen({ checkoutId })} onClose={closeCheckout} />
        </TabsContent>

        <TabsContent value="history" className="min-w-0 max-w-full">
          <Card className="min-w-0 max-w-full">
            <CardHeader className="p-3 sm:p-6">
              <CardTitle className="text-lg">Movement history</CardTitle>
              <div className="sm:w-56">
                <Select value={historyKind} onValueChange={setHistoryKind}>
                  <SelectTrigger aria-label="Movement type"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>All movements</SelectItem>
                    <SelectItem value="in">New stock</SelectItem>
                    <SelectItem value="return">Check ins (returns)</SelectItem>
                    <SelectItem value="out">Check outs</SelectItem>
                    <SelectItem value="transfer">Transfers</SelectItem>
                    <SelectItem value="adjust">Stock takes</SelectItem>
                    <SelectItem value="loss">Lost / damaged</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardHeader>
            <CardContent className="min-w-0 p-3 pt-0 sm:p-6 sm:pt-0">
              {shownHistory.length === 0 ? (
                <p className="py-8 text-center text-muted-foreground">No movements to show yet.</p>
              ) : (
                  <Table className="min-w-[1000px]" containerClassName="max-w-full overscroll-x-contain" containerProps={{ tabIndex: 0, role: 'region', 'aria-label': 'Inventory movement history table' }}>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Item</TableHead>
                        <TableHead>Location</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead className="text-right">Change</TableHead>
                        <TableHead className="text-right">Balance after</TableHead>
                        <TableHead>Logged by</TableHead>
                        <TableHead>Details</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {shownHistory.map(t => {
                        const item = itemById.get(t.item_id);
                        const change = Number(t.quantity);
                        return (
                          <TableRow key={t.id}>
                            <TableCell className="whitespace-nowrap">{when(t.created_at)}</TableCell>
                            <TableCell className="font-medium">{item?.name ?? 'Removed item'}</TableCell>
                            <TableCell>{locationById.get(t.location_id)?.name ?? '—'}</TableCell>
                            <TableCell><Badge variant={isLoss(t) || (t.kind === 'return' && Number(t.returned_bad) > 0) ? 'destructive' : 'outline'}>{INVENTORY_KIND_LABELS[t.kind]}</Badge></TableCell>
                            <TableCell className="text-right whitespace-nowrap">{change > 0 ? '+' : ''}{qty(change)} {item?.unit}</TableCell>
                            <TableCell className="text-right">{qty(t.balance_after)}</TableCell>
                            <TableCell>{t.logged_by_name || '—'}</TableCell>
                            <TableCell className="text-sm text-muted-foreground">
                              {[t.kind === 'out' || t.kind === 'close' || (t.kind === 'adjust' && t.reason !== 'Stock take') ? t.reason : null,
                                t.assigned_to ? `${t.kind === 'out' ? 'Assigned to' : 'From'} ${t.assigned_to}` : null,
                                t.kind === 'return' && Number(t.returned_bad) > 0 ? `${qty(Number(t.returned_bad))} came back bad: ${t.reason ?? ''}` : null,
                                t.kind === 'close' && t.settled_qty ? `${qty(Number(t.settled_qty))} not returning` : null,
                                t.kind === 'adjust' && (Number(t.neutral_after) || Number(t.bad_after)) ? `Neutral ${qty(Number(t.neutral_after) || 0)}, Bad ${qty(Number(t.bad_after) || 0)}` : null,
                                t.supplier, t.reference, t.note].filter(Boolean).join(' · ') || '—'}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
              )}
              {(data?.history.length ?? 0) >= INVENTORY_HISTORY_LIMIT && (
                <p className="mt-3 text-xs text-muted-foreground">Showing the latest {INVENTORY_HISTORY_LIMIT} movements.</p>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Check in / check out / stock take */}
      <Dialog open={!!moveKind} onOpenChange={o => !o && setMoveKind(null)}>
        <DialogContent className="flex max-h-[92dvh] w-[95vw] flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 px-6 pb-4 pt-6 pr-12">
            <DialogTitle>{moveKind ? MOVE_TITLES[moveKind] : ''}</DialogTitle>
            <DialogDescription>
              {moveKind === 'adjust' ? 'Enter what you physically counted. The difference is recorded.' : moveKind === 'in' ? 'For newly bought or delivered stock. Items coming back from a check-out go in with Check in.' : 'Choose the item and the location it leaves from, and who it is given to.'}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-4">
            <Pick label="Item" value={moveForm.itemId} onChange={v => setMoveForm({ ...moveForm, itemId: v })} placeholder="Choose an item" options={itemOptions} />
            <Pick label="Location" value={moveForm.locationId} onChange={v => setMoveForm({ ...moveForm, locationId: v })} placeholder="Choose a location" options={locationOptions} />
            {moveForm.itemId && moveForm.locationId && (
              <p className="text-sm text-muted-foreground">Currently at this location: <span className="font-medium text-foreground">{qty(moveAvailable)} {moveItem?.unit}</span></p>
            )}
            <Field label={moveKind === 'adjust' ? 'Counted quantity' : 'Quantity'} htmlFor="inv-qty">
              <Input id="inv-qty" type="number" min="0" step="any" value={moveForm.quantity} onChange={e => setMoveForm({ ...moveForm, quantity: e.target.value })} />
            </Field>
            {moveKind === 'adjust' && moveForm.quantity !== '' && moveForm.itemId && moveForm.locationId && (
              <p className="text-sm text-muted-foreground">Difference: {qty(stockTakeDifference(moveAvailable, Number(moveForm.quantity)))} {moveItem?.unit}</p>
            )}
            {moveKind === 'in' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Unit cost (KES)" htmlFor="inv-cost">
                  <Input id="inv-cost" type="number" min="0" step="any" value={moveForm.unitCost} onChange={e => setMoveForm({ ...moveForm, unitCost: e.target.value })} />
                </Field>
                <Field label="Supplier" htmlFor="inv-supplier">
                  <Input id="inv-supplier" value={moveForm.supplier} onChange={e => setMoveForm({ ...moveForm, supplier: e.target.value })} />
                </Field>
                <Field label="Reference (optional)" htmlFor="inv-ref">
                  <Input id="inv-ref" placeholder="Receipt or delivery number" value={moveForm.reference} onChange={e => setMoveForm({ ...moveForm, reference: e.target.value })} />
                </Field>
              </div>
            )}
            {moveKind === 'out' && (
              <>
                <Field label="Assigned to (required)" htmlFor="inv-assigned">
                  <Input id="inv-assigned" placeholder="Name of the person given the items" value={moveForm.assignedTo} onChange={e => setMoveForm({ ...moveForm, assignedTo: e.target.value })} />
                </Field>
                <Pick label="Reason" value={moveForm.reason} onChange={v => setMoveForm({ ...moveForm, reason: v })} placeholder="Why is it leaving?"
                  options={INVENTORY_OUT_REASONS.map(r => ({ value: r, label: r }))} />
                {moveForm.reason === OTHER_REASON && (
                  <Field label="Other reason (required)" htmlFor="inv-custom-reason">
                    <Input id="inv-custom-reason" placeholder="Type the reason" value={moveForm.customReason} onChange={e => setMoveForm({ ...moveForm, customReason: e.target.value })} />
                  </Field>
                )}
                {moveForm.reason && (
                  <p className="text-xs text-muted-foreground">
                    {moveForm.reason === 'Lost' || moveForm.reason === DAMAGED_REASON
                      ? 'Written off: these items are not expected back.'
                      : 'These items are expected back at this location and stay under this person’s name until checked in.'}
                  </p>
                )}
              </>
            )}
            <Field label={moveKind === 'adjust' || (moveKind === 'out' && moveForm.reason === DAMAGED_REASON) ? 'Note (required)' : 'Note (optional)'} htmlFor="inv-note">
              <Textarea id="inv-note" rows={2} value={moveForm.note} onChange={e => setMoveForm({ ...moveForm, note: e.target.value })} />
            </Field>
          </div>
          <DialogFooter className="shrink-0 gap-2 border-t bg-background px-6 py-4">
            <Button variant="outline" onClick={() => setMoveKind(null)}>Cancel</Button>
            <Button onClick={submitMove} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Transfer */}
      <Dialog open={!!transferForm} onOpenChange={o => !o && setTransferForm(null)}>
        <DialogContent className="flex max-h-[92dvh] w-[95vw] flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 px-6 pb-4 pt-6 pr-12">
            <DialogTitle>Transfer stock</DialogTitle>
            <DialogDescription>Move stock from one location to another in one step.</DialogDescription>
          </DialogHeader>
          {transferForm && (
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-4">
              <Pick label="Item" value={transferForm.itemId} onChange={v => setTransferForm({ ...transferForm, itemId: v })} placeholder="Choose an item" options={itemOptions} />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Pick label="From" value={transferForm.fromId} onChange={v => setTransferForm({ ...transferForm, fromId: v })} placeholder="Sending location" options={locationOptions} />
                <Pick label="To" value={transferForm.toId} onChange={v => setTransferForm({ ...transferForm, toId: v })} placeholder="Receiving location" options={locationOptions} />
              </div>
              <Pick label="Condition" value={transferForm.condition} onChange={v => setTransferForm({ ...transferForm, condition: v as InventoryCondition })} placeholder="Condition"
                options={INVENTORY_CONDITIONS.map(c => ({ value: c, label: CONDITION_LABELS[c] }))} />
              {transferForm.itemId && transferForm.fromId && (
                <p className="text-sm text-muted-foreground">Available to send in {CONDITION_LABELS[transferForm.condition].toLowerCase()} condition: <span className="font-medium text-foreground">{qty(transferAvailable)} {itemById.get(transferForm.itemId)?.unit}</span></p>
              )}
              <Field label="Quantity" htmlFor="inv-tqty">
                <Input id="inv-tqty" type="number" min="0" step="any" value={transferForm.quantity} onChange={e => setTransferForm({ ...transferForm, quantity: e.target.value })} />
              </Field>
              <Field label="Note (optional)" htmlFor="inv-tnote">
                <Textarea id="inv-tnote" rows={2} value={transferForm.note} onChange={e => setTransferForm({ ...transferForm, note: e.target.value })} />
              </Field>
            </div>
          )}
          <DialogFooter className="shrink-0 gap-2 border-t bg-background px-6 py-4">
            <Button variant="outline" onClick={() => setTransferForm(null)}>Cancel</Button>
            <Button onClick={submitTransfer} disabled={busy}>{busy ? 'Saving…' : 'Transfer'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Item */}
      <Dialog open={!!itemForm} onOpenChange={o => !o && setItemForm(null)}>
        <DialogContent className="flex max-h-[92dvh] w-[95vw] flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 px-6 pb-4 pt-6 pr-12">
            <DialogTitle>{itemForm?.id ? 'Edit item' : 'New item'}</DialogTitle>
            <DialogDescription>Quantities are added afterwards with Add new stock or an import.</DialogDescription>
          </DialogHeader>
          {itemForm && (
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-4">
              <Field label="Item name" htmlFor="inv-name">
                <Input id="inv-name" value={itemForm.name} onChange={e => setItemForm({ ...itemForm, name: e.target.value })} />
              </Field>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Pick label="Category" value={itemForm.category} onChange={v => setItemForm({ ...itemForm, category: v })} placeholder="Category"
                  options={INVENTORY_CATEGORIES.map(c => ({ value: c, label: c }))} />
                <Pick label="Unit" value={itemForm.unit} onChange={v => setItemForm({ ...itemForm, unit: v })} placeholder="Unit"
                  options={INVENTORY_UNITS.map(u => ({ value: u, label: u }))} />
                <Field label="Warn me when below" htmlFor="inv-reorder">
                  <Input id="inv-reorder" type="number" min="0" step="any" value={itemForm.reorder_level} onChange={e => setItemForm({ ...itemForm, reorder_level: e.target.value })} />
                </Field>
                <Field label="Usual supplier (optional)" htmlFor="inv-isupplier">
                  <Input id="inv-isupplier" value={itemForm.supplier} onChange={e => setItemForm({ ...itemForm, supplier: e.target.value })} />
                </Field>
              </div>
              <Field label="Description (optional)" htmlFor="inv-description">
                <Textarea id="inv-description" rows={2} placeholder="Size, colour, brand or where it is kept" value={itemForm.description} onChange={e => setItemForm({ ...itemForm, description: e.target.value })} />
              </Field>
              <p className="text-xs text-muted-foreground">The warning level is checked at each location separately.</p>
            </div>
          )}
          <DialogFooter className="shrink-0 gap-2 border-t bg-background px-6 py-4">
            <Button variant="outline" onClick={() => setItemForm(null)}>Cancel</Button>
            <Button onClick={submitItem} disabled={busy}>{busy ? 'Saving…' : 'Save item'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Condition */}
      <Dialog open={!!conditionForm} onOpenChange={o => !o && setConditionForm(null)}>
        <DialogContent className="flex max-h-[92dvh] w-[95vw] flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 px-6 pb-4 pt-6 pr-12">
            <DialogTitle>Change condition</DialogTitle>
            <DialogDescription>
              {conditionForm ? `${itemById.get(conditionForm.itemId)?.name ?? ''}: ` : ''}say how many are Neutral or Bad. The rest count as Good and the quantity stays the same.
            </DialogDescription>
          </DialogHeader>
          {conditionForm && (
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-4">
              <Pick label="Location" value={conditionForm.locationId} placeholder="Choose a location" options={locationOptions}
                onChange={v => { const c = conditionAt(stock, conditionForm.itemId, v); setConditionForm({ ...conditionForm, locationId: v, neutral: String(c.neutral), bad: String(c.bad) }); }} />
              {conditionHeld && (
                <p className="text-sm text-muted-foreground">
                  Held here: <span className="font-medium text-foreground">{qty(conditionHeld.quantity)}</span> · Good after this change:{' '}
                  <span className="font-medium text-foreground">{qty(Math.max(conditionHeld.quantity - Number(conditionForm.neutral || 0) - Number(conditionForm.bad || 0), 0))}</span>
                </p>
              )}
              <div className="grid grid-cols-2 gap-4">
                <Field label="Neutral" htmlFor="inv-cneutral">
                  <Input id="inv-cneutral" type="number" min="0" step="any" value={conditionForm.neutral} onChange={e => setConditionForm({ ...conditionForm, neutral: e.target.value })} />
                </Field>
                <Field label="Bad" htmlFor="inv-cbad">
                  <Input id="inv-cbad" type="number" min="0" step="any" value={conditionForm.bad} onChange={e => setConditionForm({ ...conditionForm, bad: e.target.value })} />
                </Field>
              </div>
              <Field label="Note (optional)" htmlFor="inv-cnote">
                <Textarea id="inv-cnote" rows={2} value={conditionForm.note} onChange={e => setConditionForm({ ...conditionForm, note: e.target.value })} />
              </Field>
            </div>
          )}
          <DialogFooter className="shrink-0 gap-2 border-t bg-background px-6 py-4">
            <Button variant="outline" onClick={() => setConditionForm(null)}>Cancel</Button>
            <Button onClick={submitCondition} disabled={busy}>{busy ? 'Saving…' : 'Save condition'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <InventoryBulkCountDialog open={bulkOpen} onClose={() => setBulkOpen(false)} onSaved={refresh}
        items={items} stock={stock} locations={activeLocations} defaultLocationId={locationId} staffName={staffName} />
      <InventoryImportDialog open={importOpen} onClose={() => setImportOpen(false)} onSaved={refresh}
        items={items} stock={stock} locations={activeLocations} staffName={staffName} />

      <InventoryStatDialog detail={details.find(d => d.key === statOpen) ?? null} onClose={() => setStatOpen(null)} />
      <InventoryReturnDialog open={!!returnOpen} onClose={() => setReturnOpen(null)} busy={busy}
        ledger={ledger} items={data?.items ?? []} locations={activeLocations} defaultLocationId={locationId} defaultCheckoutId={returnOpen?.checkoutId}
        onSubmit={r => void run(() => inventoryService.returnItems({ ...r, name: staffName }), 'Items checked in', () => setReturnOpen(null))} />

      {/* Locations */}
      <Dialog open={locationsOpen} onOpenChange={setLocationsOpen}>
        <DialogContent className="flex max-h-[92dvh] w-[95vw] flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 px-6 pb-4 pt-6 pr-12">
            <DialogTitle>Manage locations</DialogTitle>
            <DialogDescription>Each location keeps its own stock. A location can be retired once it holds no stock.</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-4">
          <div className="space-y-2">
            {locations.map(l => (
              <div key={l.id} className="flex items-center justify-between rounded-md border p-3">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{l.name}</span>
                  {!l.is_active && <Badge variant="secondary">Retired</Badge>}
                </div>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => {
                    const name = window.prompt('New name for this location', l.name)?.trim();
                    if (name && name !== l.name) void run(() => inventoryService.saveLocation({ id: l.id, name }), 'Location renamed', () => undefined);
                  }}>Rename</Button>
                  <Button size="sm" variant="ghost" disabled={busy}
                    onClick={() => void run(() => inventoryService.setLocationActive(l.id, !l.is_active), l.is_active ? 'Location retired' : 'Location restored',
                      () => { if (l.is_active && location === l.id) setLocation(ALL); })}>
                    {l.is_active ? 'Retire' : 'Restore'}
                  </Button>
                </div>
              </div>
            ))}
          </div>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Field label="Add a location" htmlFor="inv-newloc">
                <Input id="inv-newloc" placeholder="e.g. Tigoni store" value={newLocation} onChange={e => setNewLocation(e.target.value)} />
              </Field>
            </div>
            <Button disabled={busy || !newLocation.trim()}
              onClick={() => void run(() => inventoryService.saveLocation({ name: newLocation }), 'Location added', () => setNewLocation(''))}>
              Add
            </Button>
          </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default InventoryManagement;
