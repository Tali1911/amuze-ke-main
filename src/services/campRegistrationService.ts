import { getCachedList, hasFreshList, invalidateCacheOnWrites, peekCachedList, resetRegistrationListCache } from './registrationCache';
import { bookedSince } from '@/utils/registrationWindow';
import { supabase } from '@/integrations/supabase/client';
import { CampRegistration, CampChild } from '@/types/campRegistration';
import { Tables } from '@/integrations/supabase/types';
import { financialService } from './financialService';
import { searchRegistrationPages } from '@/utils/registrationSearch';

type DbCampRegistration = Tables<'camp_registrations'>;

// Helper to convert DB row to CampRegistration
const fromDb = (row: DbCampRegistration): CampRegistration => ({
  ...row,
  children: row.children as unknown as CampChild[],
} as CampRegistration);

// Helper to convert CampRegistration to DB format
const toDb = (data: Partial<CampRegistration>): any => ({
  ...data,
  children: data.children ? (data.children as any) : undefined,
});

const isCompletedPayment = (payment: any) => {
  const status = String(payment?.status || '').toLowerCase();
  const source = String(payment?.source || '');
  return source !== 'camp_registration_attempt' && (status === 'completed' || status === 'paid' || status === '');
};

// Payment rows recorded by staff (gate, admin dialog, pending collections) —
// all must be cleared when a registration is reverted to unpaid/partial,
// otherwise the leftover "completed" row flips it back to paid on reload.
const ADMIN_PAYMENT_SOURCES = [
  'camp_registration',
  'ground_registration',
  'pending_collections',
  'manual',
];

const PAGE_SIZE = 1000;

// PostgREST caps every response at max-rows (1000). Any unpaginated select silently
// truncates, which made older registrations/payments disappear from lists such as
// the attendance register. Always page through the full result set.
const fetchAllPages = async (buildQuery: (from: number, to: number) => any): Promise<any[]> => {
  const rows: any[] = [];
  for (let page = 0; ; page++) {
    const from = page * PAGE_SIZE;
    const { data, error } = await buildQuery(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const batch = data || [];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return rows;
};

const chunk = <T,>(arr: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};

type RegistrationListFilters = { campType?: string; paymentStatus?: string; startDate?: string; endDate?: string };
const registrationListKey = (filters?: RegistrationListFilters) => `camp:${JSON.stringify(filters || {})}`;

const withResolvedPaymentStatuses = async (registrations: CampRegistration[]): Promise<CampRegistration[]> => {
  const ids = registrations.map((reg) => reg.id).filter(Boolean) as string[];
  if (!ids.length) return registrations;

  let data: any[] = [];
  try {
    // Chunk the id list (URL length) and page each chunk (row cap).
    // Chunks run in parallel batches of 6 instead of one after another.
    const chunks = chunk(ids, 150);
    for (const group of chunk(chunks, 6)) {
      const results = await Promise.all(group.map((idsChunk) =>
        fetchAllPages((from, to) =>
          (supabase as any)
            .from('payments')
            .select('registration_id, amount, status, source, payment_method, payment_reference, created_at')
            .in('registration_id', idsChunk)
            .order('created_at', { ascending: false })
            .range(from, to)
        )
      ));
      results.forEach((rows) => { data = data.concat(rows); });
    }
  } catch (error) {
    console.error('Error resolving registration payments:', error);
    return registrations;
  }



  const totals = new Map<string, number>();
  const latest = new Map<string, { method?: string; reference?: string }>();
  (data || []).filter(isCompletedPayment).forEach((payment: any) => {
    const registrationId = payment.registration_id;
    if (!registrationId) return;
    totals.set(registrationId, (totals.get(registrationId) || 0) + (Number(payment.amount) || 0));
    if (!latest.has(registrationId)) {
      latest.set(registrationId, {
        method: payment.payment_method || undefined,
        reference: payment.payment_reference || undefined,
      });
    }
  });

  return registrations.map((registration): CampRegistration => {
    const paidAmount = totals.get(registration.id || '') || 0;
    if (paidAmount <= 0) return registration;

    const discount = Number((registration as any).discount_amount) || 0;
    const netTotal = Math.max(0, (Number(registration.total_amount) || 0) - discount);
    const payment = latest.get(registration.id || '');

    if (paidAmount >= netTotal) {
      return {
        ...registration,
        payment_status: 'paid' as const,
        billing_doc_type: 'paid' as const,
        payment_method: (payment?.method as CampRegistration['payment_method']) || registration.payment_method,
        payment_reference: payment?.reference || registration.payment_reference,
      };
    }

    if (registration.payment_status !== 'paid') {
      return {
        ...registration,
        payment_status: 'partial' as const,
        payment_method: (payment?.method as CampRegistration['payment_method']) || registration.payment_method,
        payment_reference: payment?.reference || registration.payment_reference,
      };
    }

    return registration;
  });
};

export const campRegistrationService = {
  async createRegistration(
    data: Omit<CampRegistration, 'id' | 'registration_number' | 'created_at' | 'updated_at'>
  ) {
    // Generate a temporary ID for client-side use (we avoid SELECT for anon users)
    const tempId = crypto.randomUUID();

    // IMPORTANT:
    // A DB trigger is expected to generate `registration_number`, but we are currently
    // seeing frequent failures:
    //   duplicate key value violates unique constraint camp_registrations_registration_number_key
    // To keep registrations unblocked, we generate a unique registration number client-side.
    const campType = (data as any).camp_type as string | undefined;
    const prefix = (() => {
      switch (campType) {
        case 'little-forest':
          return 'LF';
        case 'homeschooling':
          return 'HS';
        case 'weekend-tamasha':
          return 'WT';
        case 'day-camps':
          return 'DC';
        case 'holiday-camp':
          return 'HC';
        default:
          return 'CR';
      }
    })();

    // Short, collision-resistant token: time + random
    const rand = crypto.getRandomValues(new Uint32Array(1))[0].toString(36).toUpperCase();
    const time = Date.now().toString(36).toUpperCase();
    const registrationNumber = `${prefix}-${time}-${rand}`;

    // Derive billing doc type + quote/invoice number from initial payment status.
    // Unpaid/partial registrations begin life as a QUOTATION; paying converts it to an
    // INVOICE (handled by DB trigger). Attendance also converts quote -> invoice.
    const initialPaymentStatus = (data as any).payment_status as string | undefined;
    const isPaid = initialPaymentStatus === 'paid';
    const billingDocType: 'quotation' | 'invoice' | 'paid' = isPaid ? 'paid' : 'quotation';
    const quoteNumber = `QUO-${time}-${rand}`;
    const invoiceNumber = isPaid ? `INV-${time}-${rand}` : undefined;

    const insertData = {
      ...toDb(data),
      id: tempId,
      // Override/bypass DB auto-generation if it is misbehaving
      registration_number: registrationNumber,
      billing_doc_type: billingDocType,
      quote_number: quoteNumber,
      ...(invoiceNumber ? { invoice_number: invoiceNumber } : {}),
    };

    const { error } = await supabase.from('camp_registrations').insert(insertData);

    // IMPORTANT: anonymous users do not have SELECT access, so we must not request
    // returned rows here (no .select(), no .single()).
    if (error) throw error;

    // Return constructed object with temp ID for client use
    return {
      id: tempId,
      ...data,
      registration_number: registrationNumber,
      billing_doc_type: billingDocType,
      quote_number: quoteNumber,
      invoice_number: invoiceNumber,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    } as CampRegistration;
  },

  async getRegistrationById(id: string) {
    const { data, error } = await supabase
      .from('camp_registrations')
      .select('*')
      .eq('id', id)
      .single();

    if (error) throw error;
    const [registration] = await withResolvedPaymentStatuses([fromDb(data)]);
    return registration;
  },

  async getRegistrationByQRCode(qrCode: string) {
    const { data, error } = await supabase
      .from('camp_registrations')
      .select('*')
      .eq('qr_code_data', qrCode)
      .single();

    if (error) throw error;
    const [registration] = await withResolvedPaymentStatuses([fromDb(data)]);
    return registration;
  },

  async getRegistrationByNumber(registrationNumber: string) {
    const { data, error } = await supabase
      .from('camp_registrations')
      .select('*')
      .eq('registration_number', registrationNumber)
      .single();

    if (error) throw error;
    const [registration] = await withResolvedPaymentStatuses([fromDb(data)]);
    return registration;
  },

  async getAllRegistrations(filters?: {
    campType?: string;
    paymentStatus?: string;
    startDate?: string;
    endDate?: string;
  }, options?: { fresh?: boolean; onBatch?: (soFar: CampRegistration[]) => void }): Promise<CampRegistration[]> {
    // A complete list that is already fresh also answers a "recent bookings" request.
    if (filters?.startDate && !options?.fresh) {
      const { startDate, ...rest } = filters;
      if (!hasFreshList(registrationListKey(filters)) && hasFreshList(registrationListKey(rest))) {
        const everything = await campRegistrationService.getAllRegistrations(rest);
        return bookedSince(everything, startDate);
      }
    }
    return getCachedList<CampRegistration[]>(
      registrationListKey(filters),
      () => campRegistrationService._fetchAllRegistrations(filters, options?.onBatch),
      options?.fresh,
    );
  },

  /** The last complete list for these filters, for instant display while a refresh runs. */
  getLoadedRegistrations(filters?: RegistrationListFilters): CampRegistration[] | undefined {
    const own = peekCachedList<CampRegistration[]>(registrationListKey(filters));
    if (own || !filters?.startDate) return own;
    const { startDate, ...rest } = filters;
    const everything = peekCachedList<CampRegistration[]>(registrationListKey(rest));
    return everything ? bookedSince(everything, startDate) : undefined;
  },

  async _fetchAllRegistrations(filters?: {
    campType?: string;
    paymentStatus?: string;
    startDate?: string;
    endDate?: string;
  }, onBatch?: (soFar: CampRegistration[]) => void): Promise<CampRegistration[]> {
    const buildQuery = (from: number, to: number) => {
      let query = supabase
        .from('camp_registrations')
        .select('*')
        .order('created_at', { ascending: false })
        .range(from, to);

      if (filters?.campType) {
        query = query.eq('camp_type', filters.campType);
      }
      if (filters?.startDate) {
        query = query.gte('created_at', filters.startDate);
      }
      if (filters?.endDate) {
        query = query.lte('created_at', filters.endDate);
      }
      return query;
    };

    // Progressive loading: newest registrations first in a small batch so the
    // page can show them immediately, then larger batches in the background.
    const keep = (regs: CampRegistration[]) =>
      filters?.paymentStatus ? regs.filter((reg) => reg.payment_status === filters.paymentStatus) : regs;
    const all: CampRegistration[] = [];
    let from = 0;
    for (let page = 0; ; page++) {
      const size = page === 0 ? 100 : PAGE_SIZE;
      const { data, error } = await buildQuery(from, from + size - 1);
      if (error) throw error;
      const batch = (data || []) as DbCampRegistration[];
      const resolved = await withResolvedPaymentStatuses(batch.map(fromDb));
      all.push(...resolved);
      from += batch.length;
      try { onBatch?.(keep([...all])); } catch (e) { console.warn('onBatch failed', e); }
      if (batch.length < size) break;
    }
    return keep(all);
  },


  async updateRegistration(id: string, updates: Partial<CampRegistration>) {
    const { data, error } = await supabase
      .from('camp_registrations')
      .update(toDb(updates))
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return fromDb(data);
  },

  async addAdminNote(id: string, note: string) {
    const { data: current } = await supabase
      .from('camp_registrations')
      .select('admin_notes')
      .eq('id', id)
      .single();

    const existingNotes = current?.admin_notes || '';
    const timestamp = new Date().toISOString();
    const newNote = `[${timestamp}] ${note}`;
    const updatedNotes = existingNotes ? `${existingNotes}\n${newNote}` : newNote;

    return this.updateRegistration(id, { admin_notes: updatedNotes });
  },

  async updatePaymentStatus(
    id: string,
    status: 'unpaid' | 'paid' | 'partial',
    method?: 'pending' | 'card' | 'mpesa' | 'cash_ground' | 'bank_transfer',
    reference?: string,
    options?: {
      createPaymentRecord?: boolean;
      parentName?: string;
      campType?: string;
      totalAmount?: number;
      createdBy?: string;
    }
  ) {
    // Guard: a paid registration must record a real payment method.
    // Reject 'pending' or missing method so the row never ends up as paid|pending.
    if (status === 'paid' && (!method || method === 'pending')) {
      throw new Error('Payment method is required when marking a registration as paid. Choose mpesa, card, cash_ground, or bank_transfer.');
    }

    const updates: Partial<CampRegistration> = { payment_status: status };
    if (method) updates.payment_method = method;
    if (reference) updates.payment_reference = reference;

    if (status !== 'paid') {
      // Clear admin-recorded payments so the list doesn't recompute it as paid,
      // and step back from the "paid" document type.
      const { error: delError } = await (supabase as any)
        .from('payments')
        .delete()
        .eq('registration_id', id)
        .neq('registration_type', 'extra_activity')
        .in('source', ADMIN_PAYMENT_SOURCES);
      if (delError) throw new Error(`Could not clear the previous payment record: ${delError.message}`);
      if (status === 'unpaid') {
        const { data: current } = await (supabase as any)
          .from('camp_registrations')
          .select('billing_doc_type, converted_to_invoice_at')
          .eq('id', id)
          .maybeSingle();
        if (current?.billing_doc_type === 'paid') {
          (updates as any).billing_doc_type = current.converted_to_invoice_at ? 'invoice' : 'quotation';
        }
      }
    }

    const result = await this.updateRegistration(id, updates);

    // Create unified payment record if requested and status is paid
    if (options?.createPaymentRecord && status === 'paid' && options.totalAmount) {
      try {
        await financialService.createPaymentFromRegistration({
          registrationId: id,
          registrationType: 'camp',
          source: 'camp_registration',
          customerName: options.parentName || 'Unknown',
          programName: options.campType || 'Camp',
          amount: options.totalAmount,
          paymentMethod: (method === 'pending' ? 'other' : method) || 'mpesa',
          paymentReference: reference,
          notes: 'Payment recorded from camp registration',
          createdBy: options.createdBy
        });
      } catch (error) {
        console.error('Error creating unified payment record:', error);
      }
    }

    // Sync accounts action items: a fully-paid registration must not leave
    // pending collection rows behind — they drive the Total Outstanding
    // figures on the dashboard, pending collections and AR reports.
    if (status === 'paid') {
      try {
        const { data: openItems } = await (supabase as any)
          .from('accounts_action_items')
          .select('id, amount_due')
          .eq('registration_id', id)
          .neq('registration_type', 'extra_activity')
          .in('status', ['pending', 'in_progress']);

        for (const item of openItems || []) {
          await (supabase as any)
            .from('accounts_action_items')
            .update({
              amount_paid: item.amount_due,
              status: 'completed',
              completed_at: new Date().toISOString(),
            })
            .eq('id', item.id);
        }
      } catch (err) {
        console.error('Error syncing action items on paid status:', err);
      }
    }

    return result;
  },

  /**
   * Get total amount paid for a registration from the payments table.
   */
  async getAmountPaidForRegistration(registrationId: string, options?: { requireComplete?: boolean }): Promise<number> {
    let total = 0;
    let offset = 0;
    const pageSize = 500;
    do {
      let query = (supabase as any)
        .from('payments')
        .select('amount, status, source')
        .eq('registration_id', registrationId);
      if (options?.requireComplete) query = query.order('id').range(offset, offset + pageSize - 1);
      const { data, error } = await query;

      if (error) {
        console.error('Error fetching payments for registration:', error);
        if (options?.requireComplete) throw error;
        return 0;
      }

      total += (data || [])
        .filter(isCompletedPayment)
        .reduce((sum: number, p: any) => sum + (p.amount || 0), 0);
      if (!options?.requireComplete || (data || []).length < pageSize) break;
      offset += pageSize;
    } while (true);
    return total;
  },

  /**
   * Update payment with a specific amount paid. Auto-derives status, syncs payments table & action items.
   */
  async updatePaymentWithAmount(
    id: string,
    amountPaid: number,
    totalAmount: number,
    method?: 'pending' | 'card' | 'mpesa' | 'cash_ground' | 'bank_transfer',
    reference?: string,
    context?: {
      parentName?: string;
      campType?: string;
      children?: { childName: string; price: number }[];
      discountAmount?: number;
    }
  ) {
    const discount = Math.max(0, Number(context?.discountAmount) || 0);
    const effectiveTotal = Math.max(0, totalAmount - discount);

    // Derive status against the discounted (net) total
    let status: 'unpaid' | 'paid' | 'partial' = 'unpaid';
    if (amountPaid >= effectiveTotal && effectiveTotal > 0) status = 'paid';
    else if (amountPaid >= effectiveTotal && effectiveTotal === 0 && discount > 0) status = 'paid';
    else if (amountPaid > 0) status = 'partial';

    // Guard: paid/partial registrations must record a real payment method
    // (skip when amountPaid is 0 but discount makes it paid — still require method for paid).
    if ((status === 'paid' || status === 'partial') && (!method || method === 'pending')) {
      throw new Error('Payment method is required for paid/partial registrations. Choose mpesa, card, cash_ground, or bank_transfer.');
    }

    // 1. Remove the previous admin payment row FIRST. If this fails, the old
    // "completed" payment would make the registration resolve back to paid on
    // reload, so surface the error instead of silently continuing.
    const { error: delError } = await (supabase as any)
      .from('payments')
      .delete()
      .eq('registration_id', id)
      .in('source', ADMIN_PAYMENT_SOURCES);
    if (delError) {
      throw new Error(`Could not clear the previous payment record: ${delError.message}`);
    }

    // 2. Update registration record (include discount_amount and billing_doc_type)
    const updates: Partial<CampRegistration> & Record<string, any> = { payment_status: status };
    if (method) updates.payment_method = method;
    if (reference) updates.payment_reference = reference;
    if (context?.discountAmount !== undefined) updates.discount_amount = discount;
    if (status === 'paid') {
      updates.billing_doc_type = 'paid';
    } else {
      // Undo an accidental "paid": revert to invoice if attended, else quotation.
      const { data: current } = await (supabase as any)
        .from('camp_registrations')
        .select('billing_doc_type, converted_to_invoice_at')
        .eq('id', id)
        .maybeSingle();
      if (current?.billing_doc_type === 'paid') {
        updates.billing_doc_type = current.converted_to_invoice_at ? 'invoice' : 'quotation';
      }
    }
    await this.updateRegistration(id, updates as Partial<CampRegistration>);

    // 3. Insert the new payment record
    if (amountPaid > 0) {
      await financialService.createPaymentFromRegistration({
        registrationId: id,
        registrationType: 'camp',
        source: 'camp_registration',
        customerName: context?.parentName || 'Unknown',
        programName: context?.campType || 'Camp',
        amount: amountPaid,
        paymentMethod: (method === 'pending' ? 'other' : method) || 'mpesa',
        paymentReference: reference,
        notes: `Admin payment update – KES ${amountPaid} of ${effectiveTotal} (gross ${totalAmount}, discount ${discount})`,
      });
    }

    // 3. Update accounts_action_items for each child (pro-rate discount)
    try {
      const children = context?.children || [];
      const childCount = children.length || 1;
      const perChildPaid = Math.round((amountPaid / childCount) * 100) / 100;
      const perChildDiscount = Math.round((discount / childCount) * 100) / 100;
      const newItemStatus = status === 'paid' ? 'completed' : 'pending';
      const completedAt = newItemStatus === 'completed' ? new Date().toISOString() : undefined;

      // Fetch this registration's open action items once, then match by
      // normalized child name so spacing/case differences (e.g. between the
      // registration form and check-in records) don't silently skip rows.
      const normalizeName = (n: string) => (n || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const { data: openItems } = await (supabase as any)
        .from('accounts_action_items')
        .select('id, child_name, amount_due')
        .eq('registration_id', id)
        .in('status', status === 'paid' ? ['pending', 'in_progress'] : ['pending', 'in_progress', 'completed']);

      const itemsByName = new Map<string, any[]>();
      (openItems || []).forEach((item: any) => {
        const key = normalizeName(item.child_name);
        const arr = itemsByName.get(key) || [];
        arr.push(item);
        itemsByName.set(key, arr);
      });

      const matchedIds = new Set<string>();
      for (const child of children) {
        const childDue = Math.max(0, (Number(child.price) || 0) - perChildDiscount);
        const matches = itemsByName.get(normalizeName(child.childName)) || [];
        for (const item of matches) {
          matchedIds.add(item.id);
          await (supabase as any)
            .from('accounts_action_items')
            .update({
              amount_due: childDue,
              amount_paid: perChildPaid,
              status: newItemStatus,
              completed_at: completedAt ?? null,
            })
            .eq('id', item.id);
        }
      }

      // Fallback: a fully-paid registration must not leave open items behind,
      // even when a child name didn't match (e.g. edited after check-in).
      if (status === 'paid') {
        const unmatched = (openItems || []).filter((item: any) => !matchedIds.has(item.id));
        for (const item of unmatched) {
          await (supabase as any)
            .from('accounts_action_items')
            .update({
              amount_paid: item.amount_due,
              status: 'completed',
              completed_at: new Date().toISOString(),
            })
            .eq('id', item.id);
        }
      }
    } catch (err) {
      console.error('Error updating action items:', err);
    }

    return { status, amountPaid, effectiveTotal, discount };
  },

  /**
   * Update children array + recomputed total_amount for a registration.
   * Used when an operator adjusts a child's session (half/full) after registration.
   */
  async updateChildrenAndTotal(id: string, children: CampChild[], newTotal: number) {
    return this.updateRegistration(id, {
      children,
      total_amount: newTotal,
    } as Partial<CampRegistration>);
  },

  async searchRegistrations(searchTerm: string, onBatch?: (matches: CampRegistration[]) => void) {
    return searchRegistrationPages(searchTerm, async (from, to) => {
      const { data, error } = await supabase.from('camp_registrations')
        .select('id, registration_number, parent_name, email, phone, children')
        .order('created_at', { ascending: false }).order('id', { ascending: false })
        .range(from, to);
      if (error) throw error;
      return data || [];
    }, async matches => {
      const rows: CampRegistration[] = [];
      for (const ids of chunk(matches.map(row => row.id), 150)) {
        const { data, error } = await supabase.from('camp_registrations').select('*').in('id', ids)
          .order('created_at', { ascending: false }).order('id', { ascending: false });
        if (error) throw error;
        rows.push(...await withResolvedPaymentStatuses((data || []).map(fromDb)));
      }
      return rows;
    }, onBatch);
  },

  /**
   * Registrations that have a recorded payment must never be hard-deleted:
   * doing so orphans the payment row and silently removes a paid child from the
   * attendance register. Returns the ids that are protected.
   */
  async findPaidProtectedIds(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const protectedIds = new Set<string>();

    // Only COMPLETED real payments protect a registration. Abandoned online
    // checkout attempts (source 'camp_registration_attempt', or pending /
    // initiated / failed rows) represent no money received and must not block
    // deleting an accidental registration.
    for (let i = 0; i < ids.length; i += 150) {
      const chunk = ids.slice(i, i + 150);
      const { data } = await supabase
        .from('payments' as any)
        .select('registration_id, status, source')
        .in('registration_id', chunk);
      for (const p of (data || []) as any[]) {
        if (p?.registration_id && isCompletedPayment(p)) {
          protectedIds.add(p.registration_id);
        }
      }

      // Or the registration itself is marked paid/partial
      const { data: regs } = await supabase
        .from('camp_registrations')
        .select('id, payment_status')
        .in('id', chunk);
      for (const r of (regs || []) as any[]) {
        if (r?.payment_status === 'paid' || r?.payment_status === 'partial') {
          protectedIds.add(r.id);
        }
      }
    }

    return Array.from(protectedIds);
  },

  async deleteRegistration(id: string) {
    return this.deleteRegistrations([id]);
  },

  async deleteRegistrations(ids: string[]) {
    if (!ids || ids.length === 0) return true;

    const blocked = await this.findPaidProtectedIds(ids);
    if (blocked.length > 0) {
      throw new Error(
        `${blocked.length} registration(s) have completed payments recorded and cannot be deleted. ` +
        `If the payment was recorded by mistake, set the payment status to "unpaid" first, then delete. ` +
        `Otherwise cancel the registration instead (set status to "cancelled").`
      );
    }

    // First delete related attendance records for all registrations
    await supabase
      .from('camp_attendance')
      .delete()
      .in('registration_id', ids);

    // Remove abandoned payment attempts so they don't linger as orphans
    await (supabase as any)
      .from('payments')
      .delete()
      .in('registration_id', ids)
      .eq('source', 'camp_registration_attempt');

    // Then delete all registrations
    const { error } = await supabase
      .from('camp_registrations')
      .delete()
      .in('id', ids);

    if (error) throw error;
    return true;
  },
};

invalidateCacheOnWrites(campRegistrationService as Record<string, any>);

// Another person signing in on the same device must never see the previous list.
(supabase as any).auth?.onAuthStateChange?.((event: string) => {
  if (event === 'SIGNED_OUT') resetRegistrationListCache();
});
