import { expect, test } from 'bun:test';
import { collectionActionKey, collectionActionReview } from '../../src/utils/collectionActionReview';

const unpaid = { outstanding: 2500, covered: 0, availableCredit: 0, verified: true };
const unknown = { ...unpaid, verified: false };
test('unverified contacts permit a reviewed PDF rather than silently disabling it', () => {
  expect(collectionActionReview('pdf', true, [unknown])).toBe('contact-review');
});
test('an accountant can review sending an invoice with unverified contacts', () => {
  expect(collectionActionReview('invoice', true, [unknown])).toBe('contact-review');
});
test('incomplete balances cannot authorize sending a new invoice', () => {
  expect(collectionActionReview('invoice', false, [unpaid])).toBe('verification-required');
});
test('manual document review never authorizes unverified payment collection', () => {
  expect(collectionActionReview('payment', true, [unknown])).toBe('verification-required');
});
test('KES 2500 covered by prepayment cannot be collected again', () => {
  expect(collectionActionReview('payment', true, [{ ...unpaid, outstanding: 0, covered: 2500 }])).toBe('covered');
});
test('a credit-adjusted invoice must use the statement rather than rewrite an existing invoice', () => {
  expect(collectionActionReview('invoice', true, [{ ...unpaid, outstanding: 500, covered: 2000 }])).toBe('credit-adjusted');
});
test('verified KES 2500 debt continues through the normal payment flow', () => {
  expect(collectionActionReview('payment', true, [unpaid])).toBe('ready');
});
test('shared placeholder contacts never combine separate registrations for document review', () => {
  expect(collectionActionKey({ id: 'a', registration_id: 'grace' }, false, 'p:shared')).not.toBe(collectionActionKey({ id: 'b', registration_id: 'julia' }, false, 'p:shared'));
  expect(collectionActionKey({ id: 'a', registration_id: 'grace' }, true, 'p:real')).toBe('p:real');
});