// Team Building prices and booking rules shared by the form, the staff screens and the payment
// function. This file must stay self-contained (no imports): `bun run sync:team-building` inlines it
// into supabase/functions/team-building-payment/index.ts so the server prices bookings the same way.

export interface TeamBuildingVenueRate {
  key: string;
  label: string;
  /** KES per person for a day programme; null means the venue is always quoted. */
  perPerson: number | null;
  /** One-off KES fee per event. */
  eventFee: number;
  overnightAllowed: boolean;
  archeryAllowed: boolean;
  soundSystemAllowed: boolean;
  /** When true only the 2-3 hour format is offered (client venues). */
  shortFormatOnly: boolean;
  /** When true a paid booking locks the venue for that date. */
  lockOnPayment: boolean;
}

export interface TeamBuildingPricing {
  venues: TeamBuildingVenueRate[];
  minGroupSize: number;
  parallelCircuitsAbove: number;
  overnightNoticeDays: number;
}

export const TB_OWN_VENUE = "other";
export const TB_FORMATS = ["2-3-hours", "half-day", "full-day", "overnight"];
export const TB_QUOTED_EXTRAS = ["archery", "add-on-activities", "speaker", "conference-room", "sound-system", "transport", "accommodation"];

export const DEFAULT_TB_PRICING: TeamBuildingPricing = {
  venues: [
    { key: "karura-gate-f", label: "Karura Forest Gate F", perPerson: 1500, eventFee: 0, overnightAllowed: false, archeryAllowed: false, soundSystemAllowed: false, shortFormatOnly: false, lockOnPayment: true },
    { key: "karura-gate-a", label: "Karura Forest Gate A", perPerson: 2500, eventFee: 0, overnightAllowed: false, archeryAllowed: false, soundSystemAllowed: true, shortFormatOnly: false, lockOnPayment: true },
    { key: "ngong", label: "Ngong Road Forest Sanctuary", perPerson: 1500, eventFee: 0, overnightAllowed: true, archeryAllowed: true, soundSystemAllowed: true, shortFormatOnly: false, lockOnPayment: true },
    { key: "rowallan", label: "Rowallan Camp", perPerson: 1500, eventFee: 0, overnightAllowed: true, archeryAllowed: true, soundSystemAllowed: true, shortFormatOnly: false, lockOnPayment: true },
    { key: "bracken-hurst", label: "Bracken Hurst", perPerson: null, eventFee: 0, overnightAllowed: true, archeryAllowed: true, soundSystemAllowed: true, shortFormatOnly: false, lockOnPayment: true },
    { key: "other", label: "Your own venue", perPerson: 1000, eventFee: 2000, overnightAllowed: false, archeryAllowed: true, soundSystemAllowed: true, shortFormatOnly: true, lockOnPayment: false },
  ],
  minGroupSize: 15,
  parallelCircuitsAbove: 120,
  overnightNoticeDays: 28,
};

const tbWholeNumber = (value: unknown, fallback: number, min = 0): number => {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n >= min ? Math.round(n) : fallback;
};

/** Saved editor values, tolerating missing or mistyped entries; unknown venues are ignored. */
export const normalizeTbPricing = (raw: unknown): TeamBuildingPricing => {
  const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const savedVenues = Array.isArray(source.venues) ? (source.venues as Array<Record<string, unknown>>) : [];
  const venues = DEFAULT_TB_PRICING.venues.map((base) => {
    const saved = savedVenues.find((v) => v && v.key === base.key) || {};
    const bool = (key: keyof TeamBuildingVenueRate) => (typeof saved[key] === "boolean" ? (saved[key] as boolean) : (base[key] as boolean));
    const quoted = saved.perPerson === null || saved.perPerson === "" || (saved.perPerson === undefined && base.perPerson === null);
    return {
      key: base.key,
      label: typeof saved.label === "string" && saved.label.trim() ? saved.label.trim().slice(0, 80) : base.label,
      perPerson: quoted ? null : tbWholeNumber(saved.perPerson, base.perPerson ?? 0, 1),
      eventFee: tbWholeNumber(saved.eventFee, base.eventFee),
      overnightAllowed: bool("overnightAllowed"),
      archeryAllowed: bool("archeryAllowed"),
      soundSystemAllowed: bool("soundSystemAllowed"),
      shortFormatOnly: bool("shortFormatOnly"),
      lockOnPayment: bool("lockOnPayment"),
    };
  });
  return {
    venues,
    minGroupSize: tbWholeNumber(source.minGroupSize, DEFAULT_TB_PRICING.minGroupSize, 1),
    parallelCircuitsAbove: tbWholeNumber(source.parallelCircuitsAbove, DEFAULT_TB_PRICING.parallelCircuitsAbove, 1),
    overnightNoticeDays: tbWholeNumber(source.overnightNoticeDays, DEFAULT_TB_PRICING.overnightNoticeDays),
  };
};

export const tbVenue = (pricing: TeamBuildingPricing, venue: unknown): TeamBuildingVenueRate | null =>
  pricing.venues.find((v) => v.key === venue) || null;

export interface TeamBuildingBookingInput {
  venue?: unknown;
  format?: unknown;
  groupSize?: unknown;
  extras?: unknown;
  decor?: unknown;
  catering?: unknown;
}

export interface TeamBuildingEstimate {
  perPerson: number | null;
  eventFee: number;
  groupSize: number | null;
  /** The part that can be worked out now; null when nothing can. */
  calculatedTotal: number | null;
  /** True only when the calculated total is the whole price. */
  payable: boolean;
  /** What our team still has to quote, in plain words. */
  quoted: string[];
}

const TB_EXTRA_LABELS: Record<string, string> = {
  archery: "Archery",
  "add-on-activities": "Add-on activities",
  speaker: "Themed talk or speaker session",
  "conference-room": "Conference room and seating",
  "sound-system": "Sound and technical",
  transport: "Transport",
  accommodation: "Accommodation and night cover",
};

export const tbExtraLabel = (id: string): string => TB_EXTRA_LABELS[id] || id;

/** Group size x venue rate + event fee; anything else is listed as quoted and blocks paying in full. */
export const estimateTeamBuilding = (input: TeamBuildingBookingInput, pricing: TeamBuildingPricing): TeamBuildingEstimate => {
  const venue = tbVenue(pricing, input.venue);
  const size = tbWholeNumber(input.groupSize, -1, 1);
  const groupSize = size >= 1 ? size : null;
  const extras = Array.isArray(input.extras) ? input.extras.filter((e) => typeof e === "string" && TB_QUOTED_EXTRAS.includes(e)) : [];
  const quoted: string[] = [];
  const overnight = input.format === "overnight";
  if (overnight) quoted.push("Overnight programme (venue and tier)");
  if (venue && venue.perPerson === null) quoted.push(`${venue.label} venue rate`);
  extras.forEach((e) => quoted.push(tbExtraLabel(e as string)));
  if (input.decor === true) quoted.push("Décor and branding");
  if (input.catering === true) quoted.push("Meals and catering");

  const priced = !!venue && venue.perPerson !== null && groupSize !== null && !overnight;
  const calculatedTotal = priced ? groupSize! * venue!.perPerson! + venue!.eventFee : null;
  const formatKnown = typeof input.format === "string" && TB_FORMATS.includes(input.format);
  return {
    perPerson: venue ? venue.perPerson : null,
    eventFee: venue ? venue.eventFee : 0,
    groupSize,
    calculatedTotal,
    payable: calculatedTotal !== null && calculatedTotal > 0 && quoted.length === 0 && formatKnown && groupSize! >= pricing.minGroupSize,
    quoted,
  };
};

/** Venue rules that the form enforces and the server re-checks before taking a payment as final. */
export const tbRuleErrors = (
  input: TeamBuildingBookingInput & { programme?: unknown },
  pricing: TeamBuildingPricing,
): { format?: string; extras?: string; groupSize?: string } => {
  const venue = tbVenue(pricing, input.venue);
  const errors: { format?: string; extras?: string; groupSize?: string } = {};
  const extras = Array.isArray(input.extras) ? input.extras : [];
  if (venue) {
    if (input.format === "overnight" && !venue.overnightAllowed) {
      errors.format = venue.shortFormatOnly
        ? "At your own venue we run 2–3 hour programmes only"
        : `Overnight programmes never run at ${venue.label}, which is licensed for day use only`;
    } else if (venue.shortFormatOnly && input.format && input.format !== "2-3-hours") {
      errors.format = "At your own venue we run 2–3 hour programmes only";
    }
    if (extras.includes("archery") && !venue.archeryAllowed) errors.extras = `Archery is not available at ${venue.label}`;
    else if (extras.includes("sound-system") && !venue.soundSystemAllowed) errors.extras = `Sound systems are not allowed at ${venue.label}`;
  }
  if (!errors.format && input.programme === "pundamilia" && input.format && input.format !== "overnight") {
    errors.format = "Pundamilia is the overnight programme: choose the Overnight format";
  }
  const size = tbWholeNumber(input.groupSize, -1, 0);
  if (size < 0) errors.groupSize = "Enter the group size as a whole number";
  else if (size < pricing.minGroupSize) errors.groupSize = `Team building is for groups of ${pricing.minGroupSize} or more`;
  return errors;
};

/** A paid booking locks the venue for the day unless the venue is set not to (client venues by default). */
export const tbShouldLock = (pricing: TeamBuildingPricing, venue: unknown): boolean => !!tbVenue(pricing, venue)?.lockOnPayment;

/** Earliest bookable day (YYYY-MM-DD) for a format, counted from today's date key. */
export const tbEarliestDate = (todayKey: string, format: unknown, pricing: TeamBuildingPricing): string => {
  if (format !== "overnight" || pricing.overnightNoticeDays <= 0) return todayKey;
  const [y, m, d] = todayKey.split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d + pricing.overnightNoticeDays));
  return day.toISOString().slice(0, 10);
};
