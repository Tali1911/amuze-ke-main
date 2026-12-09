import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { parseLocalDate } from '@/utils/dateUtils';

export interface TeamBuildingLock {
  id: string;
  event_date: string;
  venue: string;
  status: 'locked' | 'released';
  source: 'paid' | 'cms';
  registration_id: string | null;
  note: string | null;
  created_at: string;
  released_at: string | null;
}

// The locked-dates table is newer than the generated database types.
const db = supabase as unknown as SupabaseClient;
const table = () => db.from('team_building_locked_dates');

export const DATE_ALREADY_LOCKED = 'This venue is already locked on that date.';

/** Venue + date locks for Team Building: public availability, and the staff lock/release actions. */
export const teamBuildingLockService = {
  /**
   * Days a venue cannot be booked, for the public date picker. Only dates are returned.
   * An empty list is returned when availability cannot be read; the database still rejects a locked day.
   */
  async getUnavailableDates(venue: string): Promise<Date[]> {
    if (!venue) return [];
    const { data, error } = await db.rpc('team_building_unavailable_dates', { p_venue: venue });
    if (error) {
      console.error('Could not load unavailable dates:', error);
      return [];
    }
    return ((data || []) as Array<{ event_date: string }>)
      .map((row) => String(row.event_date).slice(0, 10))
      .filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day))
      .map(parseLocalDate);
  },

  async list(): Promise<TeamBuildingLock[]> {
    const { data, error } = await table().select('*').order('event_date', { ascending: true });
    if (error) throw error;
    // Parties share this table; rows saved before the programme column existed are Team Building locks.
    return ((data || []) as Array<TeamBuildingLock & { program?: string }>).filter(
      (row) => !row.program || row.program === 'team-building',
    );
  },

  async findForRegistration(registrationId: string): Promise<TeamBuildingLock | null> {
    const { data, error } = await table()
      .select('*')
      .eq('registration_id', registrationId)
      .eq('status', 'locked')
      .limit(1);
    if (error) throw error;
    return (data?.[0] as TeamBuildingLock) || null;
  },

  /** Staff lock. The database allows one live lock per venue and day and rejects a second. */
  async lock(input: { eventDate: string; venue: string; note: string; registrationId?: string | null }): Promise<void> {
    const { data: auth } = await supabase.auth.getUser();
    const { error } = await table().insert({
      event_date: input.eventDate,
      venue: input.venue,
      status: 'locked',
      source: 'cms',
      registration_id: input.registrationId || null,
      note: input.note.trim().slice(0, 500),
      created_by: auth?.user?.id || null,
    });
    if (error) {
      if (error.code === '23505') throw new Error(DATE_ALREADY_LOCKED);
      throw error;
    }
  },

  /** Release keeps the history: the row is marked released with the reason added to its note. */
  async release(lock: Pick<TeamBuildingLock, 'id' | 'note'>, reason: string): Promise<void> {
    const { data: auth } = await supabase.auth.getUser();
    const now = new Date().toISOString();
    const note = [lock.note, `Released: ${reason.trim().slice(0, 300)}`].filter(Boolean).join(' | ');
    const { error } = await table()
      .update({ status: 'released', released_at: now, released_by: auth?.user?.id || null, note, updated_at: now })
      .eq('id', lock.id)
      .eq('status', 'locked');
    if (error) throw error;
  },
};
