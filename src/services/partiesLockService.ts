import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

export interface PartyLock {
  id: string;
  event_date: string;
  venue: string;
  start_time: string;
  end_time: string;
  status: 'locked' | 'released';
  source: 'paid' | 'cms';
  party_registration_id: string | null;
  note: string | null;
  created_at: string;
  released_at: string | null;
}

/** A taken time slot as the public may see it: the day, the times, and whether the venue is full that day. */
export interface PartyTakenSlot {
  day: string;
  start: string;
  end: string;
  dayFull: boolean;
}

// Parties share the locked-dates table with Team Building; it is newer than the generated database types.
const db = supabase as unknown as SupabaseClient;
const table = () => db.from('team_building_locked_dates');

export const PARTY_SLOT_TAKEN = 'Another party already holds this time, or the venue is full for that day.';

/** Venue + date + time locks for parties: public availability, and the staff lock/release actions. */
export const partiesLockService = {
  /**
   * Taken slots at a venue, for the public form. Only dates and times are returned.
   * An empty list is returned when availability cannot be read; the database still rejects a taken slot.
   */
  async getTakenSlots(venue: string): Promise<PartyTakenSlot[]> {
    if (!venue) return [];
    const { data, error } = await db.rpc('parties_unavailable_slots', { p_venue: venue });
    if (error) {
      console.error('Could not load taken party slots:', error);
      return [];
    }
    return ((data || []) as Array<Record<string, unknown>>)
      .map((row) => ({
        day: String(row.event_date).slice(0, 10),
        start: String(row.start_time ?? '').slice(0, 5),
        end: String(row.end_time ?? '').slice(0, 5),
        dayFull: row.day_full === true,
      }))
      .filter((slot) => /^\d{4}-\d{2}-\d{2}$/.test(slot.day));
  },

  async list(): Promise<PartyLock[]> {
    const { data, error } = await table()
      .select('*')
      .eq('program', 'parties')
      .order('event_date', { ascending: true })
      .order('start_time', { ascending: true });
    if (error) throw error;
    return (data || []) as PartyLock[];
  },

  async findForRegistration(registrationId: string): Promise<PartyLock | null> {
    const { data, error } = await table()
      .select('*')
      .eq('program', 'parties')
      .eq('party_registration_id', registrationId)
      .eq('status', 'locked')
      .limit(1);
    if (error) throw error;
    return (data?.[0] as PartyLock) || null;
  },

  /** Staff lock. The database rejects an overlapping party or a venue that is full for the day. */
  async lock(input: { eventDate: string; venue: string; startTime: string; endTime: string; note: string; registrationId?: string | null }): Promise<void> {
    const { data: auth } = await supabase.auth.getUser();
    const { error } = await table().insert({
      program: 'parties',
      event_date: input.eventDate,
      venue: input.venue,
      start_time: input.startTime,
      end_time: input.endTime,
      status: 'locked',
      source: 'cms',
      party_registration_id: input.registrationId || null,
      note: input.note.trim().slice(0, 500),
      created_by: auth?.user?.id || null,
    });
    if (error) {
      if (error.code === '23505') throw new Error(PARTY_SLOT_TAKEN);
      throw error;
    }
  },

  /** Release keeps the history: the row is marked released with the reason added to its note. */
  async release(lock: Pick<PartyLock, 'id' | 'note'>, reason: string): Promise<void> {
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
