import type { CampRegistration } from '@/types/campRegistration';
import type { loadClientLedger } from '@/services/clientStatementService';
import { verifiedFamilyStatement } from './familyCredit';

export type QRPaymentLedger = Awaited<ReturnType<typeof loadClientLedger>>;

/** Registration payment and remaining family credit are separate facts. */
export const qrCheckInPayment = (registration: CampRegistration, ledger?: QRPaymentLedger) => {
  const status = registration.payment_status === 'paid' ? 'paid'
    : registration.payment_status === 'partial' ? 'partial' : 'unpaid';
  const statement = ledger && registration.id
    ? verifiedFamilyStatement({ ...registration, id: registration.id }, ledger.source, ledger.statements)
    : undefined;
  return {
    status,
    verified: Boolean(statement),
    prepaid: statement ? Math.max(0, -statement.balanceDue) : undefined,
    balanceDue: statement ? Math.max(0, statement.balanceDue) : undefined,
  };
};