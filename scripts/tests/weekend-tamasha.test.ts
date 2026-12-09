import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_TAMASHA_OPTIONS, buildTamashaChildBooking, generateUpcomingWeekendDates, mergeTamashaOptions,
  tamashaAvailableDates, tamashaDayCharge, tamashaDayTotal, tamashaOptionsForLocation, toggleTamashaOption,
  validateTamashaDay, isTamashaOptionBookable, pruneTamashaAdults, tamashaOptionAllowsAdult,
} from '../../src/utils/weekendTamasha';
import { buildClientStatements, StatementSource } from '../../src/utils/clientStatement';

const options = DEFAULT_TAMASHA_OPTIONS;
const SIGIRIA = 'Kurura Gate F';
const NGONG = 'Ngong Sanctuary';
// Wednesday 2 December 2026, midday in Kenya.
const wednesday = new Date('2026-12-02T09:00:00Z');
const price = (id: string) => options.find((option) => option.id === id)?.price;

describe('Weekend Tamasha prices', () => {
  test('the 3-hour Tamasha is KES 1,500', () => expect(price('tamasha')).toBe(1500));
  test('rope course is KES 600 for 2 rounds and KES 1,000 for 1 hour', () => {
    expect(price('rope-2-rounds')).toBe(600);
    expect(price('rope-1-hour')).toBe(1000);
  });
  test('archery is KES 600 for 10 arrows and KES 1,000 for 45 minutes', () => {
    expect(price('archery-10-arrows')).toBe(600);
    expect(price('archery-45-min')).toBe(1000);
  });
  test('painting is KES 700', () => expect(price('painting')).toBe(700));
  test('bike training defaults to KES 1,500 per 1-hour session and follows the editor price', () => {
    expect(price('bike-training')).toBe(1500);
    const edited = mergeTamashaOptions([{ id: 'bike-training', price: 1800 }]);
    expect(edited.find((option) => option.id === 'bike-training')?.price).toBe(1800);
    expect(tamashaDayTotal(['bike-training', 'painting'], edited)).toBe(2500);
  });
  test('trampoline is KES 300 for 1 hour', () => {
    expect(price('trampoline')).toBe(300);
    expect(validateTamashaDay(['trampoline'], options, NGONG)).toBeNull();
  });
  test('a station without a price cannot be booked online', () => {
    const unpriced = mergeTamashaOptions([{ id: 'painting', price: 0 }]);
    expect(isTamashaOptionBookable(unpriced.find((option) => option.id === 'painting')!)).toBe(false);
    expect(validateTamashaDay(['painting'], unpriced, NGONG)).not.toBeNull();
  });
  test('editor changes cannot move a station to another venue', () => {
    const edited = mergeTamashaOptions([{ id: 'rope-1-hour', locations: [NGONG], price: 900 }]);
    expect(edited.find((option) => option.id === 'rope-1-hour')?.locations).toEqual([SIGIRIA]);
  });
});

describe('Weekend Tamasha venue rules', () => {
  const ids = (location: string) => tamashaOptionsForLocation(options, location).map((option) => option.id);
  test('rope course is offered at Sigiria only', () => {
    expect(ids(SIGIRIA)).toContain('rope-1-hour');
    expect(ids(NGONG)).not.toContain('rope-1-hour');
    expect(validateTamashaDay(['rope-2-rounds'], options, NGONG)).not.toBeNull();
  });
  test('archery and trampoline are offered at Ngong only', () => {
    expect(ids(NGONG)).toEqual(expect.arrayContaining(['archery-10-arrows', 'archery-45-min', 'trampoline']));
    expect(ids(SIGIRIA)).not.toContain('archery-45-min');
    expect(ids(SIGIRIA)).not.toContain('trampoline');
    expect(validateTamashaDay(['archery-45-min'], options, SIGIRIA)).not.toBeNull();
  });
  test('Tamasha, painting and bike training are offered at both venues', () => {
    for (const location of [SIGIRIA, NGONG]) expect(ids(location)).toEqual(expect.arrayContaining(['tamasha', 'painting', 'bike-training']));
  });
});

describe('Weekend Tamasha day choice', () => {
  test('a day is either the Tamasha or single stations', () => {
    expect(toggleTamashaOption(['painting', 'rope-1-hour'], 'tamasha', options)).toEqual(['tamasha']);
    expect(toggleTamashaOption(['tamasha'], 'painting', options)).toEqual(['painting']);
    expect(validateTamashaDay(['tamasha', 'painting'], options, SIGIRIA)).not.toBeNull();
    expect(validateTamashaDay([], options, SIGIRIA)).not.toBeNull();
  });
  test('the two rope course choices replace each other', () => {
    expect(toggleTamashaOption(['rope-2-rounds', 'painting'], 'rope-1-hour', options)).toEqual(['painting', 'rope-1-hour']);
    expect(validateTamashaDay(['rope-2-rounds', 'rope-1-hour'], options, SIGIRIA)).not.toBeNull();
  });
  test('several stations add up per child per day', () => {
    expect(validateTamashaDay(['rope-1-hour', 'painting'], options, SIGIRIA)).toBeNull();
    expect(tamashaDayTotal(['rope-1-hour', 'painting'], options)).toBe(1700);
  });
  test('a booking keeps each day\'s activities and price', () => {
    const booking = buildTamashaChildBooking({ '2026-12-06': ['archery-10-arrows', 'painting'], '2026-12-05': ['tamasha'] }, options);
    expect(booking.selectedDates).toEqual(['2026-12-05', '2026-12-06']);
    expect(booking.selectedSessionRates).toEqual({ '2026-12-05': 1500, '2026-12-06': 1300 });
    expect(booking.selectedSessions).toEqual({ '2026-12-05': 'tamasha', '2026-12-06': 'stations' });
    expect(booking.selectedActivities['2026-12-06']).toEqual(['Archery (10 arrows)', 'Painting']);
    expect(booking.price).toBe(2800);
  });
});

describe('Weekend Tamasha dates', () => {
  test('only upcoming Saturdays and Sundays are generated', () => {
    expect(generateUpcomingWeekendDates(wednesday, 2)).toEqual(['2026-12-05', '2026-12-06', '2026-12-12', '2026-12-13']);
  });
  test('on a Sunday, Saturday has passed and Sunday is still offered', () => {
    expect(generateUpcomingWeekendDates(new Date('2026-12-06T09:00:00Z'), 2)).toEqual(['2026-12-06', '2026-12-12', '2026-12-13']);
  });
  test('published days win for their weekend and other weekends fall back', () => {
    const dates = tamashaAvailableDates(['2026-12-05', '2026-12-09', '2026-11-28'], wednesday, 2);
    expect(dates).toEqual(['2026-12-05', '2026-12-12', '2026-12-13']);
  });
});

describe('Weekend Tamasha statements', () => {
  test('an attended day is charged at the price booked for that day', () => {
    const child = { selectedDates: ['2026-12-05', '2026-12-06'], selectedSessionRates: { '2026-12-05': 1500, '2026-12-06': 700 }, selectedActivities: { '2026-12-06': ['Painting'] }, price: 2200 };
    expect(tamashaDayCharge(child, '2026-12-06')).toEqual({ amount: 700, label: 'Painting' });
    expect(tamashaDayCharge(child, '2026-12-05')).toEqual({ amount: 1500, label: 'Weekend Tamasha' });
  });
  test('the client statement bills a station day at the station price, not a camp day rate', () => {
    const statements = buildClientStatements({
      registrations: [{
        id: 'r1', registration_number: 'WT-1', parent_name: 'Wanjiru Kamau', email: 'wanjiru@example.com', phone: '0711000111',
        camp_type: 'weekend-tamasha', total_amount: 700, payment_status: 'unpaid', created_at: '2026-12-01T08:00:00Z',
        children: [{ childName: 'Amani', selectedDates: ['2026-12-06'], selectedSessions: { '2026-12-06': 'stations' }, selectedSessionRates: { '2026-12-06': 700 }, selectedActivities: { '2026-12-06': ['Painting'] }, price: 700 }],
      }],
      attendance: [{ id: 'a1', registration_id: 'r1', child_name: 'Amani', check_in_time: '2026-12-06T07:00:00Z', attendance_date: '2026-12-06' }],
      invoices: [], payments: [], actionItems: [],
    } as unknown as StatementSource);
    expect(statements.length).toBe(1);
    expect(statements[0].totalCharged).toBe(700);
    expect(statements[0].balanceDue).toBe(700);
  });
});

describe('Weekend Tamasha adults joining', () => {
  test('adults can only do archery, painting and trampoline', () => {
    const allowed = options.filter(tamashaOptionAllowsAdult).map((option) => option.id);
    expect(allowed).toEqual(['archery-10-arrows', 'archery-45-min', 'trampoline', 'painting']);
    expect(validateTamashaDay(['rope-2-rounds'], options, SIGIRIA, ['rope-2-rounds'])).toBe('Adults can only join archery, painting and trampoline');
    expect(validateTamashaDay(['tamasha'], options, NGONG, ['tamasha'])).toBe('Adults can only join archery, painting and trampoline');
    expect(validateTamashaDay(['bike-training'], options, NGONG, ['bike-training'])).toBe('Adults can only join archery, painting and trampoline');
    expect(validateTamashaDay(['archery-10-arrows', 'painting', 'trampoline'], options, NGONG, ['archery-10-arrows', 'painting', 'trampoline'])).toBeNull();
  });
  test('an adult can only join an activity the child is doing', () => {
    expect(validateTamashaDay(['painting'], options, NGONG, ['trampoline'])).toBe('An adult can only join an activity the child is doing');
    expect(pruneTamashaAdults(['archery-10-arrows', 'painting'], ['archery-45-min', 'painting'], options)).toEqual(['painting']);
  });
  test('the adult pays the child price until an adult price is set, and totals include it', () => {
    expect(tamashaDayTotal(['archery-10-arrows', 'painting'], options, ['painting'])).toBe(600 + 700 + 700);
    const edited = mergeTamashaOptions([{ id: 'painting', adultPrice: 900 }, { id: 'rope-1-hour', adultPrice: 900 }]);
    expect(tamashaDayTotal(['painting'], edited, ['painting'])).toBe(700 + 900);
    expect(edited.find((option) => option.id === 'rope-1-hour')?.adultPrice).toBeUndefined();
  });
  test('the booking keeps the adult activity and price, so later price edits do not change it', () => {
    const booking = buildTamashaChildBooking({ '2026-12-06': ['archery-10-arrows', 'trampoline'] }, options, { '2026-12-06': ['trampoline', 'rope-1-hour'] });
    expect(booking.selectedActivities['2026-12-06']).toEqual(['Archery (10 arrows)', 'Trampoline (1 hour)', 'Adult: Trampoline (1 hour)']);
    expect(booking.adultActivities).toEqual({ '2026-12-06': ['Trampoline (1 hour)'] });
    expect(booking.adultSessionRates).toEqual({ '2026-12-06': 300 });
    expect(booking.selectedSessionRates['2026-12-06']).toBe(1200);
    expect(booking.price).toBe(1200);
    expect(tamashaDayCharge(booking, '2026-12-06')).toEqual({ amount: 1200, label: 'Archery (10 arrows) + Trampoline (1 hour) + Adult: Trampoline (1 hour)' });
  });
  test('a booking without adults stores no adult lines', () => {
    const booking = buildTamashaChildBooking({ '2026-12-06': ['painting'] }, options);
    expect(booking.adultActivities).toEqual({});
    expect(booking.selectedActivities['2026-12-06']).toEqual(['Painting']);
  });
});
