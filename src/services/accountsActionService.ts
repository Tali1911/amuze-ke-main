import { invalidateCacheOnWrites } from './registrationCache';
import { supabase } from '@/integrations/supabase/client';

export interface AccountsActionItem {
  id: string;
  registration_id: string;
  registration_type: string;
  child_name: string;
  parent_name: string;
  email?: string;
  phone?: string;
  action_type: 'invoice_needed' | 'receipt_needed' | 'payment_followup';
  amount_due: number;
  amount_paid: number;
  camp_type?: string;
  status: 'pending' | 'in_progress' | 'completed' | 'cancelled';
  notes?: string;
  created_at: string;
  updated_at: string;
  completed_at?: string;
  completed_by?: string;
  // Invoice tracking
  invoice_id?: string;
  invoice_number?: string;
  invoice_status?: string;
  invoice_sent?: boolean;
  invoice_sent_at?: string;
}

// Helper to work with untyped table (table not in generated types yet)
const fromTable = (tableName: string) => supabase.from(tableName as any);

// Send email notification to accountants
const notifyAccountants = async (data: {
  childName: string;
  parentName: string;
  email: string;
  phone: string;
  amountDue: number;
  campType: string;
  registrationId: string;
}) => {
  try {
    const { error } = await supabase.functions.invoke('notify-accounts-pending', {
      body: data,
    });
    if (error) {
      console.error('Failed to send accountant notification:', error);
    } else {
      console.log('Accountant notification sent successfully');
    }
  } catch (err) {
    console.error('Error invoking notify-accounts-pending:', err);
  }
};

/**
 * Action items store a snapshot of parent name/email/phone at creation time.
 * If a registration's parent details were later corrected (or the snapshot was
 * captured from a walk-in/admin context), the snapshot goes stale and shows the
 * wrong parent. Always overlay the live camp_registrations values when available.
 */
const enrichWithRegistrationContact = async (
  items: AccountsActionItem[]
): Promise<AccountsActionItem[]> => {
  const ids = Array.from(
    new Set(items.filter(i => i.registration_id).map(i => i.registration_id))
  );
  if (ids.length === 0) return items;

  const regMap = new Map<string, { parent_name?: string; email?: string; phone?: string }>();
  const CHUNK = 200;
  try {
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK);
      const { data, error } = await supabase
        .from('camp_registrations')
        .select('id, parent_name, email, phone')
        .in('id', chunk);
      if (error) throw error;
      (data || []).forEach((r: any) => regMap.set(r.id, r));
    }
  } catch (err) {
    console.error('Failed to enrich action items with registration contacts:', err);
    return items;
  }

  return items.map(item => {
    const reg = regMap.get(item.registration_id);
    if (!reg) return item;
    return {
      ...item,
      parent_name: reg.parent_name?.trim() || item.parent_name,
      email: reg.email?.trim() || item.email,
      phone: reg.phone?.trim() || item.phone,
    };
  });
};

const enrichWithInvoiceDetails = async (items: AccountsActionItem[]): Promise<AccountsActionItem[]> => {
  const ids = Array.from(new Set(items.map(item => item.invoice_id).filter((id): id is string => Boolean(id))));
  if (ids.length === 0) return items;
  const invoices = new Map<string, { invoice_number?: string; status?: string }>();
  try {
    for (let index = 0; index < ids.length; index += 200) {
      const { data, error } = await fromTable('invoices')
        .select('id, invoice_number, status')
        .in('id', ids.slice(index, index + 200));
      if (error) throw error;
      const invoiceRows = (data || []) as unknown as Array<{ id: string; invoice_number?: string; status?: string }>;
      invoiceRows.forEach(invoice => invoices.set(invoice.id, invoice));
    }
  } catch (error) {
    console.error('Failed to enrich collection items with invoice details:', error);
    return items;
  }
  return items.map(item => {
    const invoice = item.invoice_id ? invoices.get(item.invoice_id) : undefined;
    return invoice ? { ...item, invoice_number: invoice.invoice_number, invoice_status: invoice.status } : item;
  });
};


export const accountsActionService = {
  async createActionItem(data: Omit<AccountsActionItem, 'id' | 'created_at' | 'updated_at'>) {
    const { data: item, error } = await fromTable('accounts_action_items')
      .insert(data)
      .select()
      .single();

    if (error) throw error;
    return item as unknown as AccountsActionItem;
  },

  async getActionItems(filters?: {
    status?: string;
    actionType?: string;
    startDate?: string;
    endDate?: string;
  }) {
    let query = fromTable('accounts_action_items')
      .select('*')
      .order('created_at', { ascending: false });

    if (filters?.status) {
      query = query.eq('status', filters.status);
    }
    if (filters?.actionType) {
      query = query.eq('action_type', filters.actionType);
    }
    if (filters?.startDate) {
      query = query.gte('created_at', filters.startDate);
    }
    if (filters?.endDate) {
      query = query.lte('created_at', filters.endDate);
    }

    const items: AccountsActionItem[] = [];
    for (let start = 0; ; start += 1000) {
      const { data, error } = await query.order('id').range(start, start + 999);
      if (error) throw error;
      const page = (data || []) as unknown as AccountsActionItem[];
      items.push(...page);
      if (page.length < 1000) break;
    }
    return enrichWithInvoiceDetails(await enrichWithRegistrationContact(items));
  },


  async getPendingItems() {
    return this.getActionItems({ status: 'pending' });
  },

  async updateActionItem(id: string, updates: Partial<AccountsActionItem>) {
    const { data, error } = await fromTable('accounts_action_items')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return data as unknown as AccountsActionItem;
  },

  async markCompleted(id: string, userId: string, notes?: string) {
    return this.updateActionItem(id, {
      status: 'completed',
      completed_at: new Date().toISOString(),
      completed_by: userId,
      notes: notes || undefined,
    });
  },

  async markCompletedByRegistration(registrationId: string, userId: string, notes?: string) {
    // Find all pending items for this registration
    const { data: items, error } = await fromTable('accounts_action_items')
      .select('*')
      .eq('registration_id', registrationId)
      .neq('registration_type', 'extra_activity')
      .eq('status', 'pending');

    if (error) throw error;

    // Mark each as completed
    for (const item of (items || []) as unknown as AccountsActionItem[]) {
      await this.markCompleted(item.id, userId, notes);
    }

    return (items || []).length;
  },

  async checkExistingItem(registrationId: string, childName: string) {
    const { data, error } = await fromTable('accounts_action_items')
      .select('*')
      .eq('registration_id', registrationId)
      .eq('child_name', childName)
      .eq('status', 'pending')
      .maybeSingle();

    if (error) throw error;
    return data as unknown as AccountsActionItem | null;
  },

  async createUnpaidCheckInItem(
    registrationId: string,
    childName: string,
    parentName: string,
    email: string,
    phone: string,
    amountDue: number,
    amountPaid: number,
    campType: string,
    location?: string
  ) {
    // Check if item already exists (may have been created by DB trigger)
    const existing = await this.checkExistingItem(registrationId, childName);
    if (existing) {
      // Update existing item if we have a non-zero amountPaid or a different amountDue
      const needsUpdate =
        (amountPaid > 0 && existing.amount_paid !== amountPaid) ||
        (amountDue > 0 && existing.amount_due !== amountDue) ||
        (location && !(existing as any).location);

      if (needsUpdate) {
        const updates: any = {
          amount_paid: amountPaid,
          amount_due: amountDue,
        };
        if (location) updates.location = location;
        return this.updateActionItem(existing.id, updates);
      }
      return existing;
    }

    const insertData: any = {
      registration_id: registrationId,
      registration_type: 'camp',
      child_name: childName,
      parent_name: parentName,
      email,
      phone,
      action_type: 'invoice_needed',
      amount_due: amountDue,
      amount_paid: amountPaid,
      camp_type: campType,
      status: 'pending',
    };
    if (location) insertData.location = location;

    const item = await this.createActionItem(insertData);

    // Send email notification to accountants (don't await to avoid blocking)
    notifyAccountants({
      childName,
      parentName,
      email,
      phone,
      amountDue,
      campType,
      registrationId,
    });

    return item;
  },
};

invalidateCacheOnWrites(accountsActionService as Record<string, any>);
