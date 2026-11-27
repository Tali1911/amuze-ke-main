import { ClientStatement, StatementActionItem, StatementRegistration, StatementSource, statementClientKey } from './clientStatement';

const cents = (value: number) => Math.round(Number(value || 0) * 100);
const normalize = (value?: string | null) => (value || '').trim().toLowerCase();

export const familyKey = (contact: Pick<StatementRegistration, 'phone' | 'email' | 'parent_name' | 'id'>) =>
  statementClientKey(contact.phone, contact.email, contact.parent_name, contact.id);

export interface CollectionBalance {
  outstanding: number;
  covered: number;
  availableCredit: number;
  verified: boolean;
}

export const collectionContact = (item: StatementActionItem, source?: StatementSource): StatementRegistration => {
  const registration = source?.registrations.find(row => row.id === item.registration_id);
  if (registration) return registration;
  const invoice = source?.invoices.find(row => row.id === item.invoice_id);
  const email = normalize(invoice?.customer_email || item.email);
  const matches = source?.registrations.filter(row => email && normalize(row.email) === email) || [];
  if (matches[0] && new Set(matches.map(familyKey)).size === 1) return matches[0];
  return { ...item, id: item.registration_id || item.id };
};

/** Never infer credit ownership from a name or ambiguous/shared placeholder contacts. */
export const verifiedFamilyStatement = (
  contact: Pick<StatementRegistration, 'phone' | 'email' | 'parent_name' | 'id'>,
  source: StatementSource,
  statements: ClientStatement[],
) => {
  const key = familyKey(contact);
  if (!key.startsWith('p:') && !key.startsWith('e:')) return undefined;
  const matches = source.registrations.filter(registration => familyKey(registration) === key);
  const emails = new Set([...matches.map(registration => normalize(registration.email)), normalize(contact.email)].filter(Boolean));
  const names = new Set([...matches.map(registration => normalize(registration.parent_name)), normalize(contact.parent_name)].filter(Boolean));
  if (emails.size > 1 || names.size > 1) return undefined;
  if ([...emails].some(email => email.endsWith('@amusekenya.co.ke') || email === 'amusekenya@gmail.com')) return undefined;
  const statement = statements.find(client => client.key === key);
  return statement && !statement.chargesMissing ? statement : undefined;
};

/** Allocate the already-netted family balance once, oldest pending charge first.
 * This is a read projection, not a new payment or a destructive credit transfer.
 * All pending items are used before any UI filters so filtering cannot spend funds twice.
 */
export const collectionBalances = (source: StatementSource, statements: ClientStatement[]) => {
  const result = new Map<string, CollectionBalance>();
  const families = new Map<string, StatementActionItem[]>();
  source.actionItems.filter(item => item.status === 'pending').forEach(item => {
    const contact = collectionContact(item, source);
    const key = familyKey(contact);
    const items = families.get(key) || [];
    items.push(item);
    families.set(key, items);
  });
  families.forEach(items => {
    const first = items[0];
    if (!first) return;
    const contact = collectionContact(first, source);
    const statement = verifiedFamilyStatement(contact, source, statements);
    const raw = items.reduce((sum, item) => sum + Math.max(0, cents(item.amount_due) - cents(item.amount_paid)), 0);
    let coverage = statement ? Math.max(0, raw - Math.max(0, cents(statement.balanceDue))) : 0;
    [...items].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)).forEach(item => {
      const balance = Math.max(0, cents(item.amount_due) - cents(item.amount_paid));
      const covered = Math.min(balance, coverage);
      coverage -= covered;
      result.set(item.id, {
        outstanding: (balance - covered) / 100,
        covered: covered / 100,
        availableCredit: statement ? Math.max(0, -cents(statement.balanceDue)) / 100 : 0,
        verified: Boolean(statement),
      });
    });
  });
  return result;
};