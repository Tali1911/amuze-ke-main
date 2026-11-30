import { useEffect, useState } from 'react';
import { CheckCircle, CreditCard, Loader2, Wallet } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useFamilyLedger } from '@/hooks/useFamilyLedger';
import type { CampRegistration } from '@/types/campRegistration';
import { qrCheckInPayment, type QRPaymentLedger } from '@/utils/qrCheckInPayment';

export interface QRCheckInResult {
  registration: CampRegistration;
  message: string;
}

export const QRCheckInPaymentDialog = ({ result, onClose }: { result: QRCheckInResult; onClose: () => void }) => {
  const { refetch } = useFamilyLedger();
  const [data, setData] = useState<QRPaymentLedger>();
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  // Do not expose cached, pre-check-in credit as the remaining balance.
  useEffect(() => {
    let current = true;
    setLoading(true);
    setData(undefined);
    void refetch().then(response => {
      if (current && !response.isError) setData(response.data);
    }).catch(() => {}).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [refetch, result, attempt]);

  const payment = qrCheckInPayment(result.registration, data);
  const money = (amount: number) => `KES ${amount.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const labels = { paid: 'Paid', partial: 'Partially paid', unpaid: 'Unpaid — no full payment recorded' };

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><CheckCircle className="h-5 w-5 text-primary" />QR Check-in Summary</DialogTitle>
          <DialogDescription>{result.message}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1 break-words">
            <p className="font-semibold">{result.registration.parent_name}</p>
            <p className="text-sm text-muted-foreground">{result.registration.registration_number}</p>
            <p className="text-sm">{result.registration.children.map(child => child.childName).join(', ')}</p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
            <span className="flex items-center gap-2 text-sm"><CreditCard className="h-4 w-4" />Booking payment</span>
            <Badge className="whitespace-normal" variant={payment.status === 'paid' ? 'default' : payment.status === 'partial' ? 'secondary' : 'destructive'}>{labels[payment.status]}</Badge>
          </div>
          <div className="space-y-3 border-t pt-4" aria-live="polite">
            {loading ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Checking remaining family prepayment…</p>
            ) : payment.verified ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-sm"><Wallet className="h-4 w-4" />Remaining family prepayment</span>
                  <Badge variant={payment.prepaid ? 'secondary' : 'outline'}>{payment.prepaid ? `Prepaid · ${money(payment.prepaid)}` : 'No remaining prepaid credit'}</Badge>
                </div>
                <div className="flex flex-wrap justify-between gap-2 text-sm"><span>Family balance due</span><span className="font-semibold">{money(payment.balanceDue ?? 0)}</span></div>
              </>
            ) : (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">Family prepayment could not be verified. Do not assume this booking is covered by credit.</p>
                <Button variant="outline" size="sm" onClick={() => setAttempt(value => value + 1)}>Retry balance check</Button>
              </div>
            )}
          </div>
          <Button className="w-full" onClick={onClose}>Done</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};