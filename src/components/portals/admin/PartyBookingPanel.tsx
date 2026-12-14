import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CheckCircle2, Download, Lock, Unlock } from 'lucide-react';
import { toast } from 'sonner';
import { partiesService } from '@/services/programRegistrationService';
import { PARTY_SLOT_TAKEN, partiesLockService } from '@/services/partiesLockService';
import { quotationService } from '@/services/quotationService';
import { invoiceService } from '@/services/invoiceService';
import { PartyRow, partySummary } from '@/utils/parties';
import { usePartiesPageConfig } from '@/hooks/usePartiesPageConfig';

interface Props {
  registration: PartyRow & { id: string };
  onChanged: () => void;
}

/** Staff details and actions for one party booking: mark paid, lock or release its time, quotation. */
export const PartyBookingPanel: React.FC<Props> = ({ registration, onChanged }) => {
  const queryClient = useQueryClient();
  const { config } = usePartiesPageConfig();
  const summary = partySummary(registration, config?.pricing);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const lockKey = ['party-lock', registration.id];
  const { data: lock, error: lockError } = useQuery({
    queryKey: lockKey,
    queryFn: () => partiesLockService.findForRegistration(registration.id),
  });
  const isPaid = registration.payment_status === 'paid';
  const day = String(registration.event_date || '').slice(0, 10);
  const start = String(registration.start_time || '').slice(0, 5);
  const end = String(registration.end_time || '').slice(0, 5);

  const run = async (action: () => Promise<void>, done: string, reload = false) => {
    setBusy(true);
    try {
      await action();
      toast.success(done);
      setNote('');
      queryClient.invalidateQueries({ queryKey: lockKey });
      queryClient.invalidateQueries({ queryKey: ['party-locks'] });
      if (reload) onChanged();
    } catch (e) {
      const message = e instanceof Error ? e.message : '';
      toast.error(message === PARTY_SLOT_TAKEN ? PARTY_SLOT_TAKEN : message || 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const markPaid = () => {
    if (!confirm('Mark this party as paid? Use this only when the money has been received.')) return;
    run(
      () => partiesService.update(registration.id, { status: 'paid', payment_status: 'paid', paid_at: new Date().toISOString() }).then(() => undefined),
      'Booking marked as paid',
      true,
    );
  };

  const lockSlot = () => {
    if (note.trim().length < 3) return toast.error('Give a reason for locking this time');
    run(
      () => partiesLockService.lock({ eventDate: day, venue: String(registration.location), startTime: start, endTime: end, note, registrationId: registration.id }),
      'Time locked',
    );
  };

  const releaseSlot = () => {
    if (!lock) return;
    if (note.trim().length < 3) return toast.error('Give a reason for releasing this time');
    run(() => partiesLockService.release(lock, note), 'Time released');
  };

  const downloadQuotation = () => {
    try {
      invoiceService.downloadPDF(quotationService.buildPartyInvoiceShape(registration, config?.pricing), 'quotation');
    } catch (e) {
      toast.error((e instanceof Error ? e.message : '') || 'Could not create the quotation');
    }
  };

  return (
    <div className="space-y-3">
      <h4 className="font-semibold">Party Booking</h4>
      <div className="space-y-1">
        <p><strong>Package:</strong> {summary.packageLabel}</p>
        <p><strong>Age turning:</strong> {summary.ageTurning}</p>
        <p><strong>Age band:</strong> {summary.ageBand}</p>
        <p><strong>Children:</strong> {summary.children}</p>
        <p><strong>Adults added to the bill:</strong> {summary.adultsBilled}</p>
        <p><strong>Time:</strong> {summary.time}</p>
        <p><strong>Extras:</strong> {summary.extras.length ? summary.extras.join(', ') : 'None'}</p>
        <p><strong>Estimate:</strong> {summary.estimate}</p>
        {summary.quoteNumber && <p><strong>Quote Number:</strong> {summary.quoteNumber}</p>}
        {summary.reference && <p className="break-all"><strong>Payment Reference:</strong> {summary.reference}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={isPaid ? 'default' : 'secondary'}>{summary.payment}</Badge>
        <Badge variant={lock ? 'default' : 'outline'}>{lock ? 'Time locked' : 'Time not locked'}</Badge>
        {summary.dateConflict && <Badge variant="destructive">Time conflict: contact client</Badge>}
      </div>
      {summary.dateConflict && (
        <p className="text-sm text-destructive">
          This client paid, but another party already held this time at this venue. Agree another time or refund them.
        </p>
      )}
      {lockError && (
        <p className="text-sm text-muted-foreground">Locked times could not be loaded. The Parties database update may not have been applied yet.</p>
      )}
      <div className="flex flex-col gap-2">
        <Input
          aria-label="Reason for locking or releasing the time"
          placeholder={lock ? 'Reason for releasing the time' : 'Reason for locking the time'}
          value={note}
          maxLength={300}
          onChange={(e) => setNote(e.target.value)}
        />
        <div className="flex flex-wrap gap-2">
          {!isPaid && (
            <Button size="sm" onClick={markPaid} disabled={busy}>
              <CheckCircle2 className="h-4 w-4 mr-1" /> Mark as paid
            </Button>
          )}
          {lock ? (
            <Button size="sm" variant="outline" onClick={releaseSlot} disabled={busy}>
              <Unlock className="h-4 w-4 mr-1" /> Release time
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={lockSlot} disabled={busy || !day || !start || !end}>
              <Lock className="h-4 w-4 mr-1" /> Lock this time
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={downloadQuotation}>
            <Download className="h-4 w-4 mr-1" /> Quotation
          </Button>
        </div>
      </div>
    </div>
  );
};

export default PartyBookingPanel;
