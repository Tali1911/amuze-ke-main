import { expect, test } from 'bun:test';
import {
  customLocationError, eventBookingSummary, eventExportCells, expectedPeople, locationDisplay,
  normalizeCustomLocation, partyHeadcountError, teamHeadcountErrors, toEventDateValue,
} from '../../src/utils/eventBookingDetails';

test('a party needs a whole number of at least 1 expected person', () => {
  expect(partyHeadcountError('25')).toBeNull();
  expect(partyHeadcountError('0')).not.toBeNull();
  expect(partyHeadcountError('')).not.toBeNull();
  expect(partyHeadcountError('12.5')).not.toBeNull();
  expect(partyHeadcountError('-3')).not.toBeNull();
});

test('team building needs whole numbers and at least 1 person in total', () => {
  expect(teamHeadcountErrors('20', '0')).toEqual({ adults: null, children: null, total: null });
  expect(teamHeadcountErrors('0', '0').total).not.toBeNull();
  expect(teamHeadcountErrors('', '4').adults).not.toBeNull();
  expect(teamHeadcountErrors('3', '1.5').children).not.toBeNull();
});

test('team building expected people is adults plus children', () => {
  expect(expectedPeople({ adults_number: '20', children_number: '10' }, 'team-building')).toMatchObject({
    total: 30, adults: 20, children: 10, label: '30 people (20 adults, 10 children)',
  });
  expect(expectedPeople({ adults_number: 1, children_number: 0 }, 'team-building').label).toBe('1 person (1 adult, 0 children)');
});

test('party expected people is the guest total, and old free-text values are shown as typed', () => {
  expect(expectedPeople({ guests_number: '25' }, 'parties')).toMatchObject({ total: 25, label: '25 people' });
  expect(expectedPeople({ guests_number: 'about 30' }, 'parties')).toMatchObject({ total: null, label: 'about 30' });
});

test('choosing a different location requires the venue', () => {
  expect(customLocationError('other', '   ')).not.toBeNull();
  expect(customLocationError('other', undefined)).not.toBeNull();
  expect(customLocationError('other', 'x'.repeat(201))).not.toBeNull();
  expect(customLocationError('other', 'Our garden in Runda')).toBeNull();
  expect(customLocationError('tigoni', '')).toBeNull();
});

test('a venue is stored only when the client chose a different location', () => {
  expect(normalizeCustomLocation('other', '  Our   garden, Runda ')).toBe('Our garden, Runda');
  expect(normalizeCustomLocation('karura-f', 'Our garden')).toBeNull();
});

test('listed locations keep their names and a client venue is flagged', () => {
  expect(locationDisplay({ location: 'karura-f' }, 'parties')).toEqual({ label: 'Karura Gate F', isClientVenue: false });
  expect(locationDisplay({ location: 'karura-gate-a' }, 'team-building')).toEqual({ label: 'Karura Gate A', isClientVenue: false });
  expect(locationDisplay({ location: 'other', custom_location: 'Runda Estate clubhouse' }, 'parties'))
    .toEqual({ label: 'Runda Estate clubhouse', isClientVenue: true });
});

test('the event day is saved and shown as the day picked in Kenya', () => {
  expect(toEventDateValue(new Date(2026, 11, 5))).toBe('2026-12-05');
  expect(eventBookingSummary({ event_date: '2026-12-05' }, 'parties').eventDate).toBe('Sat, 5 Dec 2026');
});

test('exports carry event date, people, location and a formula-safe client venue', () => {
  const row = { event_date: '2026-12-05', guests_number: '25', location: 'other', custom_location: '=HYPERLINK("x")' };
  expect(eventExportCells(row, 'parties')).toEqual(['Sat, 5 Dec 2026', '25 people', 'Client venue', `'=HYPERLINK("x")`]);
  expect(eventExportCells({ ...row, location: 'tigoni', custom_location: null }, 'parties').slice(2)).toEqual(['Tigoni', '']);
});
