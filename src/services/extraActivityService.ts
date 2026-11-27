import { format, addDays } from 'date-fns';
import { supabase, isSupabaseAvailable } from './supabaseService';
import { invoiceService, InvoiceWithItems } from './invoiceService';
import { EXTRA_ACTIVITY_TYPE, ExtraActivityLine, recalculateInvoiceTotals } from '@/utils/extraActivities';

const db = () => supabase as any;

interface RegistrationRef {
  id?: string;
  registration_number?: string;
  parent_name?: string;
  email?: string;
}

const requireInvoice = async (invoiceId: string): Promise<InvoiceWithItems> => {
  const invoice = await invoiceService.getInvoiceWithItems(invoiceId);
  if (!invoice) throw new Error('Invoice not found.');
  return invoice;
};

const syncTotals = async (invoiceId: string): Promise<InvoiceWithItems> => {
  const invoice = await requireInvoice(invoiceId);
  const totals = recalculateInvoiceTotals(invoice, invoice.items || []);
  const patch: Record<string, unknown> = { ...totals, updated_at: new Date().toISOString() };
  // A paid invoice that grows has a new balance to collect.
  if (invoice.status === 'paid' && totals.total_amount > (Number(invoice.total_amount) || 0)) patch.status = 'sent';
  const { error } = await db().from('invoices').update(patch).eq('id', invoiceId);
  if (error) throw error;
  return { ...invoice, ...patch } as InvoiceWithItems;
};

const insertLine = async (invoiceId: string, line: ExtraActivityLine) => {
  const { error } = await db().from('invoice_items').insert({ ...line, invoice_id: invoiceId });
  if (error) throw new Error(error.message || 'Could not save the activity line.');
};

export const extraActivityService = {
  /** The extra-activities invoice of a booking, if one exists. */
  async getForRegistration(registrationId: string): Promise<InvoiceWithItems | null> {
    if (!isSupabaseAvailable()) return null;
    const { data, error } = await db()
      .from('invoices')
      .select('id')
      .eq('registration_id', registrationId)
      .eq('registration_type', EXTRA_ACTIVITY_TYPE)
      .neq('status', 'cancelled')
      .order('created_at', { ascending: true })
      .limit(1);
    if (error) throw error;
    return data?.[0]?.id ? invoiceService.getInvoiceWithItems(data[0].id) : null;
  },

  /** Adds a line to any existing invoice and recalculates its totals. */
  async addItemToInvoice(invoiceId: string, line: ExtraActivityLine): Promise<InvoiceWithItems> {
    const invoice = await requireInvoice(invoiceId);
    if (invoice.status === 'cancelled') throw new Error('This invoice is cancelled.');
    // Older invoices may hold only a total; keep it as a line so it is not lost.
    if ((invoice.items || []).length === 0 && Number(invoice.amount) > 0) {
      const base = Number(invoice.subtotal) || Number(invoice.amount);
      await insertLine(invoiceId, {
        description: invoice.program_name || 'Invoice',
        quantity: 1, unit_price: base, discount_percent: 0, discount_amount: 0, line_total: base,
      });
    }
    await insertLine(invoiceId, line);
    return syncTotals(invoiceId);
  },

  /** Adds an activity to a booking: appends to its activities invoice or creates one. */
  async addToRegistration(registration: RegistrationRef, line: ExtraActivityLine): Promise<InvoiceWithItems> {
    if (!registration.id) throw new Error('This booking has not been saved yet.');
    const existing = await this.getForRegistration(registration.id);
    if (existing) return this.addItemToInvoice(existing.id, line);

    const { data: { user } } = await supabase.auth.getUser();
    const created = await invoiceService.createInvoiceWithItems({
      customer_name: registration.parent_name || 'Unknown',
      customer_email: registration.email || undefined,
      program_name: 'Extra activities',
      amount: 0, tax_amount: 0, total_amount: 0, subtotal: 0, discount_percent: 0, discount_amount: 0,
      due_date: format(addDays(new Date(), 7), 'yyyy-MM-dd'),
      status: 'sent',
      payment_terms: 'Due on Receipt',
      notes: registration.registration_number ? `Extra activities for booking ${registration.registration_number}` : undefined,
      registration_id: registration.id,
      registration_type: EXTRA_ACTIVITY_TYPE,
      created_by: user?.id,
    }, []);
    try {
      await insertLine(created.id, line);
    } catch (error) {
      await db().from('invoices').delete().eq('id', created.id);
      throw error;
    }
    return syncTotals(created.id);
  },

  /** Removes a line; an activities invoice left empty is removed with it. */
  async removeItem(invoiceId: string, itemId: string): Promise<InvoiceWithItems | null> {
    const { error } = await db().from('invoice_items').delete().eq('id', itemId).eq('invoice_id', invoiceId);
    if (error) throw error;
    const invoice = await syncTotals(invoiceId);
    const remaining = (invoice.items || []).length;
    if (remaining === 0 && invoice.registration_type === EXTRA_ACTIVITY_TYPE) {
      const { error: deleteError } = await db().from('invoices').delete().eq('id', invoiceId);
      if (!deleteError) return null;
    }
    return invoice;
  },
};
