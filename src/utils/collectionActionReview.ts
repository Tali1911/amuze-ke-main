import { CollectionBalance } from './familyCredit';

export type CollectionAction = 'pdf' | 'family-pdf' | 'invoice' | 'payment';

/** Documents may be reviewed manually; money never bypasses ledger verification. */
export function collectionActionReview(action: CollectionAction, ready: boolean, balances: (CollectionBalance | undefined)[]) {
  const verified = ready && balances.length > 0 && balances.every(balance => balance?.verified);
  if (action === 'payment' && !verified) return 'verification-required';
  if (action === 'invoice' && !ready) return 'verification-required';
  if (verified && (action === 'payment' || action === 'invoice') && balances.every(balance => balance && balance.outstanding <= 0)) return 'covered';
  if (verified && action === 'invoice' && balances.some(balance => balance && balance.covered > 0)) return 'credit-adjusted';
  return verified ? 'ready' : 'contact-review';
}

/** Unverified contacts must not join unrelated bookings into one document. */
export function collectionActionKey(item: { id: string; registration_id?: string; invoice_id?: string }, verified: boolean, key: string) {
  return verified ? key : `booking:${item.registration_id || item.invoice_id || item.id}`;
}