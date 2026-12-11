import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type { AttendanceContext, CoachDay, CoachEdit } from '@/utils/coachAttendance';
const db = supabase as unknown as SupabaseClient;
export const coachAttendanceService = {
  async context(): Promise<AttendanceContext> {
    const { data, error } = await db.rpc('coach_attendance_context');
    if (error) throw new Error(error.message);
    return data as AttendanceContext;
  },
  async load(start: string, end: string): Promise<CoachDay[]> {
    const rows: CoachDay[] = [];
    for (let from=0;;from+=1000) {
      const { data, error } = await db.from('coach_attendance_entries').select('*').gte('date',start).lte('date',end).order('date').order('coach_id').range(from,from+999);
      if (error) throw new Error(error.message);
      rows.push(...(data || []) as CoachDay[]);
      if (!data || data.length<1000) return rows;
    }
  },
  async save(date: string, rows: CoachEdit[]): Promise<CoachDay[]> {
    const { data,error } = await db.rpc('coach_attendance_save',{ p_date: date,p_rows: rows });
    if (error) throw new Error(error.message);
    return (data || []) as CoachDay[];
  },
  async manage(kind: 'coach' | 'activity' | 'venue' | 'marker', values: Record<string, unknown>) {
    const { error } = await db.rpc('coach_attendance_manage',{ p_kind: kind,p_data: values });
    if (error) throw new Error(error.message);
  },
  async audit(entryId: string): Promise<{ id: string; created_at: string; changed_by_name: string; after_data: CoachDay }[]> {
    const { data,error } = await db.from('coach_attendance_audit').select('id,created_at,changed_by_name,after_data').eq('entry_id',entryId).order('created_at',{ascending:false}).limit(100);
    if(error) throw new Error(error.message);
    return data || [];
  },
};
export function attendanceError(error: unknown) {
  const message = error instanceof Error ? error.message : 'Please try again.';
  if (/does not exist|schema cache|Could not find.*function|PGRST202/i.test(message)) return 'Coach attendance is not set up yet. The attendance database update must be applied before recording entries.';
  return message;
}
