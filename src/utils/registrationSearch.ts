type SearchableRegistration = {
  registration_number?: string | null;
  parent_name?: string | null;
  email?: string | null;
  phone?: string | null;
  children?: unknown;
};

export const matchesRegistrationSearch = (registration: SearchableRegistration, term: string) => {
  const query = term.trim().toLocaleLowerCase();
  if (!query) return true;
  const children = Array.isArray(registration.children) ? registration.children : [];
  return [registration.registration_number, registration.parent_name, registration.email, registration.phone,
    ...children.map(child => child?.childName)]
    .some(value => typeof value === 'string' && value.toLocaleLowerCase().includes(query));
};

/** Filter the loaded list without querying or discarding its unfiltered records. */
export const filterLoadedRegistrations = <T extends SearchableRegistration>(rows: T[], term: string): T[] =>
  term.trim() ? rows.filter(row => matchesRegistrationSearch(row, term)) : rows;

// Scan lightweight identity pages; hydrate/payment-resolve only matching bookings.
export async function searchRegistrationPages<T extends SearchableRegistration, R>(
  term: string,
  loadPage: (from: number, to: number) => Promise<T[]>,
  hydrate: (matches: T[]) => Promise<R[]>,
  onBatch?: (matches: R[]) => void,
) {
  const results: R[] = [];
  let from = 0;
  for (let page = 0; ; page++) {
    const size = page === 0 ? 100 : 1000;
    const rows = await loadPage(from, from + size - 1);
    const matches = rows.filter(row => matchesRegistrationSearch(row, term));
    if (matches.length) results.push(...await hydrate(matches));
    onBatch?.([...results]);
    from += rows.length;
    if (rows.length < size) return results;
  }
}