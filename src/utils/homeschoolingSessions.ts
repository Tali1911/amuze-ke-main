export interface HomeschoolingRates { half: number; full: number }

export const HOMESCHOOLING_HALF_DAY_SLOTS = [
  { value: 'morning', label: '9 AM–1 PM' },
  { value: 'afternoon', label: '12 PM–4 PM' },
] as const;

export function homeschoolingRates(packages: Array<{ sessionType?: string; pricePerSession?: number }> = []): HomeschoolingRates {
  const rate = (type: string, fallback: number) => {
    const value = packages.find(p => p.sessionType === type)?.pricePerSession;
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
  };
  return { half: rate('half', 1500), full: rate('full', 3000) };
}

export function homeschoolingSessions(rates = homeschoolingRates()) {
  return [
    { value: 'full', label: 'Full Day (9 AM–4 PM)', price: rates.full },
    { value: 'half', label: 'Half Day', price: rates.half },
  ];
}

export function homeschoolingDayRate(session: string | undefined, savedRate?: unknown, rates = homeschoolingRates()): number {
  if (typeof savedRate === 'number' && Number.isFinite(savedRate) && savedRate > 0) return savedRate;
  return session === 'half' ? rates.half : rates.full;
}