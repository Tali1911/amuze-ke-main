// Birthday party "Pay in full": the only place a party booking becomes paid.
// Called by the booking form after Paystack reports success, and by paystack-webhook, with
// { reference, registrationId }. It verifies the transaction with Paystack, re-prices the booking
// from the saved editor rates, then marks it paid, locks the time slot, creates the invoice and
// sends the confirmation email. Safe to call more than once for the same payment.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0'

// BEGIN GENERATED PARTIES PRICING — run bun run sync:parties; do not edit this block.
const { normalizePartiesPricing, estimateParty, partyRuleErrors, partyShouldLock, partyAgeBand, partyAgeBandFromTurningAge, partyAgeRuleErrors }: Record<string, any> = (() => {
// Birthday party prices and booking rules shared by the form, the staff screens and the payment
// function. This file must stay self-contained (no imports): `bun run sync:parties` inlines it into
// supabase/functions/parties-payment/index.ts so the server prices bookings the same way.
const PARTY_HOME_VENUE = "other";
const DEFAULT_PARTIES_PRICING = {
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
const partyWhole = (value, fallback, min = 0) => {
    const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
    return typeof n === "number" && Number.isFinite(n) && n >= min ? Math.round(n) : fallback;
};
const partyText = (value, fallback, max = 80) => typeof value === "string" && value.trim() ? value.trim().slice(0, max) : fallback;
const partyAgeValue = (value, fallback) => {
    if (value === undefined || value === null || value === "")
        return fallback;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
};
/** Invalid editor settings are rejected, never silently replaced with different eligibility rules. */
const partyAgeRuleErrors = (raw) => {
    const rules = (raw && typeof raw === "object" ? raw : {});
    const toddler = Number(rules.toddlerMaxAge);
    const teen = Number(rules.teenMinAge);
    const errors = [];
    if (!Number.isInteger(toddler) || toddler < 1)
        errors.push("The oldest Little Explorers age must be a whole number of at least 1.");
    if (!Number.isInteger(teen) || teen > 18)
        errors.push("The first teen age must be a whole number no greater than 18.");
    if (Number.isInteger(toddler) && Number.isInteger(teen) && teen - toddler < 2) {
        errors.push("Leave at least one age between the Little Explorers and teen bands.");
    }
    return errors;
};
const partyAgeBandLabel = (band, rawRules) => {
    const rules = (rawRules && typeof rawRules === "object" ? rawRules : DEFAULT_PARTIES_PRICING.ageRules);
    if (band === "toddler")
        return `${rules.toddlerMaxAge} and under`;
    if (band === "teen")
        return `${rules.teenMinAge} and over`;
    return `${rules.toddlerMaxAge + 1} to ${rules.teenMinAge - 1} years`;
};
const partySavedList = (value) => Array.isArray(value) ? value.filter((v) => v && typeof v === "object") : [];
/** Saved editor values, tolerating missing or mistyped entries; unknown packages, extras and venues are ignored. */
const normalizePartiesPricing = (raw) => {
    const source = (raw && typeof raw === "object" ? raw : {});
    const base = DEFAULT_PARTIES_PRICING;
    const find = (list, key) => partySavedList(list).find((v) => v.key === key) || {};
    const bool = (saved, key, fallback) => typeof saved[key] === "boolean" ? saved[key] : fallback;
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
            per: s.per === "party" || s.per === "child" ? s.per : b.per,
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
    const savedAgeRules = (source.ageRules && typeof source.ageRules === "object" ? source.ageRules : {});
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
const partyVenue = (pricing, venue) => pricing.venues.find((v) => v.key === venue) || null;
const partyPackage = (pricing, key) => pricing.packages.find((p) => p.key === key) || null;
const partyExtra = (pricing, key) => pricing.extras.find((e) => e.key === key) || null;
const partyAgeBandFromTurningAge = (turningAge, rawRules = DEFAULT_PARTIES_PRICING.ageRules) => {
    if (partyAgeRuleErrors(rawRules).length)
        return null;
    const rules = rawRules;
    const text = typeof turningAge === "string" ? turningAge.trim() : turningAge;
    const age = text === "18+" ? 18 : typeof text === "number" || typeof text === "string" ? Number(text) : NaN;
    if (!Number.isInteger(age) || age < 1)
        return null;
    return age <= rules.toddlerMaxAge ? "toddler" : age >= rules.teenMinAge ? "teen" : "child";
};
/** Legacy bookings derive Age Turning from the birth date and party date, using the configured cut-offs. */
const partyAgeBand = (dateOfBirth, eventDate, rawRules = DEFAULT_PARTIES_PRICING.ageRules) => {
    const read = (value) => {
        const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(typeof value === "string" ? value : "");
        return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
    };
    const born = read(dateOfBirth);
    const on = read(eventDate);
    if (!born || !on)
        return null;
    let age = on[0] - born[0];
    if (on[1] < born[1] || (on[1] === born[1] && on[2] < born[2]))
        age -= 1;
    if (age < 0)
        return null;
    return partyAgeBandFromTurningAge(age, rawRules);
};
/** Little Explorers is only for 2 and under; every other package is for 3 and over. */
const partyPackagesFor = (pricing, band) => band === null ? pricing.packages : pricing.packages.filter((p) => p.toddlerOnly === (band === "toddler"));
const partyPackageLabel = (pkg, band) => band === "teen" ? pkg.teenLabel : pkg.label;
/** 0, 1 or 2: which group-size rate applies to this many children. */
const partyTier = (pricing, children) => children <= pricing.tierLimits[0] ? 0 : children <= pricing.tierLimits[1] ? 1 : 2;
const partyExtraKeys = (pricing, extras) => Array.isArray(extras)
    ? Array.from(new Set(extras.filter((e) => typeof e === "string" && !!partyExtra(pricing, e))))
    : [];
/**
 * Children x tier rate + fixed-price extras (+ adults when an adult entry rate is set). On-request extras and quoted
 * venues block paying in full; adults without a rate do not: their forest entry is paid at the gate.
 */
const estimateParty = (input, pricing) => {
    const venue = partyVenue(pricing, input.venue);
    const pkg = partyPackage(pricing, input.package);
    const count = partyWhole(input.childrenCount, -1, 1);
    const children = count >= 1 ? count : null;
    const adults = Math.max(0, partyWhole(input.adultsBilled, 0));
    const band = input.ageBand ?? null;
    const quoted = [];
    const lines = [];
    if (venue && venue.quoteOnly)
        quoted.push(venue.quoteReason || `${venue.label} booking`);
    const tier = children !== null ? partyTier(pricing, children) : null;
    const ratePerChild = pkg && tier !== null ? pkg.rates[tier] : null;
    if (pkg && children !== null && ratePerChild !== null) {
        lines.push({ description: `${partyPackageLabel(pkg, band)} (per child)`, quantity: children, unit_price: ratePerChild, line_total: children * ratePerChild });
    }
    partyExtraKeys(pricing, input.extras).forEach((key) => {
        const extra = partyExtra(pricing, key);
        if (extra.price === null)
            return void quoted.push(`${extra.label} (on request)`);
        if (children === null)
            return;
        const quantity = extra.per === "child" ? children : 1;
        lines.push({ description: `${extra.label}${extra.per === "child" ? " (per child)" : ""}`, quantity, unit_price: extra.price, line_total: quantity * extra.price });
    });
    if (adults > 0) {
        if (pricing.adultEntryRate !== null)
            lines.push({ description: "Adults added to the bill (forest entry)", quantity: adults, unit_price: pricing.adultEntryRate, line_total: adults * pricing.adultEntryRate });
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
const partyMinutes = (value) => {
    const match = /^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(typeof value === "string" ? value.trim() : "");
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};
/** Two parties clash when one starts before the other has ended; back-to-back times do not clash. */
const partySlotsOverlap = (a, b) => {
    const [aStart, aEnd, bStart, bEnd] = [partyMinutes(a.start), partyMinutes(a.end), partyMinutes(b.start), partyMinutes(b.end)];
    if (aStart === null || aEnd === null || bStart === null || bEnd === null)
        return false;
    return aStart < bEnd && bStart < aEnd;
};
/** Whether a day at a venue can take another party: the daily limit first, then the time overlap. */
const partySlotAvailability = (taken, maxPerDay, wanted) => {
    const dayFull = maxPerDay > 0 && taken.length >= maxPerDay;
    const overlaps = !!wanted && taken.some((slot) => partySlotsOverlap(slot, wanted));
    return { dayFull, overlaps, available: !dayFull && !overlaps };
};
/** Rules the form enforces and the server re-checks before taking a payment as final. */
const partyRuleErrors = (input, pricing) => {
    const errors = {};
    const venue = partyVenue(pricing, input.venue);
    const pkg = partyPackage(pricing, input.package);
    const band = input.ageBand ?? null;
    if (pkg && band !== null && pkg.toddlerOnly !== (band === "toddler")) {
        errors.package = pkg.toddlerOnly
            ? `${pkg.label} is only for children aged ${pricing.ageRules.toddlerMaxAge} and under`
            : `For a child aged ${pricing.ageRules.toddlerMaxAge} and under, choose ${pricing.packages.find((p) => p.toddlerOnly)?.label || "the toddler package"}`;
    }
    const needsArchery = partyExtraKeys(pricing, input.extras).some((key) => partyExtra(pricing, key).needsArchery);
    if (venue && needsArchery && !venue.archeryAllowed)
        errors.extras = `Archery is not available at ${venue.label}`;
    else if (venue && !venue.soundSystemAllowed && partyExtraKeys(pricing, input.extras).some((key) => partyExtra(pricing, key).needsSound))
        errors.extras = `Sound systems are not allowed at ${venue.label}`;
    if (partyWhole(input.childrenCount, -1, 1) < 1)
        errors.childrenCount = "Enter the number of children as a whole number, at least 1";
    const adultsText = input.adultsBilled === undefined || input.adultsBilled === null || input.adultsBilled === "" ? 0 : input.adultsBilled;
    if (partyWhole(adultsText, -1) < 0)
        errors.adultsBilled = "Enter the number of adults as a whole number (leave empty if none)";
    const start = partyMinutes(input.startTime);
    const end = partyMinutes(input.endTime);
    if (start === null || end === null)
        errors.time = "Enter the start and end time";
    else if (start >= end)
        errors.time = "The end time must be after the start time";
    return errors;
};
/** A paid booking locks its time slot unless the venue is set not to (home parties and overnights by default). */
const partyShouldLock = (pricing, venue) => !!partyVenue(pricing, venue)?.lockOnPayment;
/** Whole US dollars for the guide price. */
const partyUsd = (amountKes, pricing) => Math.round(amountKes / pricing.usdRate);
return { normalizePartiesPricing, estimateParty, partyRuleErrors, partyShouldLock, partyAgeBand, partyAgeBandFromTurningAge, partyAgeRuleErrors };
})();
// END GENERATED PARTIES PRICING

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const REFERENCE = /^[A-Za-z0-9\-_.=]{6,100}$/

const CONFLICT_MESSAGE =
  'Your payment was received, but another party has just secured this time at this venue. ' +
  'Our team will contact you to choose another time or date, or refund you in full.'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders })
  if (req.method !== 'POST') return json({ success: false, error: 'Method not allowed' }, 405)

  try {
    const body = await req.json().catch(() => ({}))
    const reference = String(body?.reference || '').trim()
    const registrationId = String(body?.registrationId || '').trim()
    if (!REFERENCE.test(reference) || !UUID.test(registrationId)) {
      return json({ success: false, error: 'A valid reference and registrationId are required' }, 400)
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const supabase = createClient(supabaseUrl, serviceKey)

    const { data: reg, error: regErr } = await supabase
      .from('parties_registrations')
      .select('*')
      .eq('id', registrationId)
      .maybeSingle()
    if (regErr || !reg) {
      console.error('Party booking not found', registrationId, regErr)
      return json({ success: false, error: 'Booking not found' }, 404)
    }

    const state = (row: any, extra: Record<string, unknown> = {}) => ({
      success: true,
      paid: true,
      conflict: row.date_conflict === true,
      message: row.date_conflict === true ? CONFLICT_MESSAGE : undefined,
      quoteNumber: row.quote_number,
      ...extra,
    })

    if (reg.payment_status === 'paid') return json(state(reg, { alreadyProcessed: true }))
    if (reg.status === 'cancelled') return json({ success: false, error: 'This booking was cancelled. Please contact us.' }, 409)

    const PAYSTACK_SECRET_KEY = Deno.env.get('PAYSTACK_SECRET_KEY') || Deno.env.get('PAYSTACK_SECRET_API')
    if (!PAYSTACK_SECRET_KEY) return json({ success: false, error: 'PAYSTACK_SECRET_KEY not configured' }, 500)

    const verifyRes = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' },
    })
    const verifyJson = await verifyRes.json().catch(() => null)
    if (!verifyRes.ok || !verifyJson?.status || verifyJson?.data?.status !== 'success') {
      console.error('Paystack verify failed', reference, verifyJson?.message)
      return json({ success: false, error: verifyJson?.message || 'Payment verification failed' }, 400)
    }

    const tx = verifyJson.data
    if (String(tx.currency || '').toUpperCase() !== 'KES') return json({ success: false, error: 'Unsupported payment currency' }, 400)

    let meta: any = tx.metadata
    if (typeof meta === 'string') {
      try { meta = JSON.parse(meta) } catch { meta = {} }
    }
    if (String(meta?.registrationId || '').trim() !== registrationId) {
      console.error('Registration mismatch for reference', reference)
      return json({ success: false, error: 'Payment does not belong to this booking' }, 403)
    }

    const { data: otherUse } = await supabase
      .from('payments')
      .select('id')
      .eq('payment_reference', reference)
      .eq('status', 'completed')
      .neq('registration_id', registrationId)
      .limit(1)
    if (otherUse && otherUse.length > 0) return json({ success: false, error: 'Payment reference already used' }, 409)

    // Price the booking from the saved rates, never from what the browser sent.
    const { data: page } = await supabase
      .from('content_items')
      .select('metadata')
      .eq('slug', 'parties-page')
      .eq('content_type', 'experience_page')
      .maybeSingle()
    const pricing = normalizePartiesPricing((page as any)?.metadata?.pageConfig?.pricing)
    const firstChild = Array.isArray(reg.children) ? reg.children[0] : null
    const booking = {
      venue: reg.location,
      package: reg.package,
      childrenCount: reg.children_count,
      adultsBilled: reg.adults_billed,
      extras: reg.extras,
      ageBand: firstChild?.ageTurning !== undefined && firstChild?.ageTurning !== null && firstChild?.ageTurning !== ''
        ? partyAgeBandFromTurningAge(firstChild.ageTurning, pricing.ageRules)
        : partyAgeBand(String(firstChild?.dateOfBirth ?? '').slice(0, 10), String(reg.event_date ?? '').slice(0, 10), pricing.ageRules),
      startTime: String(reg.start_time ?? '').slice(0, 5),
      endTime: String(reg.end_time ?? '').slice(0, 5),
    }
    const estimate = estimateParty(booking, pricing)
    const ruleErrors = [...partyAgeRuleErrors(pricing.ageRules), ...Object.values(partyRuleErrors(booking, pricing)).filter(Boolean)]
    if (!booking.ageBand) ruleErrors.push('A valid Age Turning is required')

    const paidKES = Math.round((Number(tx.amount) || 0) / 100)
    const channel = String(tx.channel || '').toLowerCase()
    const paymentMethod = channel === 'mobile_money' ? 'mpesa' : 'card'
    const customer = reg.parent_name || reg.email

    // The money arrived: record it once, whatever happens next.
    try {
      const { data: existing } = await supabase
        .from('payments')
        .select('id')
        .eq('payment_reference', reference)
        .eq('registration_id', registrationId)
        .maybeSingle()
      if (!existing) {
        const { error: insErr } = await supabase.from('payments').insert({
          registration_id: registrationId,
          registration_type: 'parties',
          source: 'parties_registration',
          customer_name: customer,
          program_name: 'Birthday Party',
          amount: paidKES,
          payment_method: paymentMethod,
          payment_reference: reference,
          payment_date: new Date().toISOString().slice(0, 10),
          status: 'completed',
          notes: `Paystack ${channel || 'online'} payment for ${reg.quote_number || 'party booking'}`,
        })
        if (insErr) console.error('Payments insert failed:', insErr)
      }
    } catch (e) {
      console.error('Payments insert failed:', e)
    }

    const appendNote = async (note: string) => {
      const stamped = `[${new Date().toISOString().slice(0, 16).replace('T', ' ')}] ${note}`
      const { data: current } = await supabase.from('parties_registrations').select('admin_notes').eq('id', registrationId).maybeSingle()
      await supabase
        .from('parties_registrations')
        .update({ admin_notes: [current?.admin_notes, stamped].filter(Boolean).join('\n'), updated_at: new Date().toISOString() })
        .eq('id', registrationId)
    }

    if (!estimate.payable || ruleErrors.length > 0 || paidKES < (estimate.calculatedTotal ?? Infinity)) {
      const reason = !estimate.payable || ruleErrors.length > 0
        ? 'this booking needs a quotation from our team'
        : `the full amount is KES ${estimate.calculatedTotal!.toLocaleString()}`
      await appendNote(`Online payment of KES ${paidKES.toLocaleString()} received (ref ${reference}) but the booking was not confirmed: ${reason}.`)
      return json({
        success: false,
        paymentRecorded: true,
        error: `We received KES ${paidKES.toLocaleString()}, but ${reason}. Your booking is saved and our team will contact you. Reference: ${reference}`,
      })
    }

    // Only one caller wins this update, so the lock, invoice and email below happen once.
    const { data: marked, error: markErr } = await supabase
      .from('parties_registrations')
      .update({
        status: 'paid',
        payment_status: 'paid',
        paystack_reference: reference,
        paid_at: new Date().toISOString(),
        estimated_total: estimate.calculatedTotal,
        updated_at: new Date().toISOString(),
      })
      .eq('id', registrationId)
      .neq('payment_status', 'paid')
      .select('id')
    if (markErr) throw markErr
    if (!marked || marked.length === 0) {
      const { data: latest } = await supabase.from('parties_registrations').select('*').eq('id', registrationId).maybeSingle()
      return json(state(latest || reg, { alreadyProcessed: true }))
    }

    // Lock the time slot. The database rejects an overlapping party or a day that is already full.
    let locked = false
    let conflict = false
    if (partyShouldLock(pricing, reg.location)) {
      const { error: lockErr } = await supabase.from('team_building_locked_dates').insert({
        program: 'parties',
        event_date: reg.event_date,
        venue: reg.location,
        start_time: reg.start_time,
        end_time: reg.end_time,
        status: 'locked',
        source: 'paid',
        party_registration_id: registrationId,
        note: `Paid party ${reg.quote_number || ''} — ${customer}`.trim(),
      })
      if (!lockErr) {
        locked = true
      } else if ((lockErr as any).code === '23505') {
        conflict = true
        await supabase.from('parties_registrations').update({ date_conflict: true }).eq('id', registrationId)
        await appendNote(`SLOT CONFLICT: paid KES ${paidKES.toLocaleString()} (ref ${reference}) but ${reg.event_date} ${booking.startTime}-${booking.endTime} at this venue was already taken. Offer another time or refund.`)
      } else {
        console.error('Lock insert failed:', lockErr)
        await appendNote(`Paid (ref ${reference}) but the time slot could not be locked automatically: lock it by hand.`)
      }
    }

    // Invoice (once per booking).
    let invoiceNumber: string | null = null
    try {
      const { data: existingInvoice } = await supabase
        .from('invoices')
        .select('id, invoice_number')
        .eq('registration_id', registrationId)
        .eq('registration_type', 'parties')
        .limit(1)
      if (existingInvoice && existingInvoice.length > 0) {
        invoiceNumber = existingInvoice[0].invoice_number
      } else {
        const { data: numData } = await supabase.rpc('generate_invoice_number')
        invoiceNumber = (numData as string) || `INV-${new Date().getFullYear()}-${Date.now().toString().slice(-8)}`
        const total = estimate.calculatedTotal!
        const label = `Birthday party, ${reg.venue || reg.location}, ${reg.event_date}`
        const items = estimate.lines.map((line: any, i: number) => ({
          description: i === 0 ? `${label}: ${line.description}` : line.description,
          quantity: line.quantity,
          unit_price: line.unit_price,
          discount_percent: 0,
          discount_amount: 0,
          line_total: line.line_total,
        }))
        const { data: invoice, error: invErr } = await supabase
          .from('invoices')
          .insert({
            invoice_number: invoiceNumber,
            customer_name: customer,
            customer_email: reg.email,
            program_name: 'Birthday Party',
            subtotal: total,
            discount_percent: 0,
            discount_amount: 0,
            amount: total,
            tax_amount: 0,
            total_amount: total,
            due_date: new Date().toISOString().slice(0, 10),
            status: 'paid',
            payment_terms: 'Paid in full online',
            notes: `Paystack reference ${reference}${reg.quote_number ? ` · quotation ${reg.quote_number}` : ''}${estimate.entryAtGate ? ` · ${pricing.gateFeeNote}` : ''}`,
            registration_id: registrationId,
            registration_type: 'parties',
          })
          .select('id')
          .single()
        if (invErr) throw invErr
        const { error: itemsErr } = await supabase.from('invoice_items').insert(items.map((i: any) => ({ ...i, invoice_id: invoice.id })))
        if (itemsErr) console.error('Invoice items insert failed:', itemsErr)
      }
    } catch (e) {
      invoiceNumber = null
      console.error('Invoice creation failed:', e)
      await appendNote(`Paid (ref ${reference}) but the invoice could not be created automatically.`)
    }

    // Confirmation email with the QR code. It reads the booking itself, so a failure here never undoes the payment.
    let emailSent = false
    try {
      const emailRes = await fetch(`${supabaseUrl}/functions/v1/send-confirmation-email`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: reg.email,
          programType: 'parties',
          registrationDetails: { registrationId, parentName: reg.parent_name, invoiceNumber, gateFeeNote: estimate.entryAtGate ? pricing.gateFeeNote : undefined },
        }),
      })
      emailSent = emailRes.ok
      if (!emailRes.ok) console.error('Confirmation email failed:', emailRes.status, await emailRes.text())
    } catch (e) {
      console.error('Confirmation email failed:', e)
    }

    return json({
      success: true,
      paid: true,
      locked,
      conflict,
      message: conflict ? CONFLICT_MESSAGE : undefined,
      invoiceNumber,
      emailSent,
      quoteNumber: reg.quote_number,
      amountPaid: paidKES,
    })
  } catch (error: any) {
    console.error('parties-payment error:', error)
    return json({ success: false, error: error?.message || 'Unexpected error' }, 500)
  }
})
