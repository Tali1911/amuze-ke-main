// Team Building prices and booking rules shared by the form, the staff screens and the payment
// function. This file must stay self-contained (no imports): `bun run sync:team-building` inlines it
// into supabase/functions/team-building-payment/index.ts so the server prices bookings the same way.

export interface TeamBuildingVenueRate {
  key: string;
  label: string;
  /** When true the venue is always quoted, whatever the package. */
  quoted: boolean;
  /** KES added per person on top of the package rate (Karura Gate A). */
  extraPerPerson: number;
  /** One-off KES fee per event. */
  eventFee: number;
  overnightAllowed: boolean;
  archeryAllowed: boolean;
  soundSystemAllowed: boolean;
  /** When true only the 2-3 hour package (Team Starter) is offered (client venues). */
  shortFormatOnly: boolean;
  /** When true a paid booking locks the venue for that date. */
  lockOnPayment: boolean;
}

export interface TeamBuildingPackage {
  key: string;
  label: string;
  /** Shown in the rates table, e.g. "Up to 5 activities". */
  activities: string;
  /** Shown in the rates table, e.g. "Half day". */
  duration: string;
  /** KES per person for the small, medium and large group bands. */
  rates: number[];
  /** Formats the package runs as. */
  formats: string[];
  /** Forest entry is part of the rate; when false it is paid separately at the gate. */
  includesEntry: boolean;
  /** One add-on activity is part of the rate and must be chosen. */
  includesAddOn: boolean;
}

export interface TeamBuildingPricing {
  venues: TeamBuildingVenueRate[];
  packages: TeamBuildingPackage[];
  /** Largest group in the small and medium bands; anything above is the large band. */
  tierLimits: number[];
  minGroupSize: number;
  parallelCircuitsAbove: number;
  overnightNoticeDays: number;
}

export const TB_OWN_VENUE = "other";
export const TB_FORMATS = ["2-3-hours", "half-day", "full-day", "overnight"];
export const TB_INCLUDED_ADDONS = ["archery", "painting", "mountain-biking"];
export const TB_QUOTED_EXTRAS = ["archery", "add-on-activities", "speaker", "conference-room", "sound-system", "transport", "accommodation"];

export const DEFAULT_TB_PRICING: TeamBuildingPricing = {
  venues: [
    { key: "karura-gate-f", label: "Karura Forest Gate F", quoted: false, extraPerPerson: 0, eventFee: 0, overnightAllowed: false, archeryAllowed: false, soundSystemAllowed: false, shortFormatOnly: false, lockOnPayment: true },
    { key: "karura-gate-a", label: "Karura Forest Gate A", quoted: false, extraPerPerson: 1000, eventFee: 0, overnightAllowed: false, archeryAllowed: false, soundSystemAllowed: true, shortFormatOnly: false, lockOnPayment: true },
    { key: "ngong", label: "Ngong Road Forest Sanctuary", quoted: false, extraPerPerson: 0, eventFee: 0, overnightAllowed: true, archeryAllowed: true, soundSystemAllowed: true, shortFormatOnly: false, lockOnPayment: true },
    { key: "rowallan", label: "Rowallan Camp", quoted: false, extraPerPerson: 0, eventFee: 0, overnightAllowed: true, archeryAllowed: true, soundSystemAllowed: true, shortFormatOnly: false, lockOnPayment: true },
    { key: "bracken-hurst", label: "Bracken Hurst", quoted: true, extraPerPerson: 0, eventFee: 0, overnightAllowed: true, archeryAllowed: true, soundSystemAllowed: true, shortFormatOnly: false, lockOnPayment: true },
    { key: "other", label: "Your own venue", quoted: false, extraPerPerson: 0, eventFee: 2000, overnightAllowed: false, archeryAllowed: true, soundSystemAllowed: true, shortFormatOnly: true, lockOnPayment: false },
  ],
  packages: [
    { key: "starter", label: "Team Starter", activities: "Any 2 · forest entry not included", duration: "2–3 hours", rates: [1000, 1000, 1000], formats: ["2-3-hours"], includesEntry: false, includesAddOn: false },
    { key: "challenge", label: "Team Challenge", activities: "Up to 5 activities", duration: "Half day", rates: [1700, 1500, 1300], formats: ["half-day", "overnight"], includesEntry: true, includesAddOn: false },
    { key: "ultimate", label: "Team Ultimate", activities: "5 activities + 1 add-on", duration: "Half to full day", rates: [2300, 2100, 1900], formats: ["half-day", "full-day", "overnight"], includesEntry: true, includesAddOn: true },
  ],
  tierLimits: [15, 40],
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
    // Pages saved before packages stored a venue price; an empty one meant "always quoted".
    const quoted = typeof saved.quoted === "boolean" ? saved.quoted : saved.perPerson === null || saved.perPerson === "" ? true : base.quoted;
    return {
      key: base.key,
      label: typeof saved.label === "string" && saved.label.trim() ? saved.label.trim().slice(0, 80) : base.label,
      quoted,
      extraPerPerson: tbWholeNumber(saved.extraPerPerson, base.extraPerPerson),
      eventFee: tbWholeNumber(saved.eventFee, base.eventFee),
      overnightAllowed: bool("overnightAllowed"),
      archeryAllowed: bool("archeryAllowed"),
      soundSystemAllowed: bool("soundSystemAllowed"),
      shortFormatOnly: bool("shortFormatOnly"),
      lockOnPayment: bool("lockOnPayment"),
    };
  });
  const savedPackages = Array.isArray(source.packages) ? (source.packages as Array<Record<string, unknown>>) : [];
  const words = (value: unknown, fallback: string, max: number) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : fallback);
  const packages = DEFAULT_TB_PRICING.packages.map((base) => {
    const saved = savedPackages.find((p) => p && p.key === base.key) || {};
    const savedRates = Array.isArray(saved.rates) ? saved.rates : [];
    return {
      ...base,
      label: words(saved.label, base.label, 60),
      activities: words(saved.activities, base.activities, 120),
      duration: words(saved.duration, base.duration, 60),
      rates: base.rates.map((rate, i) => tbWholeNumber(savedRates[i], rate, 1)),
      formats: [...base.formats],
    };
  });
  const savedLimits = Array.isArray(source.tierLimits) ? source.tierLimits : [];
  const small = tbWholeNumber(savedLimits[0], DEFAULT_TB_PRICING.tierLimits[0], 1);
  const medium = Math.max(small + 1, tbWholeNumber(savedLimits[1], DEFAULT_TB_PRICING.tierLimits[1], 1));
  return {
    venues,
    packages,
    tierLimits: [small, medium],
    minGroupSize: tbWholeNumber(source.minGroupSize, DEFAULT_TB_PRICING.minGroupSize, 1),
    parallelCircuitsAbove: tbWholeNumber(source.parallelCircuitsAbove, DEFAULT_TB_PRICING.parallelCircuitsAbove, 1),
    overnightNoticeDays: tbWholeNumber(source.overnightNoticeDays, DEFAULT_TB_PRICING.overnightNoticeDays),
  };
};

export const tbVenue = (pricing: TeamBuildingPricing, venue: unknown): TeamBuildingVenueRate | null =>
  pricing.venues.find((v) => v.key === venue) || null;

export const tbPackage = (pricing: TeamBuildingPricing, key: unknown): TeamBuildingPackage | null =>
  pricing.packages.find((p) => p.key === key) || null;

/** 0, 1 or 2: the group-size band that sets the per-person rate. */
export const tbTier = (pricing: TeamBuildingPricing, groupSize: number): number =>
  groupSize <= pricing.tierLimits[0] ? 0 : groupSize <= pricing.tierLimits[1] ? 1 : 2;

export const tbTierLabel = (pricing: TeamBuildingPricing, tier: number): string =>
  tier === 0 ? `Up to ${pricing.tierLimits[0]}` : tier === 1 ? `${pricing.tierLimits[0] + 1} – ${pricing.tierLimits[1]}` : `${pricing.tierLimits[1] + 1}+`;

/** Client venues take only the 2-3 hour package. */
export const tbPackageAllowedAt = (pkg: TeamBuildingPackage, venue: TeamBuildingVenueRate | null): boolean =>
  !venue || !venue.shortFormatOnly || pkg.formats.every((f) => f === "2-3-hours");

export interface TeamBuildingBookingInput {
  venue?: unknown;
  package?: unknown;
  includedAddOn?: unknown;
  format?: unknown;
  groupSize?: unknown;
  extras?: unknown;
  decor?: unknown;
  catering?: unknown;
}

export interface TeamBuildingEstimate {
  packageKey: string | null;
  packageLabel: string | null;
  /** Group-size band (0, 1, 2) and its label, e.g. "41+". */
  tier: number | null;
  tierLabel: string | null;
  /** The package rate for the band, before any venue extra. */
  packageRate: number | null;
  extraPerPerson: number;
  /** Package rate plus the venue extra. */
  perPerson: number | null;
  /** True when forest entry is not part of the rate and is paid at the gate. */
  entryAtGate: boolean;
  eventFee: number;
  groupSize: number | null;
  /** The part that can be worked out now; null when nothing can. */
  calculatedTotal: number | null;
  /** True only when the calculated total is the whole price. */
  payable: boolean;
  /** What our team still has to quote, in plain words. */
  quoted: string[];
}

const TB_ADDON_LABELS: Record<string, string> = {
  archery: "Archery",
  painting: "Canvas or T-shirt painting",
  "mountain-biking": "Mountain biking",
};

export const tbAddOnLabel = (id: unknown): string => (typeof id === "string" && TB_ADDON_LABELS[id]) || "";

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

/** Group size x (package rate for the size band + venue extra) + event fee; anything else is listed as quoted and blocks paying in full. */
export const estimateTeamBuilding = (input: TeamBuildingBookingInput, pricing: TeamBuildingPricing): TeamBuildingEstimate => {
  const venue = tbVenue(pricing, input.venue);
  const pkg = tbPackage(pricing, input.package);
  const size = tbWholeNumber(input.groupSize, -1, 1);
  const groupSize = size >= 1 ? size : null;
  const extras = Array.isArray(input.extras) ? input.extras.filter((e) => typeof e === "string" && TB_QUOTED_EXTRAS.includes(e)) : [];
  const quoted: string[] = [];
  const overnight = input.format === "overnight";
  if (overnight) quoted.push("Overnight programme (venue and tier)");
  if (venue && venue.quoted) quoted.push(`${venue.label} venue rate`);
  extras.forEach((e) => quoted.push(tbExtraLabel(e as string)));
  if (input.decor === true) quoted.push("Décor and branding");
  if (input.catering === true) quoted.push("Meals and catering");

  const tier = groupSize !== null ? tbTier(pricing, groupSize) : null;
  const packageRate = pkg && tier !== null ? pkg.rates[tier] : null;
  const extraPerPerson = venue ? venue.extraPerPerson : 0;
  const formatFits = !!pkg && typeof input.format === "string" && pkg.formats.includes(input.format);
  const priced = !!venue && !venue.quoted && !!pkg && tbPackageAllowedAt(pkg, venue) && packageRate !== null && formatFits && !overnight;
  const perPerson = packageRate !== null && venue && !venue.quoted ? packageRate + extraPerPerson : null;
  const calculatedTotal = priced ? groupSize! * perPerson! + venue!.eventFee : null;
  return {
    packageKey: pkg ? pkg.key : null,
    packageLabel: pkg ? pkg.label : null,
    tier,
    tierLabel: tier !== null ? tbTierLabel(pricing, tier) : null,
    packageRate,
    extraPerPerson,
    perPerson,
    entryAtGate: !!pkg && !pkg.includesEntry && !!venue && !venue.shortFormatOnly,
    eventFee: venue ? venue.eventFee : 0,
    groupSize,
    calculatedTotal,
    payable: calculatedTotal !== null && calculatedTotal > 0 && quoted.length === 0 && groupSize! >= pricing.minGroupSize,
    quoted,
  };
};

/** Venue rules that the form enforces and the server re-checks before taking a payment as final. */
export const tbRuleErrors = (
  input: TeamBuildingBookingInput & { programme?: unknown },
  pricing: TeamBuildingPricing,
): { format?: string; extras?: string; groupSize?: string; package?: string; includedAddOn?: string } => {
  const venue = tbVenue(pricing, input.venue);
  const pkg = tbPackage(pricing, input.package);
  const errors: { format?: string; extras?: string; groupSize?: string; package?: string; includedAddOn?: string } = {};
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
  if (!pkg) errors.package = "Please select a package";
  else if (!tbPackageAllowedAt(pkg, venue)) {
    const allowed = pricing.packages.filter((p) => tbPackageAllowedAt(p, venue)).map((p) => p.label).join(" or ");
    errors.package = `At your own venue we run ${allowed || "the 2–3 hour package"} only`;
  } else {
    if (!errors.format && typeof input.format === "string" && input.format && !pkg.formats.includes(input.format)) {
      errors.format = `${pkg.label} runs as: ${pkg.duration}. Choose another format or package`;
    }
    if (pkg.includesAddOn) {
      if (typeof input.includedAddOn !== "string" || !TB_INCLUDED_ADDONS.includes(input.includedAddOn)) {
        errors.includedAddOn = `Choose the add-on included in ${pkg.label}`;
      } else if (input.includedAddOn === "archery" && venue && !venue.archeryAllowed) {
        errors.includedAddOn = `Archery is not available at ${venue.label}`;
      }
    }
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
