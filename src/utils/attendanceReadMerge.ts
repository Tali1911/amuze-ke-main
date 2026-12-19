/** An attendance read started before a local save must not undo that save. */
export function mergeAttendanceRead<T extends { id?: string }>(
  fetched: Record<string, T>, current: Record<string, T>,
  versionsAtRead: ReadonlyMap<string, number>, writeVersions: ReadonlyMap<string, number>,
): Record<string, T> {
  return {
    ...fetched,
    ...Object.fromEntries(Object.entries(current).filter(([key, row]) =>
      row?.id === 'temp' || (writeVersions.get(key) || 0) !== (versionsAtRead.get(key) || 0))),
  };
}
