import { supabase } from '@/integrations/supabase/client';
import { clearRegistrationListCache } from './registrationCache';
import { CampRegistration } from '@/types/campRegistration';
import { ParentDetails, parentDetailsSchema, ReassignmentPayment, validatePaymentAllocations } from '@/utils/parentCorrection';

// These functions are installed by 20261124_parent_corrections.sql in the existing hosted database.
const rpc = supabase.rpc.bind(supabase) as unknown as (
  name: string, args: Record<string, unknown>
) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;

function checkError(error: { message: string; code?: string } | null) {
  if (!error) return;
  if (error.code === 'PGRST202' || error.code === '42883') {
    throw new Error('This correction option is not activated yet. An administrator must apply the parent-corrections SQL updates, including the multi-child bulk update.');
  }
  throw new Error(error.message);
}

export type ParentVisit = Pick<CampRegistration, 'parent_name' | 'email' | 'phone' | 'children' | 'updated_at' | 'created_at' | 'registration_number'> & { id: string };

export const parentCorrectionService = {
  async getParentVisits(id: string): Promise<ParentVisit[]> {
    const { data, error } = await rpc('camp_parent_visit_candidates', { p_registration_id: id });
    checkError(error);
    return (data || []) as ParentVisit[];
  },
  async updateParentVisits(id: string, details: ParentDetails, visits: ParentVisit[]) {
    const { data, error } = await rpc('correct_camp_parent_visits', {
      p_registration_id: id, p_details: parentDetailsSchema.parse(details), p_visits: visits,
    });
    checkError(error);
    if (!data) throw new Error('No updated registration was returned.');
    clearRegistrationListCache();
    return data as { registration: CampRegistration; updated_count: number };
  },
  async updateParent(id: string, details: ParentDetails, expectedUpdatedAt: string | null) {
    const { data, error } = await rpc('correct_camp_parent', {
      p_registration_id: id,
      p_details: parentDetailsSchema.parse(details),
      p_expected_updated_at: expectedUpdatedAt,
    });
    checkError(error);
    if (!data) throw new Error('No updated registration was returned.');
    clearRegistrationListCache();
    return data as CampRegistration;
  },

  async getPayments(id: string): Promise<ReassignmentPayment[]> {
    const rows: ReassignmentPayment[] = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await (supabase as any).from('payments')
        .select('id, amount, source, status, invoice_id, payment_reference, payment_date, notes')
        .eq('registration_id', id).order('id').range(offset, offset + 999);
      if (error) throw new Error(error.message);
      rows.push(...(data || []));
      if ((data || []).length < 1000) return rows;
    }
  },

  async splitChild(registration: CampRegistration, childIndex: number, details: ParentDetails,
    payments: ReassignmentPayment[], allocations: Record<string, number>) {
    if (!registration.id) throw new Error('Missing registration.');
    validatePaymentAllocations(payments, allocations);
    const token = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`.toUpperCase();
    const { data, error } = await rpc('split_camp_child', {
      p_registration_id: registration.id,
      p_child_index: childIndex,
      p_details: parentDetailsSchema.parse(details),
      p_allocations: allocations,
      p_new_id: crypto.randomUUID(),
      p_registration_number: `CR-${token}`,
      p_expected_updated_at: registration.updated_at || null,
      p_expected_child: registration.children[childIndex],
    });
    checkError(error);
    if (!data) throw new Error('No reassigned registration was returned.');
    clearRegistrationListCache();
    return data as { source: CampRegistration; split: CampRegistration };
  },
};