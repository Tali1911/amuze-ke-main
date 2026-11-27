// Extra on-ground activities (horse riding, biking, painting…) billed as invoice line items.
export const EXTRA_ACTIVITY_TYPE = 'extra_activity';
export const CUSTOM_ACTIVITY = 'custom';

export interface ExtraActivityPreset { id: string; label: string; price: number }

export const EXTRA_ACTIVITY_PRESETS: ExtraActivityPreset[] = [
  { id: 'horse-riding', label: 'Horse Riding', price: 2000 },
  { id: 'mountain-biking', label: 'Mountain Biking', price: 1500 },
  { id: 'painting', label: 'Painting / Arts & Crafts', price: 1000 },
  { id: 'archery', label: 'Archery', price: 1200 },
];

export const formatExtraActivityCollectionLabel = (childName?: string | null, activityNames?: string | null) =>
  `${(childName || '').trim() || 'Client'} — ${(activityNames || '').trim() || 'Extra activity'}`;

export interface ExtraActivityLine {
  description: string;
  quantity: number;
  unit_price: number;
  discount_percent: number;
  discount_amount: number;
  line_total: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export const buildExtraActivityLine = (
  activity: string,
  quantity: number,
  unitPrice: number,
  childName?: string | null
): ExtraActivityLine => {
  const name = activity.trim();
  const qty = Math.floor(Number(quantity));
  const price = Number(unitPrice);
  if (!name) throw new Error('Enter the activity name.');
  if (!Number.isFinite(qty) || qty < 1) throw new Error('Quantity must be at least 1.');
  if (!Number.isFinite(price) || price <= 0) throw new Error('Enter an amount greater than zero.');
  const child = (childName || '').trim();
  return {
    description: child ? `${name} — ${child}` : name,
    quantity: qty,
    unit_price: round2(price),
    discount_percent: 0,
    discount_amount: 0,
    line_total: round2(qty * price),
  };
};

interface InvoiceTotalsInput {
  amount?: number | string | null;
  tax_amount?: number | string | null;
  discount_percent?: number | string | null;
}

/** Recalculates invoice totals from its lines, keeping the invoice's discount % and tax rate. */
export const recalculateInvoiceTotals = (
  invoice: InvoiceTotalsInput,
  items: Array<{ line_total: number | string }>
) => {
  const subtotal = round2(items.reduce((sum, item) => sum + (Number(item.line_total) || 0), 0));
  const discountPercent = Number(invoice.discount_percent) || 0;
  const discountAmount = round2(subtotal * (discountPercent / 100));
  const amount = round2(subtotal - discountAmount);
  const previousAmount = Number(invoice.amount) || 0;
  const taxRate = previousAmount > 0 ? (Number(invoice.tax_amount) || 0) / previousAmount : 0;
  const taxAmount = round2(amount * taxRate);
  return {
    subtotal,
    discount_percent: discountPercent,
    discount_amount: discountAmount,
    amount,
    tax_amount: taxAmount,
    total_amount: round2(amount + taxAmount),
  };
};
