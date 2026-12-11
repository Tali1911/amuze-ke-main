import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CheckCircle2, Download, Lock, Unlock } from 'lucide-react';
import { toast } from 'sonner';
import { teamBuildingService } from '@/services/programRegistrationService';
import { DATE_ALREADY_LOCKED, teamBuildingLockService } from '@/services/teamBuildingLockService';
import { quotationService } from '@/services/quotationService';
import { invoiceService } from '@/services/invoiceService';
import { TeamBuildingRow, teamBuildingSummary } from '@/utils/teamBuilding';

interface Props {
  registration: TeamBuildingRow & { id: string };
  onChanged: () => void;
}

/** Staff details and actions for one Team Building booking: mark paid, lock or release its date, quotation. */
export const TeamBuildingBookingPanel: React.FC<Props> = ({ registration, onChanged }) => {
  const queryClient = useQueryClient();
  const summary = teamBuildingSummary(registration);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const lockKey = ['team-building-lock', registration.id];
  const { data: lock, error: lockError } = useQuery({
    queryKey: lockKey,
    queryFn: () => teamBuildingLockService.findForRegistration(registration.id),
  });
  const isPaid = registration.payment_status === 'paid';
  const day = String(registration.event_date || '').slice(0, 10);

  const run = async (action: () => Promise<void>, done: string, reload = false) => {
    setBusy(true);
    try {
      await action();
      toast.success(done);
      setNote('');
      queryClient.invalidateQueries({ queryKey: lockKey });
      queryClient.invalidateQueries({ queryKey: ['team-building-locks'] });
      if (reload) onChanged();
    } catch (e) {
      const message = e instanceof Error ? e.message : '';
      toast.error(message === DATE_ALREADY_LOCKED ? 'Another booking already holds this date at this venue.' : message || 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const markPaid = () => {
    if (!confirm('Mark this booking as paid? Use this only when the money has been received.')) return;
    run(
      () => teamBuildingService.update(registration.id, { status: 'paid', payment_status: 'paid', paid_at: new Date().toISOString() }).then(() => undefined),
      'Booking marked as paid',
      true,
    );
  };

  const lockDate = () => {
    if (note.trim().length < 3) return toast.error('Give a reason for locking this date');
    run(
      () => teamBuildingLockService.lock({ eventDate: day, venue: String(registration.location), note, registrationId: registration.id }),
      'Date locked',
    );
  };

  const releaseDate = () => {
    if (!lock) return;
    if (note.trim().length < 3) return toast.error('Give a reason for releasing this date');
    run(() => teamBuildingLockService.release(lock, note), 'Date released');
  };

  const downloadQuotation = () => {
    try {
      invoiceService.downloadPDF(quotationService.buildTeamBuildingInvoiceShape(registration), 'quotation');
    } catch (e) {
      toast.error((e instanceof Error ? e.message : '') || 'Could not create the quotation');
    }
  };

  return (
    <div className="space-y-3">
      <h4 className="font-semibold">Team Building Booking</h4>
      <div className="space-y-1">
        <p><strong>Organisation:</strong> {summary.organisation}</p>
        <p><strong>Contact Person:</strong> {summary.contactPerson}</p>
        <p><strong>Group Size:</strong> {summary.groupSize}</p>
        <p><strong>Package:</strong> {summary.package}</p>
        {summary.includedAddOn && <p><strong>Included add-on:</strong> {summary.includedAddOn}</p>}
        <p><strong>Format:</strong> {summary.format}</p>
        <p><strong>Programme:</strong> {summary.programme}</p>
        <p><strong>Extras:</strong> {summary.extras.length ? summary.extras.join(', ') : 'None'}</p>
        <p className="break-words"><strong>What has changed in the team:</strong> {summary.teamChange}</p>
        <p><strong>Estimate:</strong> {summary.estimate}</p>
        {summary.quoteNumber && <p><strong>Quote Number:</strong> {summary.quoteNumber}</p>}
        {summary.reference && <p className="break-all"><strong>Payment Reference:</strong> {summary.reference}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={isPaid ? 'default' : 'secondary'}>{summary.payment}</Badge>
        <Badge variant={lock ? 'default' : 'outline'}>{lock ? 'Date locked' : 'Date not locked'}</Badge>
        {summary.dateConflict && <Badge variant="destructive">Date conflict: contact client</Badge>}
      </div>
      {summary.dateConflict && (
        <p className="text-sm text-destructive">
          This client paid, but another booking already held the date at this venue. Agree another date or refund them.
        </p>
      )}
      {lockError && (
        <p className="text-sm text-muted-foreground">Date locks could not be loaded. The Team Building database update may not have been applied yet.</p>
      )}
      <div className="flex flex-col gap-2">
        <Input
          aria-label="Reason for locking or releasing the date"
          placeholder={lock ? 'Reason for releasing the date' : 'Reason for locking the date'}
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
            <Button size="sm" variant="outline" onClick={releaseDate} disabled={busy}>
              <Unlock className="h-4 w-4 mr-1" /> Release date
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={lockDate} disabled={busy || !day}>
              <Lock className="h-4 w-4 mr-1" /> Lock this date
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

export default TeamBuildingBookingPanel;
