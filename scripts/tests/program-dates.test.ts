import { expect, test } from 'bun:test';
import {
  getKenyaToday, getPublishedProgramDates, millisecondsUntilKenyaMidnight,
  normalizeProgramLocation, resolveProgramDates, retainAvailableDates,
} from '../../src/utils/publishedProgramDates';
import { programTypes } from '../../src/services/programMappingService';
import { getVisibleDateWeeks } from '../../src/utils/dateSelectorWeeks';

const now = new Date('2026-11-25T05:05:00Z');
const schedule = {
  programType: 'homeschooling', location: 'Kurura Gate F',
  start: '2026-11-23', end: '2027-02-26',
  eventDates: ['2026-11-23', '2026-11-25', '2026-11-27', '2027-01-06', '2027-02-26'],
};

test('Homeschooling includes only published dates, not intervening recurring Wednesdays or Fridays', () => {
  expect(getPublishedProgramDates([schedule], 'homeschooling', undefined, now))
    .toEqual(['2026-11-25', '2026-11-27', '2027-01-06', '2027-02-26']);
});

test('Little Explorers includes only its published dates, never another program', () => {
  const little = { ...schedule, programType: 'little-forest', eventDates: ['2026-11-26', '2026-11-30'] };
  expect(getPublishedProgramDates([schedule, little], 'little-forest', undefined, now))
    .toEqual(['2026-11-26', '2026-11-30']);
});

test('calendar-only mode excludes future saved form dates when no sessions are published', () => {
  expect(resolveProgramDates([], ['2026-12-01'], true, now)).toEqual([]);
});

test('calendar-only mode excludes saved dates once the last published session expires', () => {
  expect(resolveProgramDates(['2026-11-24'], ['2026-12-01'], true, now)).toEqual([]);
});

test('a session stays available today and expires at midnight Kenya time', () => {
  const dates = ['2026-11-25', '2026-11-27'];
  expect(resolveProgramDates(dates, [], true, new Date('2026-11-25T20:59:59Z'))).toEqual(dates);
  expect(resolveProgramDates(dates, [], true, new Date('2026-11-25T21:00:00Z'))).toEqual(['2026-11-27']);
  expect(getKenyaToday(new Date('2026-11-25T21:00:00Z'))).toBe('2026-11-26');
});

test('open forms schedule a refresh at Kenya midnight rather than browser midnight', () => {
  expect(millisecondsUntilKenyaMidnight(new Date('2026-11-25T20:59:00Z'))).toBe(60050);
  expect(millisecondsUntilKenyaMidnight(new Date('2026-11-25T21:00:00Z'))).toBe(86400050);
});

test('location-specific sessions do not leak into another location', () => {
  const ngong = { ...schedule, location: 'Ngong Sanctuary', eventDates: ['2026-11-26'] };
  expect(getPublishedProgramDates([schedule, ngong], 'homeschooling', ' ngong sanctuary ', now))
    .toEqual(['2026-11-26']);
  expect(getPublishedProgramDates([schedule], 'homeschooling', 'Ngong Sanctuary', now)).toEqual([]);
});

test('legacy events with no locations retain the existing all-location behavior', () => {
  expect(getPublishedProgramDates([{ ...schedule, location: undefined }], 'homeschooling', 'Kurura Gate F', now))
    .toEqual(['2026-11-25', '2026-11-27', '2027-01-06', '2027-02-26']);
});

test('explicit staff date ranges are supported without timezone-shifting their days', () => {
  const range = { ...schedule, eventDates: undefined, start: '2026-11-24T21:00:00Z', end: '2026-11-26T21:00:00Z' };
  expect(getPublishedProgramDates([range], 'homeschooling', undefined, now))
    .toEqual(['2026-11-25', '2026-11-26', '2026-11-27']);
});

test('unpublishing or expiring a selected date removes it without changing other selections', () => {
  expect(retainAvailableDates(['2026-11-25', '2026-11-27', '2027-01-06'], ['2026-11-27', '2027-01-06']))
    .toEqual(['2026-11-27', '2027-01-06']);
});

test('legacy camp fallbacks remain supported and seasonal camp mappings stay separate', () => {
  expect(resolveProgramDates([], ['2026-12-01'], false, now)).toEqual(['2026-12-01']);
  const october = { ...schedule, programType: 'mid-term-oct' };
  expect(getPublishedProgramDates([october], 'mid-term-october', undefined, now))
    .toEqual(['2026-11-25', '2026-11-27', '2027-01-06', '2027-02-26']);
  expect(getPublishedProgramDates([october], 'mid-term-feb-march', undefined, now)).toEqual([]);
});

test('staff calendar exposes both program types', () => {
  expect(programTypes.find((program) => program.value === 'little-forest')?.url).toBe('/programs/little-forest');
  expect(programTypes.find((program) => program.value === 'homeschooling')?.url).toBe('/programs/homeschooling');
});

const publishedWeeks: Array<[number, { date: string }[]]> = [
  [1, [{ date: '2026-11-25' }]],
  [2, [{ date: '2026-12-02' }]],
  [4, [{ date: '2026-12-16' }]],
  [5, [{ date: '2026-12-23' }]],
  [8, [{ date: '2027-01-13' }, { date: '2027-01-15' }]],
  [10, [{ date: '2027-01-27' }]],
];

test('program date selection initially offers four published weeks, including schedules with gaps', () => {
  expect(getVisibleDateWeeks(publishedWeeks, [], 4).map(([week]) => week)).toEqual([1, 2, 4, 5]);
});

test('collapsing later weeks keeps every selected later week visible without changing selections', () => {
  const selected = ['2027-01-15', '2027-01-27'];
  expect(getVisibleDateWeeks(publishedWeeks, selected, 4).map(([week]) => week)).toEqual([1, 2, 4, 5, 8, 10]);
  expect(selected).toEqual(['2027-01-15', '2027-01-27']);
});

test('showing all dates and legacy camp defaults offer all published weeks', () => {
  expect(getVisibleDateWeeks(publishedWeeks, [])).toEqual(publishedWeeks);
});

test('deselecting the last date in a later week allows it to collapse while another selected week stays visible', () => {
  expect(getVisibleDateWeeks(publishedWeeks, ['2027-01-15'], 4).map(([week]) => week)).toEqual([1, 2, 4, 5, 8]);
});

test('a short schedule remains fully visible without requiring expansion', () => {
  expect(getVisibleDateWeeks(publishedWeeks.slice(0, 2), [], 4)).toEqual(publishedWeeks.slice(0, 2));
});
test('calendar venues typed with street details still match the form venue', () => {
  const typed = { ...schedule, programType: 'little-forest', location: ' Karura Forest, Thigiri lane, Gate F', eventDates: ['2026-11-26'] };
  expect(getPublishedProgramDates([typed], 'little-forest', 'Kurura Gate F', now)).toEqual(['2026-11-26']);
  expect(getPublishedProgramDates([typed], 'little-forest', 'Ngong Sanctuary', now)).toEqual([]);
  expect(normalizeProgramLocation('Ngong Road Forest Sanctuary')).toBe('ngong sanctuary');
});
