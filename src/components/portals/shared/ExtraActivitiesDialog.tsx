import React, { useCallback, useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Download, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { invoiceService, InvoiceWithItems } from '@/services/invoiceService';
import { extraActivityService } from '@/services/extraActivityService';
import { buildExtraActivityLine, CUSTOM_ACTIVITY, EXTRA_ACTIVITY_PRESETS } from '@/utils/extraActivities';
import { CampRegistration } from '@/types/campRegistration';

export type ExtraActivityTarget =
  | { kind: 'registration'; registration: CampRegistration; childName?: string }
  | { kind: 'invoice'; invoiceId: string; invoiceNumber: string; customerName?: string };

interface ExtraActivitiesDialogProps {
  target: ExtraActivityTarget | null;
  onClose: () => void;
  onChanged?: () => void;
}

const money = (value: unknown) => `KES ${(Number(value) || 0).toLocaleString()}`;

export const ExtraActivitiesDialog: React.FC<ExtraActivitiesDialogProps> = ({ target, onClose, onChanged }) => {
  const [invoice, setInvoice] = useState<InvoiceWithItems | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [activity, setActivity] = useState(EXTRA_ACTIVITY_PRESETS[0].id);
  const [customName, setCustomName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unitPrice, setUnitPrice] = useState(String(EXTRA_ACTIVITY_PRESETS[0].price));
  const [childName, setChildName] = useState('');

  const registration = target?.kind === 'registration' ? target.registration : null;
  const children = (registration?.children || []).map(child => child.childName).filter(Boolean);
  const targetId = target?.kind === 'registration' ? target.registration.id : target?.invoiceId;

  const load = useCallback(async () => {
    if (!target) return;
    setLoading(true);
    try {
      setInvoice(target.kind === 'registration'
        ? await extraActivityService.getForRegistration(target.registration.id!)
        : await invoiceService.getInvoiceWithItems(target.invoiceId));
    } catch (error: any) {
      toast.error(error?.message || 'Could not load the invoice lines.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetId, target?.kind]);

  useEffect(() => {
    if (!target) return;
    setInvoice(null);
    setActivity(EXTRA_ACTIVITY_PRESETS[0].id);
    setCustomName('');
    setQuantity('1');
    setUnitPrice(String(EXTRA_ACTIVITY_PRESETS[0].price));
    setChildName(target.kind === 'registration' ? target.childName || target.registration.children?.[0]?.childName || '' : '');
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetId, target?.kind]);

  const selectActivity = (value: string) => {
    setActivity(value);
    const preset = EXTRA_ACTIVITY_PRESETS.find(item => item.id === value);
    if (preset) setUnitPrice(String(preset.price));
  };

  const handleAdd = async () => {
    if (!target) return;
    setSaving(true);
    try {
      const preset = EXTRA_ACTIVITY_PRESETS.find(item => item.id === activity);
      const line = buildExtraActivityLine(preset?.label || customName, Number(quantity), Number(unitPrice), childName);
      const updated = target.kind === 'registration'
        ? await extraActivityService.addToRegistration(target.registration, line)
        : await extraActivityService.addItemToInvoice(target.invoiceId, line);
      setInvoice(updated);
      setQuantity('1');
      setCustomName('');
      toast.success(`${line.description} added to invoice ${updated.invoice_number}`);
      onChanged?.();
    } catch (error: any) {
      toast.error(error?.message || 'Could not add the activity.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async (itemId: string, description: string) => {
    if (!invoice || !confirm(`Remove "${description}" from invoice ${invoice.invoice_number}?`)) return;
    setSaving(true);
    try {
      setInvoice(await extraActivityService.removeItem(invoice.id, itemId));
      toast.success('Line removed and invoice total updated');
      onChanged?.();
    } catch (error: any) {
      toast.error(error?.message || 'Could not remove the line.');
    } finally {
      setSaving(false);
    }
  };

  const lineTotal = (Number(quantity) || 0) * (Number(unitPrice) || 0);
  const items = invoice?.items || [];

  return (
    <Dialog open={!!target} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{target?.kind === 'invoice' ? `Invoice ${target.invoiceNumber} — items` : 'Extra activities'}</DialogTitle>
          <DialogDescription>
            {registration
              ? `${registration.parent_name} · booking ${registration.registration_number}. Activities are billed on their own, whether or not the child is checked in to camp.`
              : `${target?.kind === 'invoice' && target.customerName ? `${target.customerName}. ` : ''}Added lines update the invoice total, its PDF and the client statement.`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label>{invoice ? `On invoice ${invoice.invoice_number}` : 'Current lines'}</Label>
            {invoice && items.length > 0 && (
              <Button variant="outline" size="sm" onClick={() => invoiceService.downloadPDF(invoice)}>
                <Download className="h-4 w-4 mr-1" /> Invoice PDF
              </Button>
            )}
          </div>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : items.length === 0 ? (
            <p className="text-sm text-muted-foreground">No activities added yet.</p>
          ) : (
            <div className="border rounded-lg divide-y divide-border">
              {items.map(item => (
                <div key={item.id} className="flex items-center justify-between gap-2 p-2 text-sm">
                  <div className="min-w-0">
                    <div className="font-medium break-words">{item.description}</div>
                    <div className="text-xs text-muted-foreground">{item.quantity} × {money(item.unit_price)}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="font-medium">{money(item.line_total)}</span>
                    <Button variant="ghost" size="icon" title="Remove line" disabled={saving} onClick={() => handleRemove(item.id!, item.description)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
              <div className="flex justify-between p-2 text-sm font-semibold">
                <span>Invoice total</span>
                <span>{money(invoice?.total_amount)}</span>
              </div>
            </div>
          )}
        </div>

        <Separator />

        <div className="space-y-3">
          <Label className="text-base">Add an activity</Label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="extra-activity">Activity</Label>
              <Select value={activity} onValueChange={selectActivity}>
                <SelectTrigger id="extra-activity"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {EXTRA_ACTIVITY_PRESETS.map(preset => (
                    <SelectItem key={preset.id} value={preset.id}>{preset.label}</SelectItem>
                  ))}
                  <SelectItem value={CUSTOM_ACTIVITY}>Other activity…</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {activity === CUSTOM_ACTIVITY && (
              <div className="space-y-1">
                <Label htmlFor="extra-activity-name">Activity name</Label>
                <Input id="extra-activity-name" value={customName} onChange={e => setCustomName(e.target.value)} placeholder="e.g. Pottery" />
              </div>
            )}
            {children.length > 1 ? (
              <div className="space-y-1">
                <Label htmlFor="extra-activity-child">Child</Label>
                <Select value={childName} onValueChange={setChildName}>
                  <SelectTrigger id="extra-activity-child"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {children.map(name => <SelectItem key={name} value={name}>{name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            ) : target?.kind === 'invoice' ? (
              <div className="space-y-1">
                <Label htmlFor="extra-activity-child">Child (optional)</Label>
                <Input id="extra-activity-child" value={childName} onChange={e => setChildName(e.target.value)} />
              </div>
            ) : null}
            <div className="space-y-1">
              <Label htmlFor="extra-activity-qty">Quantity</Label>
              <Input id="extra-activity-qty" type="number" min={1} value={quantity} onChange={e => setQuantity(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="extra-activity-price">Amount each (KES)</Label>
              <Input id="extra-activity-price" type="number" min={0} value={unitPrice} onChange={e => setUnitPrice(e.target.value)} />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground">Line total: <strong className="text-foreground">{money(lineTotal)}</strong></span>
            <Button onClick={handleAdd} disabled={saving || loading}>
              <Plus className="h-4 w-4 mr-1" /> {saving ? 'Saving…' : 'Add to invoice'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
