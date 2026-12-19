import { expect, test } from 'bun:test';
import { filterLoadedRegistrations, matchesRegistrationSearch, searchRegistrationPages } from '../../src/utils/registrationSearch';

const booking = {
  id: 'booking-1', registration_number: 'CR-MRU9ZHXA-47SIFP', parent_name: 'Grace',
  email: 'grace@example.com', phone: '0712345678',
  children: [{ childName: 'Hanad' }, { childName: 'Bilan' }],
};

test('finds either child using partial, case-insensitive names', () => {
  expect(matchesRegistrationSearch(booking, ' HAN ')).toBe(true);
  expect(matchesRegistrationSearch(booking, 'bilan')).toBe(true);
  expect(matchesRegistrationSearch(booking, 'Zaza')).toBe(false);
});

test('preserves parent, email, phone and booking-number searches', () => {
  for (const query of ['grace', 'GRACE@EXAMPLE', '071234', 'MRU9ZHXA']) {
    expect(matchesRegistrationSearch(booking, query)).toBe(true);
  }
});

test('does not search unrelated child fields or treat punctuation as query syntax', () => {
  expect(matchesRegistrationSearch({ children: [{ childName: 'Adam', specialNeeds: 'Hanad' }] }, 'Hanad')).toBe(false);
  expect(matchesRegistrationSearch({ children: [{ childName: "Jo, O'Neil" }] }, "O'Neil")).toBe(true);
  expect(matchesRegistrationSearch(booking, '%')).toBe(false);
  expect(matchesRegistrationSearch({ children: null }, 'Hanad')).toBe(false);
});

test('finds older matching children beyond the first batch and row cap, hydrating matches only', async () => {
  const rows = Array.from({ length: 1101 }, (_, index) => ({
    ...booking, id: String(index), children: [{ childName: index === 1100 ? 'Bilan' : 'Other' }],
  }));
  const hydrated: string[] = [];
  const progress: number[] = [];
  const result = await searchRegistrationPages('bilan', async (from, to) => rows.slice(from, to + 1),
    async matches => { hydrated.push(...matches.map(row => row.id)); return matches; },
    matches => progress.push(matches.length));
  expect(result.map(row => row.id)).toEqual(['1100']);
  expect(hydrated).toEqual(['1100']);
  expect(progress).toEqual([0, 0, 1]);
});

test('failed pages reject instead of returning a supposedly complete partial search', async () => {
  await expect(searchRegistrationPages('Hanad', async () => { throw new Error('Access denied'); }, async rows => rows))
    .rejects.toThrow('Access denied');
});

test('filters loaded clients instantly by every identity field and either child, without changing the list', () => {
  const unrelated = { ...booking, id: 'other', registration_number: 'OTHER', parent_name: 'Other',
    email: 'other@example.net', phone: '0799999999', children: [{ childName: 'Other child' }] };
  const loaded = [booking, unrelated];
  for (const term of ['MRU9ZHXA', 'Grace', 'grace@example.com', '071234', 'Hanad', 'BILAN']) {
    expect(filterLoadedRegistrations(loaded, term).map(row => row.id)).toEqual(['booking-1']);
  }
  expect(filterLoadedRegistrations(loaded, 'not found')).toEqual([]);
  expect(filterLoadedRegistrations(loaded, '  ')).toBe(loaded);
  expect(loaded).toEqual([booking, unrelated]);
});
