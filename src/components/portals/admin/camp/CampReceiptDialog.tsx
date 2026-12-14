import React, { useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { CampRegistration } from '@/types/campRegistration';
import { CampReceipt, PaymentReceiptMode, paymentReceiptProjection } from '@/utils/campReceipt';
import { formatShortDate } from '@/utils/dateMapper';
import { printCampReceipt } from '@/utils/printReceipt';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  registration: CampRegistration;
  receipt: CampReceipt;
  amountPaid: number;
  discount: number;
}

export function CampReceiptDialog({ open, onOpenChange, registration, receipt, amountPaid, discount }: Props) {
  const [mode, setMode] = useState<PaymentReceiptMode>('full');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const preview = useMemo(() => paymentReceiptProjection(receipt, discount, amountPaid, mode, selectedKeys),
    [receipt, discount, amountPaid, mode, selectedKeys]);

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-w-xl w-[calc(100%-2rem)] max-h-[90dvh] flex flex-col overflow-hidden">
      <DialogHeader className="shrink-0">
        <DialogTitle>Choose receipt</DialogTitle>
        <DialogDescription>Show what the client paid and what it covers. Printing does not change their account.</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 overflow-y-auto space-y-5 pr-1">
        <RadioGroup aria-label="Receipt type" value={mode} onValueChange={value => setMode(value as PaymentReceiptMode)}>
          <div className="flex items-start gap-3 rounded-lg border p-3">
            <RadioGroupItem id="receipt-full" value="full" className="mt-1" />
            <Label htmlFor="receipt-full" className="leading-relaxed cursor-pointer">Full payment receipt
              <span className="block text-xs font-normal text-muted-foreground">All money received, with attended services and any unallocated advance.</span>
            </Label>
          </div>
          <div className="flex items-start gap-3 rounded-lg border p-3">
            <RadioGroupItem id="receipt-selected" value="selected" className="mt-1" />
            <Label htmlFor="receipt-selected" className="leading-relaxed cursor-pointer">Selected days receipt
              <span className="block text-xs font-normal text-muted-foreground">Only the children and attended days you choose.</span>
            </Label>
          </div>
        </RadioGroup>
        {mode === 'selected' && <fieldset className="space-y-2">
          <legend className="text-sm font-semibold mb-2">Choose attended days</legend>
          {preview.candidates.length === 0 && <p className="text-sm text-muted-foreground">No attended days are recorded for this booking.</p>}
          {preview.candidates.map((line, index) => <div key={line.key} className="flex items-start gap-3 rounded-lg border p-3">
            <Checkbox id={`receipt-day-${index}`} disabled={line.amount <= 0} checked={selectedKeys.includes(line.key)}
              onCheckedChange={checked => setSelectedKeys(keys => checked === true ? [...new Set([...keys, line.key])] : keys.filter(key => key !== line.key))} />
            <Label htmlFor={`receipt-day-${index}`} className="leading-relaxed cursor-pointer min-w-0">
              {line.childName} — {formatShortDate(line.date)} — {line.session}
              <span className="block text-xs font-normal text-muted-foreground">KES {line.amount.toFixed(2)} covered{line.amount < line.charge ? ' (part payment)' : ''}</span>
            </Label>
          </div>)}
        </fieldset>}
        <section aria-label="Receipt preview" className="rounded-lg border p-3 space-y-3">
          <h3 className="text-sm font-semibold">Receipt preview</h3>
          {preview.lines.map(line => <div key={line.key} className="flex justify-between gap-3 text-sm">
            <span className="min-w-0">{line.childName} — {formatShortDate(line.date)}<span className="block text-muted-foreground">{line.session}{line.amount < line.charge ? ' (part payment)' : ''}</span></span>
            <span className="shrink-0">KES {line.amount.toFixed(2)}</span>
          </div>)}
          {preview.advance > 0 && <div className="flex justify-between gap-3 text-sm">
            <span>Advance payment — not yet allocated to attended services</span><span className="shrink-0">KES {preview.advance.toFixed(2)}</span>
          </div>}
          <div className="border-t pt-3 flex justify-between gap-3 text-sm font-semibold">
            <span>{mode === 'full' ? 'Total received' : 'Amount covered by this receipt'}</span><span className="shrink-0">KES {preview.total.toFixed(2)}</span>
          </div>
          {mode === 'selected' && <p className="text-xs text-muted-foreground">This covers part of an existing payment, not an additional payment.</p>}
        </section>
        {preview.candidates.length > 0 && <p className="text-xs text-muted-foreground">Where no per-day payment allocation is recorded, this preview applies the booking discount and received money to the oldest attended days first. This does not move money in the client account.</p>}
        {amountPaid <= 0 && <p role="alert" className="text-sm text-destructive">No received payment is recorded. Record the payment before issuing a receipt.</p>}
      </div>
      <DialogFooter className="shrink-0 gap-2">
        <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button disabled={preview.total <= 0} onClick={() => printCampReceipt({ registration, receipt: preview,
          paymentMethod: registration.payment_method, paymentReference: registration.payment_reference || undefined })}>Print / Save PDF</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}