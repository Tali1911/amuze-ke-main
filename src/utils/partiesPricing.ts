// Birthday party prices and booking rules shared by the form, the staff screens and the payment
// function. This file must stay self-contained (no imports): `bun run sync:parties` inlines it into
// supabase/functions/parties-payment/index.ts so the server prices bookings the same way.

export interface PartyPackageRate {
  key: string;
  label: string;
  /** Name shown when the birthday child is 16 or older. */
  teenLabel: string;
  description: string;
  /** KES per child for the three group sizes (small, medium, large). */
  rates: number[];
  /** True for the package that is only for children aged 2 and under. */
  toddlerOnly: boolean;
  /** Park entry is part of the price at Karura. */
  parkEntryIncluded: boolean;
}

export interface PartyExtraRate {
  key: string;
  label: string;
  /** KES; null means "on request" and is quoted by the team. */
  price: number | null;
  per: "child" | "party";
  needsArchery: boolean;
  /** True for an extra that brings a sound system, which some venues do not allow. */
  needsSound: boolean;
}

export interface PartyVenueRate {
  key: string;
  label: string;
  /** Most parties on one day at this venue; 0 means no daily limit (times still may not overlap). */
  maxPerDay: number;
  /** When true a paid booking locks its time slot. */
  lockOnPayment: boolean;
  /** When true every booking here is quoted (travel charge, overnight). */
  quoteOnly: boolean;
  quoteReason: string;
  archeryAllowed: boolean;
  soundSystemAllowed: boolean;
  karura: boolean;
  /** True for a forest venue with a gate entry fee (Karura, Ngong). */
  forest: boolean;
}

export interface PartyAgeRules {
  /** Oldest age eligible for the toddler-only package. */
  toddlerMaxAge: number;
  /** First age using teen package names and eligibility. */
  teenMinAge: number;
}

export interface PartiesPricing {
  packages: PartyPackageRate[];
  ageRules: PartyAgeRules;
  /** Largest group in the small and medium tiers; anything above is the large tier. */
  tierLimits: number[];
  extras: PartyExtraRate[];
  venues: PartyVenueRate[];
  /** KES per adult for forest entry; null means adults are not charged online and pay at the gate. */
  adultEntryRate: number | null;
  /** Shown wherever the amount leaves out forest gate fees (adults attending, or a package without entry). */
  gateFeeNote: string;
  /** KES to one US dollar, for the guide price only. */
  usdRate: number;
}

export type PartyAgeBand = "toddler" | "child" | "teen";

export const PARTY_HOME_VENUE = "other";

export const DEFAULT_PARTIES_PRICING: PartiesPricing = {
  ageRules: { toddlerMaxAge: 2, teenMinAge: 16 },
  packages: [
    { key: "little-explorers", label: "Little Explorers", teenLabel: "Little Explorers", description: "For children aged 2 and under", rates: [1200, 1200, 1200], toddlerOnly: true, parkEntryIncluded: true },
    { key: "pick-and-play", label: "Pick & Play", teenLabel: "Pick & Play", description: "Any 2 activities", rates: [1000, 1000, 1000], toddlerOnly: false, parkEntryIncluded: false },
    { key: "amuse-party", label: "Amuse Party", teenLabel: "Adventure Package", description: "Up to 5 activities", rates: [1700, 1500, 1300], toddlerOnly: false, parkEntryIncluded: true },
    { key: "ultimate-celebration", label: "Ultimate Celebration", teenLabel: "Ultimate Adventure", description: "", rates: [2300, 2100, 1900], toddlerOnly: false, parkEntryIncluded: true },
  ],
  tierLimits: [15, 40],
  extras: [
    { key: "pinata", label: "Piñata", price: null, per: "party", needsArchery: false, needsSound: false },
    { key: "clown", label: "Clown", price: null, per: "party", needsArchery: false, needsSound: false },
    { key: "face-painting", label: "Face painting", price: null, per: "child", needsArchery: false, needsSound: false },
    { key: "balloon-art", label: "Balloon art", price: null, per: "child", needsArchery: false, needsSound: false },
    { key: "photo-booth", label: "Photo booth", price: null, per: "party", needsArchery: false, needsSound: false },
    { key: "bouncy-castle", label: "Bouncy castle", price: null, per: "party", needsArchery: false, needsSound: false },
    { key: "dj-sound", label: "DJ & sound system", price: null, per: "party", needsArchery: false, needsSound: true },
    { key: "puppet-show", label: "Puppet show", price: null, per: "party", needsArchery: false, needsSound: false },
    { key: "mascot", label: "Mascot appearance", price: null, per: "party", needsArchery: false, needsSound: false },
    { key: "decor", label: "Birthday cake styling & décor", price: null, per: "party", needsArchery: false, needsSound: false },
    { key: "photography", label: "Photography", price: null, per: "party", needsArchery: false, needsSound: false },
    { key: "party-favours", label: "Party favours", price: null, per: "party", needsArchery: false, needsSound: false },
    { key: "catering", label: "Catering & cupcakes", price: null, per: "party", needsArchery: false, needsSound: false },
    { key: "archery", label: "Archery", price: null, per: "party", needsArchery: true, needsSound: false },
  ],
  venues: [
    { key: "karura-f", label: "Karura Forest Gate F (Sigiria)", maxPerDay: 1, lockOnPayment: true, quoteOnly: false, quoteReason: "", archeryAllowed: false, soundSystemAllowed: false, karura: true, forest: true },
    { key: "ngong", label: "Ngong Road Forest Sanctuary", maxPerDay: 0, lockOnPayment: true, quoteOnly: false, quoteReason: "", archeryAllowed: true, soundSystemAllowed: true, karura: false, forest: true },
    { key: "tigoni", label: "Tigoni", maxPerDay: 0, lockOnPayment: true, quoteOnly: false, quoteReason: "", archeryAllowed: false, soundSystemAllowed: true, karura: false, forest: false },
    { key: "other", label: "At my home or garden", maxPerDay: 0, lockOnPayment: false, quoteOnly: true, quoteReason: "Travel charge to your venue", archeryAllowed: false, soundSystemAllowed: true, karura: false, forest: false },
    { key: "overnight", label: "Overnight camping", maxPerDay: 0, lockOnPayment: false, quoteOnly: true, quoteReason: "Overnight camping programme", archeryAllowed: false, soundSystemAllowed: true, karura: false, forest: false },
  ],
  adultEntryRate: null,
  gateFeeNote: "This payment does not include forest gate fees, which are paid at the gate.",
  usdRate: 130,
};

const partyWhole = (value: unknown, fallback: number, min = 0): number => {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n >= min ? Math.round(n) : fallback;
};

const partyText = (value: unknown, fallback: string, max = 80): string =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : fallback;

const partyAgeValue = (value: unknown, fallback: number): number => {
  if (value === undefined || value === null || value === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

/** Invalid editor settings are rejected, never silently replaced with different eligibility rules. */
export const partyAgeRuleErrors = (raw: unknown): string[] => {
  const rules = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const toddler = Number(rules.toddlerMaxAge);
  const teen = Number(rules.teenMinAge);
  const errors: string[] = [];
  if (!Number.isInteger(toddler) || toddler < 1) errors.push("The oldest Little Explorers age must be a whole number of at least 1.");
  if (!Number.isInteger(teen) || teen > 18) errors.push("The first teen age must be a whole number no greater than 18.");
  if (Number.isInteger(toddler) && Number.isInteger(teen) && teen - toddler < 2) {
    errors.push("Leave at least one age between the Little Explorers and teen bands.");
  }
  return errors;
};

export const partyAgeBandLabel = (band: PartyAgeBand, rawRules?: unknown): string => {
  const rules = (rawRules && typeof rawRules === "object" ? rawRules : DEFAULT_PARTIES_PRICING.ageRules) as PartyAgeRules;
  if (band === "toddler") return `${rules.toddlerMaxAge} and under`;
  if (band === "teen") return `${rules.teenMinAge} and over`;
  return `${rules.toddlerMaxAge + 1} to ${rules.teenMinAge - 1} years`;
};

const partySavedList = (value: unknown): Array<Record<string, unknown>> =>
  Array.isArray(value) ? (value.filter((v) => v && typeof v === "object") as Array<Record<string, unknown>>) : [];

/** Saved editor values, tolerating missing or mistyped entries; unknown packages, extras and venues are ignored. */
export const normalizePartiesPricing = (raw: unknown): PartiesPricing => {
  const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const base = DEFAULT_PARTIES_PRICING;
  const find = (list: unknown, key: string) => partySavedList(list).find((v) => v.key === key) || {};
  const bool = (saved: Record<string, unknown>, key: string, fallback: boolean) =>
    typeof saved[key] === "boolean" ? (saved[key] as boolean) : fallback;
  const packages = base.packages.map((b) => {
    const s = find(source.packages, b.key);
    const savedRates = Array.isArray(s.rates) ? s.rates : [];
    return {
      key: b.key,
      label: partyText(s.label, b.label),
      teenLabel: partyText(s.teenLabel, b.teenLabel),
      description: typeof s.description === "string" ? s.description.trim().slice(0, 200) : b.description,
      rates: b.rates.map((rate, i) => partyWhole(savedRates[i], rate, 1)),
      toddlerOnly: b.toddlerOnly,
      parkEntryIncluded: bool(s, "parkEntryIncluded", b.parkEntryIncluded),
    };
  });
  const extras = base.extras.map((b) => {
    const s = find(source.extras, b.key);
    const onRequest = s.price === null || s.price === "" || (s.price === undefined && b.price === null);
    return {
      key: b.key,
      label: partyText(s.label, b.label),
      price: onRequest ? null : partyWhole(s.price, b.price ?? 0, 1),
      per: s.per === "party" || s.per === "child" ? (s.per as "child" | "party") : b.per,
      needsArchery: b.needsArchery,
      needsSound: b.needsSound,
    };
  });
  const venues = base.venues.map((b) => {
    const s = find(source.venues, b.key);
    return {
      key: b.key,
      label: partyText(s.label, b.label),
      maxPerDay: partyWhole(s.maxPerDay, b.maxPerDay),
      lockOnPayment: bool(s, "lockOnPayment", b.lockOnPayment),
      quoteOnly: b.key === "overnight" ? true : bool(s, "quoteOnly", b.quoteOnly),
      quoteReason: partyText(s.quoteReason, b.quoteReason, 120),
      archeryAllowed: bool(s, "archeryAllowed", b.archeryAllowed),
      soundSystemAllowed: bool(s, "soundSystemAllowed", b.soundSystemAllowed),
      karura: b.karura,
      forest: b.forest,
    };
  });
  const savedLimits = Array.isArray(source.tierLimits) ? source.tierLimits : [];
  const small = partyWhole(savedLimits[0], base.tierLimits[0], 1);
  const medium = Math.max(small + 1, partyWhole(savedLimits[1], base.tierLimits[1], 1));
  const adultUnset = source.adultEntryRate === null || source.adultEntryRate === "" || source.adultEntryRate === undefined;
  const savedAgeRules = (source.ageRules && typeof source.ageRules === "object" ? source.ageRules : {}) as Record<string, unknown>;
  return {
    packages,
    ageRules: {
      toddlerMaxAge: partyAgeValue(savedAgeRules.toddlerMaxAge, base.ageRules.toddlerMaxAge),
      teenMinAge: partyAgeValue(savedAgeRules.teenMinAge, base.ageRules.teenMinAge),
    },
    tierLimits: [small, medium],
    extras,
    venues,
    adultEntryRate: adultUnset ? base.adultEntryRate : partyWhole(source.adultEntryRate, 0, 1) || null,
    gateFeeNote: partyText(source.gateFeeNote, base.gateFeeNote, 240),
    usdRate: partyWhole(source.usdRate, base.usdRate, 1),
  };
};

export const partyVenue = (pricing: PartiesPricing, venue: unknown): PartyVenueRate | null =>
  pricing.venues.find((v) => v.key === venue) || null;

export const partyPackage = (pricing: PartiesPricing, key: unknown): PartyPackageRate | null =>
  pricing.packages.find((p) => p.key === key) || null;

export const partyExtra = (pricing: PartiesPricing, key: unknown): PartyExtraRate | null =>
  pricing.extras.find((e) => e.key === key) || null;

export const partyAgeBandFromTurningAge = (turningAge: unknown, rawRules: unknown = DEFAULT_PARTIES_PRICING.ageRules): PartyAgeBand | null => {
  if (partyAgeRuleErrors(rawRules).length) return null;
  const rules = rawRules as PartyAgeRules;
  const text = typeof turningAge === "string" ? turningAge.trim() : turningAge;
  const age = text === "18+" ? 18 : typeof text === "number" || typeof text === "string" ? Number(text) : NaN;
  if (!Number.isInteger(age) || age < 1) return null;
  return age <= rules.toddlerMaxAge ? "toddler" : age >= rules.teenMinAge ? "teen" : "child";
};

/** Legacy bookings derive Age Turning from the birth date and party date, using the configured cut-offs. */
export const partyAgeBand = (dateOfBirth: unknown, eventDate: unknown, rawRules: unknown = DEFAULT_PARTIES_PRICING.ageRules): PartyAgeBand | null => {
  const read = (value: unknown) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(typeof value === "string" ? value : "");
    return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
  };
  const born = read(dateOfBirth);
  const on = read(eventDate);
  if (!born || !on) return null;
  let age = on[0] - born[0];
  if (on[1] < born[1] || (on[1] === born[1] && on[2] < born[2])) age -= 1;
  if (age < 0) return null;
  return partyAgeBandFromTurningAge(age, rawRules);
};

/** Little Explorers is only for 2 and under; every other package is for 3 and over. */
export const partyPackagesFor = (pricing: PartiesPricing, band: PartyAgeBand | null): PartyPackageRate[] =>
  band === null ? pricing.packages : pricing.packages.filter((p) => p.toddlerOnly === (band === "toddler"));

export const partyPackageLabel = (pkg: PartyPackageRate, band: PartyAgeBand | null): string =>
  band === "teen" ? pkg.teenLabel : pkg.label;

/** 0, 1 or 2: which group-size rate applies to this many children. */
export const partyTier = (pricing: PartiesPricing, children: number): number =>
  children <= pricing.tierLimits[0] ? 0 : children <= pricing.tierLimits[1] ? 1 : 2;

export interface PartyBookingInput {
  venue?: unknown;
  package?: unknown;
  childrenCount?: unknown;
  adultsBilled?: unknown;
  extras?: unknown;
  ageBand?: PartyAgeBand | null;
  startTime?: unknown;
  endTime?: unknown;
}

export interface PartyLine {
  description: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface PartyEstimate {
  ratePerChild: number | null;
  tier: number | null;
  children: number | null;
  adults: number;
  lines: PartyLine[];
  /** The part that can be worked out now; null when nothing can. */
  calculatedTotal: number | null;
  /** True only when the calculated total is the whole price. */
  payable: boolean;
  /** What our team still has to quote, in plain words. */
  quoted: string[];
  /** Forest entry is part of the price (forest venue and a package that includes it). */
  parkEntryIncluded: boolean;
  /** Some forest gate fees are left out of the amount and paid at the gate. */
  entryAtGate: boolean;
}

const partyExtraKeys = (pricing: PartiesPricing, extras: unknown): string[] =>
  Array.isArray(extras)
    ? Array.from(new Set(extras.filter((e) => typeof e === "string" && !!partyExtra(pricing, e)) as string[]))
    : [];

/**
 * Children x tier rate + fixed-price extras (+ adults when an adult entry rate is set). On-request extras and quoted
 * venues block paying in full; adults without a rate do not: their forest entry is paid at the gate.
 */
export const estimateParty = (input: PartyBookingInput, pricing: PartiesPricing): PartyEstimate => {
  const venue = partyVenue(pricing, input.venue);
  const pkg = partyPackage(pricing, input.package);
  const count = partyWhole(input.childrenCount, -1, 1);
  const children = count >= 1 ? count : null;
  const adults = Math.max(0, partyWhole(input.adultsBilled, 0));
  const band = input.ageBand ?? null;
  const quoted: string[] = [];
  const lines: PartyLine[] = [];
  if (venue && venue.quoteOnly) quoted.push(venue.quoteReason || `${venue.label} booking`);

  const tier = children !== null ? partyTier(pricing, children) : null;
  const ratePerChild = pkg && tier !== null ? pkg.rates[tier] : null;
  if (pkg && children !== null && ratePerChild !== null) {
    lines.push({ description: `${partyPackageLabel(pkg, band)} (per child)`, quantity: children, unit_price: ratePerChild, line_total: children * ratePerChild });
  }
  partyExtraKeys(pricing, input.extras).forEach((key) => {
    const extra = partyExtra(pricing, key)!;
    if (extra.price === null) return void quoted.push(`${extra.label} (on request)`);
    if (children === null) return;
    const quantity = extra.per === "child" ? children : 1;
    lines.push({ description: `${extra.label}${extra.per === "child" ? " (per child)" : ""}`, quantity, unit_price: extra.price, line_total: quantity * extra.price });
  });
  if (adults > 0) {
    if (pricing.adultEntryRate !== null) lines.push({ description: "Adults added to the bill (forest entry)", quantity: adults, unit_price: pricing.adultEntryRate, line_total: adults * pricing.adultEntryRate });
  }

  const forest = !!venue && venue.forest;
  const priced = !!pkg && children !== null;
  const calculatedTotal = priced ? lines.reduce((sum, l) => sum + l.line_total, 0) : null;
  const packageFits = !!pkg && (band === null || pkg.toddlerOnly === (band === "toddler"));
  return {
    ratePerChild,
    tier,
    children,
    adults,
    lines,
    calculatedTotal,
    payable: !!venue && packageFits && calculatedTotal !== null && calculatedTotal > 0 && quoted.length === 0,
    quoted,
    parkEntryIncluded: forest && !!pkg && pkg.parkEntryIncluded,
    entryAtGate: forest && ((!!pkg && !pkg.parkEntryIncluded) || (adults > 0 && pricing.adultEntryRate === null)),
  };
};

/** Minutes after midnight for "HH:MM" or "HH:MM:SS"; null when the text is not a time. */
export const partyMinutes = (value: unknown): number | null => {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(typeof value === "string" ? value.trim() : "");
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

export interface PartySlot {
  start: unknown;
  end: unknown;
}

/** Two parties clash when one starts before the other has ended; back-to-back times do not clash. */
export const partySlotsOverlap = (a: PartySlot, b: PartySlot): boolean => {
  const [aStart, aEnd, bStart, bEnd] = [partyMinutes(a.start), partyMinutes(a.end), partyMinutes(b.start), partyMinutes(b.end)];
  if (aStart === null || aEnd === null || bStart === null || bEnd === null) return false;
  return aStart < bEnd && bStart < aEnd;
};

/** Whether a day at a venue can take another party: the daily limit first, then the time overlap. */
export const partySlotAvailability = (taken: PartySlot[], maxPerDay: number, wanted?: PartySlot) => {
  const dayFull = maxPerDay > 0 && taken.length >= maxPerDay;
  const overlaps = !!wanted && taken.some((slot) => partySlotsOverlap(slot, wanted));
  return { dayFull, overlaps, available: !dayFull && !overlaps };
};

/** Rules the form enforces and the server re-checks before taking a payment as final. */
export const partyRuleErrors = (
  input: PartyBookingInput,
  pricing: PartiesPricing,
): { package?: string; extras?: string; childrenCount?: string; adultsBilled?: string; time?: string } => {
  const errors: { package?: string; extras?: string; childrenCount?: string; adultsBilled?: string; time?: string } = {};
  const venue = partyVenue(pricing, input.venue);
  const pkg = partyPackage(pricing, input.package);
  const band = input.ageBand ?? null;
  if (pkg && band !== null && pkg.toddlerOnly !== (band === "toddler")) {
    errors.package = pkg.toddlerOnly
      ? `${pkg.label} is only for children aged ${pricing.ageRules.toddlerMaxAge} and under`
      : `For a child aged ${pricing.ageRules.toddlerMaxAge} and under, choose ${pricing.packages.find((p) => p.toddlerOnly)?.label || "the toddler package"}`;
  }
  const needsArchery = partyExtraKeys(pricing, input.extras).some((key) => partyExtra(pricing, key)!.needsArchery);
  if (venue && needsArchery && !venue.archeryAllowed) errors.extras = `Archery is not available at ${venue.label}`;
  else if (venue && !venue.soundSystemAllowed && partyExtraKeys(pricing, input.extras).some((key) => partyExtra(pricing, key)!.needsSound))
    errors.extras = `Sound systems are not allowed at ${venue.label}`;
  if (partyWhole(input.childrenCount, -1, 1) < 1) errors.childrenCount = "Enter the number of children as a whole number, at least 1";
  const adultsText = input.adultsBilled === undefined || input.adultsBilled === null || input.adultsBilled === "" ? 0 : input.adultsBilled;
  if (partyWhole(adultsText, -1) < 0) errors.adultsBilled = "Enter the number of adults as a whole number (leave empty if none)";
  const start = partyMinutes(input.startTime);
  const end = partyMinutes(input.endTime);
  if (start === null || end === null) errors.time = "Enter the start and end time";
  else if (start >= end) errors.time = "The end time must be after the start time";
  return errors;
};

/** A paid booking locks its time slot unless the venue is set not to (home parties and overnights by default). */
export const partyShouldLock = (pricing: PartiesPricing, venue: unknown): boolean => !!partyVenue(pricing, venue)?.lockOnPayment;

/** Whole US dollars for the guide price. */
export const partyUsd = (amountKes: number, pricing: PartiesPricing): number => Math.round(amountKes / pricing.usdRate);
