// Team Building "Pay in full": the only place a Team Building booking becomes paid.
// Called by the booking form after Paystack reports success, and by paystack-webhook, with
// { reference, registrationId }. It verifies the transaction with Paystack, re-prices the booking
// from the saved editor rates, then marks it paid, locks the venue for the day, creates the invoice
// and sends the confirmation email. Safe to call more than once for the same payment.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0'

// BEGIN GENERATED TEAM BUILDING PRICING — run bun run sync:team-building; do not edit this block.
const { normalizeTbPricing, estimateTeamBuilding, tbRuleErrors, tbShouldLock }: Record<string, any> = (() => {
// Team Building prices and booking rules shared by the form, the staff screens and the payment
// function. This file must stay self-contained (no imports): `bun run sync:team-building` inlines it
// into supabase/functions/team-building-payment/index.ts so the server prices bookings the same way.
const TB_OWN_VENUE = "other";
const TB_FORMATS = ["2-3-hours", "half-day", "full-day", "overnight"];
const TB_INCLUDED_ADDONS = ["archery", "painting", "mountain-biking"];
const TB_QUOTED_EXTRAS = ["archery", "add-on-activities", "speaker", "conference-room", "sound-system", "transport", "accommodation"];
const DEFAULT_TB_PRICING = {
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
const tbWholeNumber = (value, fallback, min = 0) => {
    const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
    return typeof n === "number" && Number.isFinite(n) && n >= min ? Math.round(n) : fallback;
};
/** Saved editor values, tolerating missing or mistyped entries; unknown venues are ignored. */
const normalizeTbPricing = (raw) => {
    const source = (raw && typeof raw === "object" ? raw : {});
    const savedVenues = Array.isArray(source.venues) ? source.venues : [];
    const venues = DEFAULT_TB_PRICING.venues.map((base) => {
        const saved = savedVenues.find((v) => v && v.key === base.key) || {};
        const bool = (key) => (typeof saved[key] === "boolean" ? saved[key] : base[key]);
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
    const savedPackages = Array.isArray(source.packages) ? source.packages : [];
    const words = (value, fallback, max) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : fallback);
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
const tbVenue = (pricing, venue) => pricing.venues.find((v) => v.key === venue) || null;
const tbPackage = (pricing, key) => pricing.packages.find((p) => p.key === key) || null;
/** 0, 1 or 2: the group-size band that sets the per-person rate. */
const tbTier = (pricing, groupSize) => groupSize <= pricing.tierLimits[0] ? 0 : groupSize <= pricing.tierLimits[1] ? 1 : 2;
const tbTierLabel = (pricing, tier) => tier === 0 ? `Up to ${pricing.tierLimits[0]}` : tier === 1 ? `${pricing.tierLimits[0] + 1} – ${pricing.tierLimits[1]}` : `${pricing.tierLimits[1] + 1}+`;
/** Client venues take only the 2-3 hour package. */
const tbPackageAllowedAt = (pkg, venue) => !venue || !venue.shortFormatOnly || pkg.formats.every((f) => f === "2-3-hours");
const TB_ADDON_LABELS = {
    archery: "Archery",
    painting: "Canvas or T-shirt painting",
    "mountain-biking": "Mountain biking",
};
const tbAddOnLabel = (id) => (typeof id === "string" && TB_ADDON_LABELS[id]) || "";
const TB_EXTRA_LABELS = {
    archery: "Archery",
    "add-on-activities": "Add-on activities",
    speaker: "Themed talk or speaker session",
    "conference-room": "Conference room and seating",
    "sound-system": "Sound and technical",
    transport: "Transport",
    accommodation: "Accommodation and night cover",
};
const tbExtraLabel = (id) => TB_EXTRA_LABELS[id] || id;
/** Group size x (package rate for the size band + venue extra) + event fee; anything else is listed as quoted and blocks paying in full. */
const estimateTeamBuilding = (input, pricing) => {
    const venue = tbVenue(pricing, input.venue);
    const pkg = tbPackage(pricing, input.package);
    const size = tbWholeNumber(input.groupSize, -1, 1);
    const groupSize = size >= 1 ? size : null;
    const extras = Array.isArray(input.extras) ? input.extras.filter((e) => typeof e === "string" && TB_QUOTED_EXTRAS.includes(e)) : [];
    const quoted = [];
    const overnight = input.format === "overnight";
    if (overnight)
        quoted.push("Overnight programme (venue and tier)");
    if (venue && venue.quoted)
        quoted.push(`${venue.label} venue rate`);
    extras.forEach((e) => quoted.push(tbExtraLabel(e)));
    if (input.decor === true)
        quoted.push("Décor and branding");
    if (input.catering === true)
        quoted.push("Meals and catering");
    const tier = groupSize !== null ? tbTier(pricing, groupSize) : null;
    const packageRate = pkg && tier !== null ? pkg.rates[tier] : null;
    const extraPerPerson = venue ? venue.extraPerPerson : 0;
    const formatFits = !!pkg && typeof input.format === "string" && pkg.formats.includes(input.format);
    const priced = !!venue && !venue.quoted && !!pkg && tbPackageAllowedAt(pkg, venue) && packageRate !== null && formatFits && !overnight;
    const perPerson = packageRate !== null && venue && !venue.quoted ? packageRate + extraPerPerson : null;
    const calculatedTotal = priced ? groupSize * perPerson + venue.eventFee : null;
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
        payable: calculatedTotal !== null && calculatedTotal > 0 && quoted.length === 0 && groupSize >= pricing.minGroupSize,
        quoted,
    };
};
/** Venue rules that the form enforces and the server re-checks before taking a payment as final. */
const tbRuleErrors = (input, pricing) => {
    const venue = tbVenue(pricing, input.venue);
    const pkg = tbPackage(pricing, input.package);
    const errors = {};
    const extras = Array.isArray(input.extras) ? input.extras : [];
    if (venue) {
        if (input.format === "overnight" && !venue.overnightAllowed) {
            errors.format = venue.shortFormatOnly
                ? "At your own venue we run 2–3 hour programmes only"
                : `Overnight programmes never run at ${venue.label}, which is licensed for day use only`;
        }
        else if (venue.shortFormatOnly && input.format && input.format !== "2-3-hours") {
            errors.format = "At your own venue we run 2–3 hour programmes only";
        }
        if (extras.includes("archery") && !venue.archeryAllowed)
            errors.extras = `Archery is not available at ${venue.label}`;
        else if (extras.includes("sound-system") && !venue.soundSystemAllowed)
            errors.extras = `Sound systems are not allowed at ${venue.label}`;
    }
    if (!pkg)
        errors.package = "Please select a package";
    else if (!tbPackageAllowedAt(pkg, venue)) {
        const allowed = pricing.packages.filter((p) => tbPackageAllowedAt(p, venue)).map((p) => p.label).join(" or ");
        errors.package = `At your own venue we run ${allowed || "the 2–3 hour package"} only`;
    }
    else {
        if (!errors.format && typeof input.format === "string" && input.format && !pkg.formats.includes(input.format)) {
            errors.format = `${pkg.label} runs as: ${pkg.duration}. Choose another format or package`;
        }
        if (pkg.includesAddOn) {
            if (typeof input.includedAddOn !== "string" || !TB_INCLUDED_ADDONS.includes(input.includedAddOn)) {
                errors.includedAddOn = `Choose the add-on included in ${pkg.label}`;
            }
            else if (input.includedAddOn === "archery" && venue && !venue.archeryAllowed) {
                errors.includedAddOn = `Archery is not available at ${venue.label}`;
            }
        }
    }
    if (!errors.format && input.programme === "pundamilia" && input.format && input.format !== "overnight") {
        errors.format = "Pundamilia is the overnight programme: choose the Overnight format";
    }
    const size = tbWholeNumber(input.groupSize, -1, 0);
    if (size < 0)
        errors.groupSize = "Enter the group size as a whole number";
    else if (size < pricing.minGroupSize)
        errors.groupSize = `Team building is for groups of ${pricing.minGroupSize} or more`;
    return errors;
};
/** A paid booking locks the venue for the day unless the venue is set not to (client venues by default). */
const tbShouldLock = (pricing, venue) => !!tbVenue(pricing, venue)?.lockOnPayment;
/** Earliest bookable day (YYYY-MM-DD) for a format, counted from today's date key. */
const tbEarliestDate = (todayKey, format, pricing) => {
    if (format !== "overnight" || pricing.overnightNoticeDays <= 0)
        return todayKey;
    const [y, m, d] = todayKey.split("-").map(Number);
    const day = new Date(Date.UTC(y, m - 1, d + pricing.overnightNoticeDays));
    return day.toISOString().slice(0, 10);
};
return { normalizeTbPricing, estimateTeamBuilding, tbRuleErrors, tbShouldLock };
})();
// END GENERATED TEAM BUILDING PRICING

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
  'Your payment was received, but another group has just secured this date at this venue. ' +
  'Our team will contact you to choose another date or refund you in full.'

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
      .from('team_building_registrations')
      .select('*')
      .eq('id', registrationId)
      .maybeSingle()
    if (regErr || !reg) {
      console.error('Team building booking not found', registrationId, regErr)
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
      .eq('slug', 'team-building-page')
      .eq('content_type', 'experience_page')
      .maybeSingle()
    const pricing = normalizeTbPricing((page as any)?.metadata?.pageConfig?.pricing)
    const booking = {
      venue: reg.location, package: reg.package, includedAddOn: reg.included_addon, format: reg.format, groupSize: reg.group_size, extras: reg.extras,
      decor: reg.decor, catering: reg.catering, programme: reg.programme,
    }
    const estimate = estimateTeamBuilding(booking, pricing)
    const ruleErrors = Object.values(tbRuleErrors(booking, pricing)).filter(Boolean)

    const paidKES = Math.round((Number(tx.amount) || 0) / 100)
    const channel = String(tx.channel || '').toLowerCase()
    const paymentMethod = channel === 'mobile_money' ? 'mpesa' : 'card'
    const customer = reg.organisation || reg.contact_person || reg.email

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
          registration_type: 'team-building',
          source: 'team_building_registration',
          customer_name: customer,
          program_name: 'Team Building',
          amount: paidKES,
          payment_method: paymentMethod,
          payment_reference: reference,
          payment_date: new Date().toISOString().slice(0, 10),
          status: 'completed',
          notes: `Paystack ${channel || 'online'} payment for ${reg.quote_number || 'team building booking'}`,
        })
        if (insErr) console.error('Payments insert failed:', insErr)
      }
    } catch (e) {
      console.error('Payments insert failed:', e)
    }

    const appendNote = async (note: string) => {
      const stamped = `[${new Date().toISOString().slice(0, 16).replace('T', ' ')}] ${note}`
      await supabase
        .from('team_building_registrations')
        .update({ admin_notes: [reg.admin_notes, stamped].filter(Boolean).join('\n'), updated_at: new Date().toISOString() })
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
      .from('team_building_registrations')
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
      const { data: latest } = await supabase.from('team_building_registrations').select('*').eq('id', registrationId).maybeSingle()
      return json(state(latest || reg, { alreadyProcessed: true }))
    }

    // Lock the venue for the day. The unique index on (venue, event_date) rejects a second lock.
    let locked = false
    let conflict = false
    if (tbShouldLock(pricing, reg.location)) {
      const { error: lockErr } = await supabase.from('team_building_locked_dates').insert({
        event_date: reg.event_date,
        venue: reg.location,
        status: 'locked',
        source: 'paid',
        registration_id: registrationId,
        note: `Paid booking ${reg.quote_number || ''} — ${customer}`.trim(),
      })
      if (!lockErr) {
        locked = true
      } else if ((lockErr as any).code === '23505') {
        conflict = true
        await supabase.from('team_building_registrations').update({ date_conflict: true }).eq('id', registrationId)
        await appendNote(`DATE CONFLICT: paid KES ${paidKES.toLocaleString()} (ref ${reference}) but ${reg.event_date} at this venue was already locked. Offer another date or refund.`)
      } else {
        console.error('Lock insert failed:', lockErr)
        await appendNote(`Paid (ref ${reference}) but the date could not be locked automatically: lock it by hand.`)
      }
    }

    // Invoice (once per booking).
    let invoiceNumber: string | null = null
    try {
      const { data: existingInvoice } = await supabase
        .from('invoices')
        .select('id, invoice_number')
        .eq('registration_id', registrationId)
        .eq('registration_type', 'team-building')
        .limit(1)
      if (existingInvoice && existingInvoice.length > 0) {
        invoiceNumber = existingInvoice[0].invoice_number
      } else {
        const { data: numData } = await supabase.rpc('generate_invoice_number')
        invoiceNumber = (numData as string) || `INV-${new Date().getFullYear()}-${Date.now().toString().slice(-8)}`
        const total = estimate.calculatedTotal!
        const label = `Team building, ${estimate.packageLabel}, ${reg.venue || reg.location}, ${reg.event_date}`
        const items = [
          { description: `${label} (per person, ${estimate.tierLabel} group rate)`, quantity: estimate.groupSize, unit_price: estimate.packageRate, discount_percent: 0, discount_amount: 0, line_total: estimate.groupSize! * estimate.packageRate! },
          ...(estimate.extraPerPerson > 0
            ? [{ description: 'Venue extra (per person)', quantity: estimate.groupSize, unit_price: estimate.extraPerPerson, discount_percent: 0, discount_amount: 0, line_total: estimate.groupSize! * estimate.extraPerPerson }]
            : []),
          ...(estimate.eventFee > 0
            ? [{ description: 'Event fee', quantity: 1, unit_price: estimate.eventFee, discount_percent: 0, discount_amount: 0, line_total: estimate.eventFee }]
            : []),
        ]
        const { data: invoice, error: invErr } = await supabase
          .from('invoices')
          .insert({
            invoice_number: invoiceNumber,
            customer_name: customer,
            customer_email: reg.email,
            program_name: 'Team Building',
            subtotal: total,
            discount_percent: 0,
            discount_amount: 0,
            amount: total,
            tax_amount: 0,
            total_amount: total,
            due_date: new Date().toISOString().slice(0, 10),
            status: 'paid',
            payment_terms: 'Paid in full online',
            notes: `Paystack reference ${reference}${reg.quote_number ? ` · quotation ${reg.quote_number}` : ''}`,
            registration_id: registrationId,
            registration_type: 'team-building',
          })
          .select('id')
          .single()
        if (invErr) throw invErr
        const { error: itemsErr } = await supabase.from('invoice_items').insert(items.map((i) => ({ ...i, invoice_id: invoice.id })))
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
          programType: 'team-building',
          registrationDetails: { registrationId, parentName: reg.contact_person, invoiceNumber },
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
    console.error('team-building-payment error:', error)
    return json({ success: false, error: error?.message || 'Unexpected error' }, 500)
  }
})
