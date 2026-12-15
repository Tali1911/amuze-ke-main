export type CoachStatus = 'present' | 'absent' | 'unmarked';
export interface CoachRoster { id: string; name: string; profile_id: string | null; is_active: boolean }
export interface AttendanceKey { id: string; label: string; code: string; is_active: boolean }
export interface CoachAssignment { activity_id: string; venue_id: string; activity: string; venue: string; code: string; detail: string }
export interface CoachDay { id: string; coach_id: string; coach_name: string; date: string; status: CoachStatus; notes: string; assignments: CoachAssignment[]; version: number; marked_by: string | null; marked_by_name: string | null; updated_at: string }
export interface AttendanceFilters { start: string; end: string; coach: string; venue: string; activity: string }
export interface AttendanceContext { roster: CoachRoster[]; activities: AttendanceKey[]; venues: AttendanceKey[]; profiles: { id: string; name: string }[]; marker: { id: string; name: string } | null; can_manage: boolean }
export interface CoachEdit { coach_id: string; status: CoachStatus; notes: string; assignments: CoachAssignment[]; version: number | null }
export const kenyaToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
export const activityTone = (id: string) => ['bg-primary/10 text-primary border-primary/20', 'bg-secondary/15 text-foreground border-secondary/30', 'bg-accent/15 text-foreground border-accent/30'][Array.from(id).reduce((s, c) => s + c.charCodeAt(0), 0) % 3];
export function coachDailyRegister(rows: CoachDay[], roster: CoachRoster[], day: string): CoachDay[] {
  const stored = new Map(rows.filter(r => r.date === day).map(r => [r.coach_id, r]));
  for (const coach of roster) {
    if (coach.is_active && !stored.has(coach.id)) stored.set(coach.id, { id: '', coach_id: coach.id, coach_name: coach.name, date: day, status: 'unmarked', notes: '', assignments: [], version: 0, marked_by: null, marked_by_name: null, updated_at: '' });
  }
  return [...stored.values()].sort((a, b) => a.coach_name.localeCompare(b.coach_name));
}
export function filterCoachDays(rows: CoachDay[], f: AttendanceFilters): CoachDay[] {
  return rows.filter(r => r.date >= f.start && r.date <= f.end && (f.coach === 'all' || r.coach_id === f.coach) &&
    ((f.venue === 'all' && f.activity === 'all') || r.assignments.some(a => (f.venue === 'all' || a.venue_id === f.venue) && (f.activity === 'all' || a.activity_id === f.activity))))
    .map(r => ({ ...r, assignments: r.assignments.filter(a => (f.venue === 'all' || a.venue_id === f.venue) && (f.activity === 'all' || a.activity_id === f.activity)) }));
}
export function coachSummary(rows: CoachDay[]) {
  const unique = [...new Map(rows.map(r => [`${r.date}:${r.coach_id}`, r])).values()];
  return { present: unique.filter(r => r.status === 'present').length, absent: unique.filter(r => r.status === 'absent').length, unmarked: unique.filter(r => r.status === 'unmarked').length, assignments: unique.reduce((sum, r) => sum + r.assignments.length, 0) };
}
export function coachBreakdown(rows: CoachDay[], kind: 'venue' | 'activity' | 'date') {
  const groups = new Map<string, { label: string; days: Set<string>; assignments: number }>();
  for (const r of rows) {
    const parts = kind === 'date' ? [{ id: r.date, label: r.date }] : r.assignments.map(a => ({ id: kind === 'venue' ? a.venue_id : a.activity_id, label: kind === 'venue' ? a.venue : a.activity }));
    for (const p of parts) {
      const group = groups.get(p.id) || { label: p.label, days: new Set<string>(), assignments: 0 };
      if (r.status === 'present') group.days.add(`${r.date}:${r.coach_id}`);
      if (kind !== 'date') group.assignments++;
      else group.assignments += r.assignments.length;
      groups.set(p.id, group);
    }
  }
  return [...groups.entries()].map(([id, g]) => ({ id, label: g.label, present: g.days.size, assignments: g.assignments })).sort((a,b) => kind === 'date' ? a.id.localeCompare(b.id) : b.present - a.present);
}
export function validateCoachEdit(edit: CoachEdit): string | null {
  if (!edit.coach_id) return 'Choose a coach.';
  if (!['present', 'absent', 'unmarked'].includes(edit.status)) return 'Choose an attendance status.';
  if (edit.status !== 'present' && edit.assignments.length) return 'Only present coaches can have assignments.';
  const seen = new Set<string>();
  for (const a of edit.assignments) {
    if (!a.activity_id || !a.venue_id) return 'Choose an activity and venue for every assignment.';
    if ((a.activity_id === 'other' || a.venue_id === 'other') && !a.detail.trim()) return 'Describe the Other activity or venue.';
    const key = `${a.activity_id}:${a.venue_id}:${a.detail.trim().toLowerCase()}`;
    if (seen.has(key)) return 'Remove the repeated assignment.';
    seen.add(key);
  }
  if (edit.notes.length > 2000 || edit.assignments.some(a => a.detail.length > 500)) return 'Please shorten the notes.';
  return null;
}
export const reportColumns = ['Date', 'Coach', 'Attendance', 'Activity', 'Venue', 'Notes', 'Marked by', 'Last updated (EAT)'];
export function coachReportRows(rows: CoachDay[]): string[][] {
  return rows.flatMap(r => (r.assignments.length ? r.assignments : [null]).map(a => [r.date, r.coach_name, r.status, a ? `${a.code ? `${a.code} · ` : ''}${a.activity}` : '—', a?.venue || '—', [r.notes, a?.detail].filter(Boolean).join(' | '), r.marked_by_name || '—', r.updated_at ? new Date(r.updated_at).toLocaleString('en-GB', { timeZone: 'Africa/Nairobi' }) : '—']));
}
export function coachMatrix(rows: CoachDay[]) {
  const dates = [...new Set(rows.map(r => r.date))].sort();
  const coaches = [...new Map(rows.map(r => [r.coach_id, r.coach_name])).entries()].sort((a,b) => a[1].localeCompare(b[1]));
  const byKey = new Map(rows.map(r => [`${r.coach_id}:${r.date}`, r]));
  return { columns: ['Coach', ...dates], rows: coaches.map(([id, name]) => [name, ...dates.map(d => { const r = byKey.get(`${id}:${d}`); return !r ? 'No record' : `${r.status}${r.assignments.length ? ` | ${r.assignments.map(a => `${a.code || a.activity} @ ${a.venue}${a.detail ? ` (${a.detail})` : ''}`).join('; ')}` : ''}`; })]) };
}

/** Editing a filtered row must preserve its assignments outside the filter. */
export function coachEditOf(row: CoachDay, originals: CoachDay[]): CoachEdit {
  const source = originals.find(r => r.coach_id === row.coach_id && r.date === row.date) || row;
  return { coach_id: source.coach_id, status: source.status, notes: source.notes, assignments: source.assignments, version: source.id ? source.version : null };
}
