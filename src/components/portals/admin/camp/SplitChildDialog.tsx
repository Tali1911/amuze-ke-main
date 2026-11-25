import { useEffect, useState } from 'react';
import { Split } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CampRegistration } from '@/types/campRegistration';
import { ParentDetails, ReassignmentPayment, isStaffReassignablePayment, parentDetailsSchema, validatePaymentAllocations } from '@/utils/parentCorrection';
import { parentCorrectionService } from '@/services/parentCorrectionService';
import { ParentContactFields } from './ParentContactFields';
import { toast } from 'sonner';

export function SplitChildDialog({ registration, childIndex, onClose, onUpdated }: {
  registration: CampRegistration; childIndex: number | null; onClose: () => void; onUpdated: (source: CampRegistration) => void;
}) {
  const [details, setDetails] = useState<ParentDetails>({ parent_name: '', email: '', phone: '' });
  const [payments, setPayments] = useState<ReassignmentPayment[]>([]);
  const [allocations, setAllocations] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const child = childIndex === null ? undefined : registration.children[childIndex];

  useEffect(() => {
    if (childIndex === null || !registration.id) return;
    let active = true;
    setDetails({ parent_name: '', email: '', phone: '' }); setAllocations({}); setPayments([]); setError(''); setLoadError(''); setLoading(true);
    parentCorrectionService.getPayments(registration.id).then(rows => { if (active) setPayments(rows); })
      .catch(cause => { if (active) setLoadError(cause instanceof Error ? cause.message : 'Could not load payments.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [childIndex, registration.id]);

  const blocked = payments.some(payment => !isStaffReassignablePayment(payment));
  const allocatedTotal = Object.values(allocations).reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0);
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (childIndex === null || !child || loading || blocked || loadError) return;
    const parsed = parentDetailsSchema.safeParse(details);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message || 'Check the parent details.'); return; }
    setError(''); setSaving(true);
    try {
      validatePaymentAllocations(payments, allocations);
      const result = await parentCorrectionService.splitChild(registration, childIndex, { parent_name: parsed.data.parent_name || '', email: parsed.data.email || '', phone: parsed.data.phone || '' }, payments, allocations);
      onUpdated(result.source); onClose(); toast.success(`${child.childName} reassigned: ${result.split.registration_number}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not reassign this child.'); }
    finally { setSaving(false); }
  };

  return <Dialog open={childIndex !== null} onOpenChange={open => { if (!open && !saving) onClose(); }}>
    <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto" onEscapeKeyDown={event => { if (saving) event.preventDefault(); }} onPointerDownOutside={event => { if (saving) event.preventDefault(); }}>
      <DialogHeader><DialogTitle>Reassign {child?.childName || 'Child'}</DialogTitle><DialogDescription>New Parent / Guardian</DialogDescription></DialogHeader>
      <form onSubmit={save} className="space-y-4">
        <ParentContactFields value={details} onChange={setDetails} disabled={saving} prefix="split-parent" />
        <div className="space-y-3">
          <h4 className="font-semibold">Payment allocation</h4>
          {loading && <p role="status" className="text-sm text-muted-foreground">Loading receipts…</p>}
          {loadError && <p role="alert" className="text-sm text-destructive">{loadError}</p>}
          {!loading && !payments.length && !loadError && <p className="text-sm text-muted-foreground">No payment receipts recorded.</p>}
          {blocked && <p role="alert" className="text-sm text-destructive">Online, invoiced or unconfirmed payments need an Accounts review before this booking can be split.</p>}
          {payments.filter(isStaffReassignablePayment).map(payment => <div key={payment.id} className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
            <Label htmlFor={`allocate-${payment.id}`} className="break-all">{payment.payment_reference || payment.payment_date}<span className="block text-muted-foreground">KES {Number(payment.amount).toLocaleString()}</span></Label>
            <Input id={`allocate-${payment.id}`} aria-label={`Allocate receipt ${payment.payment_reference || payment.payment_date}`} type="number" min={0} max={Number(payment.amount)} step="0.01"
              value={allocations[payment.id] ?? 0} disabled={saving || blocked} onChange={event => setAllocations(current => ({ ...current, [payment.id]: Number(event.target.value) }))} />
          </div>)}
          <div className="flex justify-between text-sm font-semibold"><span>Payments assigned</span><span>KES {allocatedTotal.toFixed(2)}</span></div>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={saving || loading || blocked || !!loadError || !child}><Split className="h-4 w-4 mr-2" />{saving ? 'Reassigning…' : 'Confirm Reassignment'}</Button>
          <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}