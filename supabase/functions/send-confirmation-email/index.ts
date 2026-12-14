// Resend-based confirmation email sender
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import { Resend } from "npm:resend@2.0.0";
import QRCode from "npm:qrcode@1.5.3";
// BEGIN GENERATED PACKING EMAIL — run bun run sync:packing-email; do not edit this block.
const { buildPackingEmail, isPackingCampType, kenyaTodayKey, normalizePackingConfig } = (() => {
// Packing-list email ("What to Pack & Prepare") — pure logic, no Deno or browser APIs.
// Shared by the send-confirmation-email function, the Camp Form editor defaults and the tests,
// so the wording Marketing edits and the email parents receive can never drift apart.
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Seasonal camps that use the Camp Form editor; only these receive the packing email. */
const PACKING_CAMP_TYPES = [
    "easter",
    "summer",
    "end-year",
    "mid-term",
    "mid-term-feb-march",
    "mid-term-may-june",
    "mid-term-october",
    "holiday-camp",
];
const isPackingCampType = (campType) => typeof campType === "string" && PACKING_CAMP_TYPES.includes(campType);
const SEVEN_TO_TEN_ITEMS = [
    "Hydration bag or bottle sling",
    "Extra pair of shoes",
    "Long trousers and long sleeves for bushcraft days",
    "Nature journal and pencil",
];
const BASE_PACKING_CONFIG = {
    enabled: true,
    subject: "Amuse Kenya Camp: What to Pack & Prepare",
    intro: "Here is what to pack so your camper is ready for every booked day. Please label everything.",
    everydayItems: [
        "Full refillable water bottle",
        "Packed snack",
        "Sunscreen and a cap or hat",
        "A change of clothes",
        "Closed shoes with grip (no sandals or school shoes)",
        "A light sweater",
        "A small backpack your child can carry",
        "Insect repellent and a small towel",
    ],
    fullDayItems: ["Packed lunch"],
    medicalReminder: "Prescribed medicines or inhaler, with written instructions",
    ageBands: [
        {
            ageRange: "3-below",
            label: "Ages 2–3",
            karuraGroup: "Neem",
            ngongGroup: "Sunbird",
            items: ["Spare clothes, and nappies or pull-ups if needed", "A comfort item", "Gumboots for mud days"],
            bikeDayItems: ["A balance bike and helmet (not a pedal bike)"],
            ngongItems: [],
        },
        {
            ageRange: "4-6",
            label: "Ages 4–6",
            karuraGroup: "Grevillea",
            ngongGroup: "Narina",
            items: ["Spare clothes", "Rain boots and a rain layer"],
            bikeDayItems: ["Own bike with a working bell, and a helmet"],
            ngongItems: [],
        },
        {
            ageRange: "7-10",
            label: "Ages 7–10",
            karuraGroup: "Croton",
            ngongGroup: "Turako",
            items: [...SEVEN_TO_TEN_ITEMS],
            bikeDayItems: ["Own bike, helmet and bell"],
            ngongItems: [],
        },
        {
            ageRange: "11-15",
            label: "Ages 11–15",
            karuraGroup: "Mighty Oaks",
            ngongGroup: "Crown Eagle",
            items: [...SEVEN_TO_TEN_ITEMS, "Sturdy trail shoes for endurance days"],
            bikeDayItems: ["Own bike, helmet and bell"],
            ngongItems: ["Long sleeves for archery"],
        },
    ],
    bikeDays: { karura: [], ngong: [] },
    horseDays: { karura: [], ngong: [] },
    horseDayItems: ["Long trousers and closed shoes (helmets are provided)"],
    specialDates: [],
    houseRules: [
        "Please avoid nuts in packed food.",
        "No phones, tablets, smartwatches with cameras, toys or valuables. Our team will call you if your child needs you.",
    ],
};
/** Schedule facts that only hold for one camp season; Marketing can change them in the editor. */
const CAMP_PACKING_OVERRIDES = {
    "end-year": {
        bikeDays: { karura: ["Mon", "Tue", "Thu"], ngong: ["Mon", "Fri"] },
        horseDays: { karura: ["Wed", "Fri"], ngong: ["Tue", "Thu"] },
        specialDates: [
            { date: "2026-12-11", item: "Costume or traditional wear" },
            { date: "2026-12-23", item: "Something festive" },
            { date: "2026-12-31", item: "A plain T-shirt for painting" },
        ],
    },
};
const clone = (value) => JSON.parse(JSON.stringify(value));
const defaultPackingConfig = (campType) => clone({ ...BASE_PACKING_CONFIG, ...(campType ? CAMP_PACKING_OVERRIDES[campType] || {} : {}) });
const cleanList = (value, fallback) => Array.isArray(value) ? value.map((v) => String(v ?? "").trim()).filter(Boolean) : fallback;
const cleanText = (value, fallback) => (typeof value === "string" ? value.trim() : fallback);
const cleanWeekdays = (value, fallback) => {
    if (!Array.isArray(value))
        return fallback;
    const picked = value
        .map((v) => WEEKDAYS.find((day) => day.toLowerCase() === String(v ?? "").trim().slice(0, 3).toLowerCase()))
        .filter((day) => Boolean(day));
    return WEEKDAYS.filter((day) => picked.includes(day));
};
/** Merge whatever Marketing saved over the defaults; a missing or malformed part keeps its default. */
const normalizePackingConfig = (saved, campType) => {
    const defaults = defaultPackingConfig(campType);
    if (!saved || typeof saved !== "object")
        return defaults;
    const s = saved;
    const savedBands = Array.isArray(s.ageBands) ? s.ageBands : [];
    const bikeDays = (s.bikeDays || {});
    const horseDays = (s.horseDays || {});
    return {
        enabled: typeof s.enabled === "boolean" ? s.enabled : defaults.enabled,
        subject: cleanText(s.subject, "") || defaults.subject,
        intro: cleanText(s.intro, defaults.intro),
        everydayItems: cleanList(s.everydayItems, defaults.everydayItems),
        fullDayItems: cleanList(s.fullDayItems, defaults.fullDayItems),
        medicalReminder: cleanText(s.medicalReminder, defaults.medicalReminder),
        ageBands: defaults.ageBands.map((band) => {
            const savedBand = savedBands.find((b) => b && b.ageRange === band.ageRange) || {};
            return {
                ageRange: band.ageRange,
                label: cleanText(savedBand.label, "") || band.label,
                karuraGroup: cleanText(savedBand.karuraGroup, band.karuraGroup),
                ngongGroup: cleanText(savedBand.ngongGroup, band.ngongGroup),
                items: cleanList(savedBand.items, band.items),
                bikeDayItems: cleanList(savedBand.bikeDayItems, band.bikeDayItems),
                ngongItems: cleanList(savedBand.ngongItems, band.ngongItems),
            };
        }),
        bikeDays: {
            karura: cleanWeekdays(bikeDays.karura, defaults.bikeDays.karura),
            ngong: cleanWeekdays(bikeDays.ngong, defaults.bikeDays.ngong),
        },
        horseDays: {
            karura: cleanWeekdays(horseDays.karura, defaults.horseDays.karura),
            ngong: cleanWeekdays(horseDays.ngong, defaults.horseDays.ngong),
        },
        horseDayItems: cleanList(s.horseDayItems, defaults.horseDayItems),
        specialDates: Array.isArray(s.specialDates)
            ? s.specialDates
                .map((entry) => ({ date: String(entry?.date ?? "").trim(), item: String(entry?.item ?? "").trim() }))
                .filter((entry) => parseDateKey(entry.date) && entry.item)
            : defaults.specialDates,
        houseRules: cleanList(s.houseRules, defaults.houseRules),
    };
};
/** Date-only strings are read as calendar days (UTC maths), never shifted by a timezone. */
function parseDateKey(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ""));
    if (!match)
        return null;
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
        return null;
    const weekday = WEEKDAYS[date.getUTCDay()];
    return { key: `${match[1]}-${match[2]}-${match[3]}`, weekday, label: `${weekday} ${day} ${MONTHS[month - 1]}` };
}
/** Today's date in Kenya (UTC+3, no daylight saving). */
const kenyaTodayKey = (now = new Date()) => new Date(now.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const NO_MEDICAL_NOTE = /^(no|none|nil|n\/?a|na|nothing|-+|\.+)$/i;
/** What each child needs for the days still ahead of them; children with no upcoming day are left out. */
const buildChildPackingLists = ({ config, location, children, today }) => {
    const venue = String(location ?? "").toLowerCase().includes("ngong") ? "ngong" : "karura";
    const lists = [];
    for (const child of children || []) {
        const sessions = child.selectedSessions || child.sessionTypes || {};
        const seen = new Set();
        const days = (Array.isArray(child.selectedDates) ? child.selectedDates : [])
            .map((raw) => ({ raw, parsed: parseDateKey(raw) }))
            .filter(({ parsed }) => parsed && parsed.key > today && !seen.has(parsed.key) && seen.add(parsed.key))
            .map(({ raw, parsed }) => {
            const session = sessions[raw] ?? sessions[parsed.key];
            return {
                date: parsed.key,
                weekday: parsed.weekday,
                label: parsed.label,
                session: (session === "full" ? "full" : session === "half" ? "half" : ""),
            };
        })
            .sort((a, b) => a.date.localeCompare(b.date));
        if (days.length === 0)
            continue;
        const band = config.ageBands.find((b) => b.ageRange === child.ageRange);
        const hasFullDay = days.some((d) => d.session === "full");
        const bikeDayNames = config.bikeDays[venue];
        const horseDayNames = config.horseDays[venue];
        const bikeDays = days.filter((d) => bikeDayNames.includes(d.weekday)).map((d) => d.label);
        const horseDays = days.filter((d) => horseDayNames.includes(d.weekday)).map((d) => d.label);
        const bikeItems = band?.bikeDayItems || [];
        const note = String(child.specialNeeds ?? "").trim();
        // With no bike weekdays set for the venue we cannot tell which days are bike days, so say "on bike days".
        const genericBikeItems = bikeDayNames.length === 0 ? bikeItems.map((item) => `On bike days: ${item}`) : [];
        lists.push({
            childName: String(child.childName ?? "").trim() || "Your camper",
            group: band ? (venue === "ngong" ? band.ngongGroup : band.karuraGroup) : "",
            bandLabel: band?.label || "",
            days: days.map(({ date, label, session }) => ({ date, label, session })),
            everyday: [...config.everydayItems, ...(hasFullDay ? config.fullDayItems : [])],
            ageItems: [...(band?.items || []), ...(venue === "ngong" ? band?.ngongItems || [] : []), ...genericBikeItems],
            bikeDays: bikeItems.length > 0 ? bikeDays : [],
            bikeItems: bikeDays.length > 0 ? bikeItems : [],
            horseDays: config.horseDayItems.length > 0 ? horseDays : [],
            horseItems: horseDays.length > 0 ? config.horseDayItems : [],
            specialDays: config.specialDates
                .map((entry) => ({ entry, day: days.find((d) => d.date === entry.date) }))
                .filter(({ day }) => day)
                .map(({ entry, day }) => ({ label: day.label, item: entry.item })),
            medicalReminder: note && !NO_MEDICAL_NOTE.test(note) ? config.medicalReminder : "",
        });
    }
    return lists;
};
const listHtml = (items) => `<ul style="padding-left: 20px; margin: 6px 0 12px 0;">${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
const sectionHtml = (title, items) => items.length > 0 ? `<p style="margin: 12px 0 0 0;"><strong>${escapeHtml(title)}</strong></p>${listHtml(items)}` : "";
/** The standalone packing email, or null when it is switched off or no child has a day still to come. */
const buildPackingEmail = (input) => {
    const { config } = input;
    if (!config.enabled)
        return null;
    const lists = buildChildPackingLists(input);
    if (lists.length === 0)
        return null;
    const venueName = String(input.location ?? "").toLowerCase().includes("ngong") ? "Ngong Sanctuary" : "Karura Gate F";
    const childrenHtml = lists
        .map((list) => {
        const heading = list.group ? `${list.childName}: ${list.group} group (${venueName})` : `${list.childName} (${venueName})`;
        const dayLabels = list.days.map((d) => `${d.label}${d.session === "full" ? " (Full Day)" : d.session === "half" ? " (Half Day)" : ""}`);
        return `
        <div style="background-color: #f8f9fa; padding: 15px; border-radius: 8px; margin-bottom: 14px;">
          <h3 style="margin: 0 0 6px 0; color: #2d5016;">${escapeHtml(heading)}</h3>
          <p style="margin: 0; font-size: 14px; color: #555;"><strong>Booked days:</strong> ${escapeHtml(dayLabels.join(", "))}</p>
          ${sectionHtml("Every day", list.everyday)}
          ${sectionHtml(list.bandLabel ? `Also for ${list.bandLabel}` : "Also pack", list.ageItems)}
          ${sectionHtml(`Bike days (${list.bikeDays.join(", ")})`, list.bikeItems)}
          ${sectionHtml(`Horse riding days (${list.horseDays.join(", ")})`, list.horseItems)}
          ${sectionHtml("Special days", list.specialDays.map((d) => `${d.label}: ${d.item}`))}
          ${list.medicalReminder ? `<p style="margin: 12px 0 0 0; padding: 10px; background-color: #fff3cd; border-left: 4px solid #ffc107; border-radius: 4px;"><strong>Medical:</strong> ${escapeHtml(list.medicalReminder)}</p>` : ""}
        </div>`;
    })
        .join("");
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
        </head>
        <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
          <div style="background-color: #2d5016; color: white; padding: 25px; text-align: center; border-radius: 8px 8px 0 0;">
            <h1 style="margin: 0; font-size: 26px;">What to Pack &amp; Prepare</h1>
            ${input.campTitle ? `<p style="margin: 10px 0 0 0; font-size: 14px; opacity: 0.9;">${escapeHtml(input.campTitle)}</p>` : ""}
          </div>
          <div style="background-color: white; padding: 30px; border: 1px solid #ddd; border-top: none; border-radius: 0 0 8px 8px;">
            <p style="font-size: 16px;">Dear <strong>${escapeHtml(input.parentName || "Parent")}</strong>,</p>
            ${config.intro ? `<p>${escapeHtml(config.intro)}</p>` : ""}
            ${childrenHtml}
            ${config.houseRules.length > 0
        ? `<div style="background-color: #e8f5e9; padding: 15px; border-radius: 8px; margin: 20px 0 0 0; border-left: 4px solid #2d5016;">
              <h3 style="margin: 0; color: #2d5016;">Please remember</h3>
              ${listHtml(config.houseRules)}
            </div>`
        : ""}
            <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #ddd;">
              <p style="margin: 0;">Your check-in QR code is in your registration confirmation email.</p>
              <p style="margin: 8px 0 0 0;"><strong>Email:</strong> info@amusekenya.co.ke<br><strong>Phone:</strong> +254 114 705 763</p>
            </div>
          </div>
        </body>
      </html>`;
    return { subject: config.subject, html };
};
return { buildPackingEmail, isPackingCampType, kenyaTodayKey, normalizePackingConfig };
})();
// END GENERATED PACKING EMAIL

// Party and Team Building bookings may name the client's own venue; it is client-typed text, so escape it.
const escapeHtml = (value: unknown) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const DEFAULT_VENUE_TEXT = "Sigiria Karura Forest Gate F entrance (Sigiria coffee house), Nairobi";
const eventVenueText = (details: any) =>
  typeof details?.clientVenue === "string" && details.clientVenue.trim()
    ? `${escapeHtml(details.clientVenue.trim().slice(0, 200))} (your chosen venue, to be confirmed by our team)`
    : DEFAULT_VENUE_TEXT;


const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface ChildDetails {
  childName: string;
  dateOfBirth?: string;
  ageRange?: string;
  selectedDates?: string[];
  selectedSessions?: Record<string, string>;
  sessionTypes?: Record<string, string>; // Fallback
  /** Weekend Tamasha: activity names booked per date. */
  selectedActivities?: Record<string, string[]>;
  price?: number;
  totalPrice?: number; // Fallback
  specialNeeds?: string;
}

const tamashaEscape = (value: unknown): string =>
  String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] as string));

/** Sessions line for a child: Weekend Tamasha lists the booked activities per day. */
const childSessionsText = (child: ChildDetails): string => {
  const activities = child.selectedActivities;
  if (activities && typeof activities === "object" && Object.keys(activities).length > 0) {
    return Object.entries(activities)
      .map(([date, names]) => `${tamashaEscape(date)}: ${(Array.isArray(names) ? names : []).map(tamashaEscape).join(" + ")}`)
      .join(", ");
  }
  const sessionsData = child.selectedSessions || child.sessionTypes;
  return sessionsData && Object.keys(sessionsData).length > 0
    ? Object.entries(sessionsData)
        .map(([date, type]) => `${date}: ${type === "full" ? "Full Day" : "Half Day"}`)
        .join(", ")
    : "Not specified";
};

interface ProgramConfirmationRequest {
  email: string;
  programType: string;
  registrationDetails: {
    parentName?: string;
    campTitle?: string;
    children?: ChildDetails[];
    campType?: string;
    registrationId?: string;
    registrationNumber?: string;
    location?: string;
    emailContent?: {
      karura?: { timing: string; activities: string[]; whatToBring: string[] };
      ngong?: { timing: string; activities: string[]; whatToBring: string[] };
    };
    // Other program-specific fields
    childName?: string;
    schoolName?: string;
    eventDate?: string;
    eventType?: string;
    numberOfGuests?: string;
    message?: string;
  };
  invoiceDetails?: {
    totalAmount: number;
    paymentMethod: string;
    /** Real payment state — never derive from which button the client clicked */
    paymentStatus?: "unpaid" | "partial" | "paid";
    amountPaid?: number;
    paymentReference?: string;
  };

}

const handler = async (req: Request): Promise<Response> => {
  console.log("🚀 send-confirmation-email function started");
  console.log(`📍 Request method: ${req.method}`);

  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 200,
      headers: corsHeaders,
    });
  }

  // NOTE: This endpoint is intentionally public (no JWT required) because it's
  // called after anonymous form submissions. We validate input data instead.
  console.log("📥 Processing confirmation email request (public endpoint)");

  try {
    // Get environment variables
    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    console.log("🔑 Environment check:", {
      hasResendKey: !!resendApiKey,
      hasSupabaseUrl: !!supabaseUrl,
      hasServiceKey: !!supabaseServiceKey,
    });

    if (!resendApiKey) {
      console.error("❌ RESEND_API_KEY not configured");
      throw new Error("Email service not configured");
    }

    if (!supabaseUrl || !supabaseServiceKey) {
      console.error("❌ Supabase credentials not configured");
      throw new Error("Supabase credentials not configured");
    }

    // Parse request body
    const requestBody = await req.text();
    console.log("📦 Raw request body length:", requestBody.length);

    const { email, programType, registrationDetails, invoiceDetails }: ProgramConfirmationRequest =
      JSON.parse(requestBody);
    console.log("📧 Sending confirmation to:", email, "for program:", programType);
    console.log("📋 Registration details:", JSON.stringify(registrationDetails));

    // Initialize Supabase client
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Team Building: read the saved booking, so the payment state, QR code and details in the
    // email come from the database and never from what the browser sent. Before the booking table
    // has the new columns (or when no booking is found) the escaped request details are used and
    // the email is always an unpaid quotation.
    let tbView: any = null;
    if (programType === "team-building") {
      const d: any = registrationDetails || {};
      const regId = String(d.registrationId || "");
      let row: any = null;
      if (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(regId)) {
        const { data } = await supabase.from("team_building_registrations").select("*").eq("id", regId).maybeSingle();
        row = data || null;
      }
      const formats: Record<string, string> = { "2-3-hours": "2–3 hours", "half-day": "Half day", "full-day": "Full day", overnight: "Overnight (1 or 2 nights)" };
      const programmes: Record<string, string> = { nyati: "Nyati · Buffalo", tembo: "Tembo · Elephant", chui: "Chui · Leopard", simba: "Simba · Lion", nyegere: "Nyegere · Honey Badger", twiga: "Twiga · Giraffe", pundamilia: "Pundamilia · Zebra" };
      const packageLabels: Record<string, string> = { starter: "Team Starter", challenge: "Team Challenge", ultimate: "Team Ultimate" };
      const addOnLabels: Record<string, string> = { archery: "Archery", painting: "Canvas or T-shirt painting", "mountain-biking": "Mountain biking" };
      const extraLabels: Record<string, string> = { archery: "Archery", "add-on-activities": "Add-on activities", speaker: "Themed talk or speaker session", "conference-room": "Conference room and seating", "sound-system": "Sound and technical", transport: "Transport", accommodation: "Accommodation and night cover" };
      const hasNewColumns = !!row && row.format != null;
      const src = hasNewColumns
        ? { organisation: row.organisation, contactPerson: row.contact_person, groupSize: row.group_size, format: row.format, pkg: row.package, addOn: row.included_addon, programme: row.programme, venue: row.location === "other" ? row.custom_location : row.venue || row.location, eventDate: row.event_date, extras: row.extras, decor: row.decor, catering: row.catering, teamChange: row.team_change_note, estimate: row.estimated_total, quoteNumber: row.quote_number }
        : { organisation: d.organisation, contactPerson: d.contactPerson, groupSize: d.groupSize ?? d.expectedPeople, format: d.format, pkg: d.package, addOn: d.includedAddOn, programme: d.programme, venue: d.clientVenue || d.location, eventDate: d.eventDate, extras: d.extras, decor: d.decor, catering: d.catering, teamChange: d.teamChangeNote, estimate: d.estimatedTotal, quoteNumber: d.quoteNumber };
      const extras = (Array.isArray(src.extras) ? src.extras : []).filter((e: unknown) => typeof e === "string").slice(0, 12);
      const estimate = src.estimate == null || src.estimate === "" || !Number.isFinite(Number(src.estimate)) ? null : Number(src.estimate);
      const quoted = [
        src.format === "overnight" ? "Overnight programme (venue and tier)" : "",
        estimate === null && src.format !== "overnight" ? "Venue rate" : "",
        ...extras.map((e: string) => extraLabels[e] || e),
        src.decor === true ? "Décor and branding" : "",
        src.catering === true ? "Meals and catering" : "",
      ].filter(Boolean);
      const clip = (v: unknown, max = 200) => escapeHtml(String(v ?? "").trim().slice(0, max));
      const paid = hasNewColumns && row.payment_status === "paid";
      tbView = {
        paid,
        conflict: hasNewColumns && row.date_conflict === true,
        qrCode: paid && typeof row.qr_code === "string" ? row.qr_code : "",
        quoteNumber: clip(src.quoteNumber, 40),
        contactPerson: clip(src.contactPerson, 100),
        estimate,
        quoted: quoted.map((q) => clip(q, 80)),
        reference: paid ? clip(row.paystack_reference, 100) : "",
        invoiceNumber: paid ? clip(d.invoiceNumber, 40) : "",
        rows: [
          ["Organisation", clip(src.organisation)],
          ["Contact person", clip(src.contactPerson, 100)],
          ["Programme", clip(programmes[String(src.programme)] || src.programme, 80)],
          ["Package", clip(packageLabels[String(src.pkg)] || "", 40)],
          ["Included add-on", clip(addOnLabels[String(src.addOn)] || "", 40)],
          ["Format", clip(formats[String(src.format)] || src.format, 40)],
          ["Venue", clip(src.venue)],
          ["Event date", clip(String(src.eventDate ?? "").slice(0, 10), 40)],
          ["Group size", clip(src.groupSize, 10)],
          ["What has changed in the team", clip(src.teamChange, 1000)],
        ].filter(([, value]) => value),
      };
      if (tbView.contactPerson && registrationDetails) registrationDetails.parentName = tbView.contactPerson;
    }
    // Birthday parties: the same approach. The saved booking decides whether this is a paid
    // confirmation or an unpaid quotation; request details are used only before the table is updated.
    if (programType === "parties") {
      const d: any = registrationDetails || {};
      const regId = String(d.registrationId || "");
      let row: any = null;
      if (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(regId)) {
        const { data } = await supabase.from("parties_registrations").select("*").eq("id", regId).maybeSingle();
        row = data || null;
      }
      const firstChild = hasNewColumns && Array.isArray(row.children) ? row.children[0] : Array.isArray(d.children) ? d.children[0] : null;
      const ageTurning = firstChild?.ageTurning == null ? "" : String(firstChild.ageTurning);
      const ageBandLabel = typeof firstChild?.ageBandLabel === "string" ? firstChild.ageBandLabel : "";
      const packages: Record<string, string> = { "little-explorers": "Little Explorers", "pick-and-play": "Pick & Play", "amuse-party": "Amuse Party", "ultimate-celebration": "Ultimate Celebration" };
      const extraLabels: Record<string, string> = { "face-painting": "Face painting", "balloon-art": "Balloon art", archery: "Archery", decor: "Birthday cake styling & décor", catering: "Catering & cupcakes", photography: "Photography", pinata: "Piñata", clown: "Clown", "photo-booth": "Photo booth", "bouncy-castle": "Bouncy castle", "dj-sound": "DJ & sound system", "puppet-show": "Puppet show", mascot: "Mascot appearance", "party-favours": "Party favours" };
      const hasNewColumns = !!row && row.package != null;
      const src = hasNewColumns
        ? { parentName: row.parent_name, pkg: d.packageLabel || row.package, children: row.children_count, adults: row.adults_billed, venue: row.location === "other" ? row.custom_location : row.venue || row.location, eventDate: row.event_date, start: row.start_time, end: row.end_time, extras: row.extras, estimate: row.estimated_total, quoteNumber: row.quote_number }
        : { parentName: d.parentName, pkg: d.packageLabel || d.packageType, children: d.childrenCount, adults: d.adultsBilled, venue: d.clientVenue || d.location, eventDate: d.eventDate, start: d.startTime, end: d.endTime, extras: d.extras, estimate: d.estimatedTotal, quoteNumber: d.quoteNumber };
      const extras = (Array.isArray(src.extras) ? src.extras : []).filter((e: unknown) => typeof e === "string").slice(0, 12);
      const estimate = src.estimate == null || src.estimate === "" || !Number.isFinite(Number(src.estimate)) ? null : Number(src.estimate);
      const quoted = (Array.isArray(d.quoted) ? d.quoted : []).filter((q: unknown) => typeof q === "string").slice(0, 12);
      const clip = (v: unknown, max = 200) => escapeHtml(String(v ?? "").trim().slice(0, max));
      const paid = hasNewColumns && row.payment_status === "paid";
      const time = src.start && src.end ? `${String(src.start).slice(0, 5)} to ${String(src.end).slice(0, 5)}` : "";
      tbView = {
        kind: "parties",
        paid,
        conflict: hasNewColumns && row.date_conflict === true,
        qrCode: paid && typeof row.qr_code === "string" ? row.qr_code : "",
        quoteNumber: clip(src.quoteNumber, 40),
        contactPerson: clip(src.parentName, 100),
        estimate,
        quoted: quoted.map((q: string) => clip(q, 80)),
        reference: paid ? clip(row.paystack_reference, 100) : "",
        invoiceNumber: paid ? clip(d.invoiceNumber, 40) : "",
        rows: [
          ["Package", clip(packages[String(src.pkg)] || src.pkg, 80)],
          ["Venue", clip(src.venue)],
          ["Party date", clip(String(src.eventDate ?? "").slice(0, 10), 40)],
          ["Time", clip(time, 40)],
          ["Birthday child", clip(firstChild?.childName, 100)],
          ["Age turning", clip(ageTurning, 10)],
          ["Age band", clip(ageBandLabel, 40)],
          ["Medical or allergy notes", clip(firstChild?.specialNeeds, 500)],
          ["Children", clip(src.children, 10)],
          ["Adults attending", Number(src.adults) > 0 ? clip(src.adults, 10) : ""],
          ["Extras", clip(extras.map((e: string) => extraLabels[e] || e).join(", "), 300)],
          ["Gate fees", typeof d.gateFeeNote === "string" ? clip(d.gateFeeNote, 240) : ""],
        ].filter(([, value]) => value),
      };
      if (tbView.contactPerson && registrationDetails) registrationDetails.parentName = tbView.contactPerson;
    }
    const isPartyView = tbView?.kind === "parties";
    const tbBookingHtml = tbView
      ? `
          <div style="margin: 20px 0;">
            <h3 style="color: #2d5016;">${isPartyView ? "Your party booking" : "Your team building booking"}</h3>
            <table style="width: 100%; border-collapse: collapse;">
              ${tbView.rows.map(([label, value]: string[]) => `<tr><td style="padding: 6px 0; border-bottom: 1px solid #eee; width: 40%;"><strong>${label}:</strong></td><td style="padding: 6px 0; border-bottom: 1px solid #eee;">${value}</td></tr>`).join("")}
            </table>
          </div>
          ${
            tbView.paid
              ? `<div style="background-color: #e8f5e9; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #2d5016;">
                  <h3 style="margin-top: 0; color: #2d5016;">Paid in full</h3>
                  ${tbView.estimate !== null ? `<p style="margin: 5px 0;"><strong>Amount:</strong> KES ${tbView.estimate.toLocaleString()}</p>` : ""}
                  ${tbView.reference ? `<p style="margin: 5px 0;"><strong>Payment reference:</strong> ${tbView.reference}</p>` : ""}
                  ${tbView.invoiceNumber ? `<p style="margin: 5px 0;"><strong>Invoice:</strong> ${tbView.invoiceNumber}</p>` : ""}
                  ${tbView.quoteNumber ? `<p style="margin: 5px 0;"><strong>Booking number:</strong> ${tbView.quoteNumber}</p>` : ""}
                  ${tbView.conflict ? "" : `<p style="margin: 10px 0 0 0;">${isPartyView ? "Your party time is now reserved at this venue, unless our team contacts you about the venue." : "Your date is now reserved at this venue."}</p>`}
                </div>
                ${tbView.conflict ? `<div style="background-color: #fee2e2; padding: 15px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #dc2626;"><strong>Your ${isPartyView ? "party time" : "date"} needs attention.</strong> Another ${isPartyView ? "party secured this time" : "group secured this date"} at this venue moments before your payment. Our team will contact you to choose another ${isPartyView ? "time or date" : "date"} or refund you in full.</div>` : ""}`
              : `<div style="background-color: #e8f5e9; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #2d5016;">
                  <h3 style="margin-top: 0; color: #2d5016;">Quotation${tbView.quoteNumber ? ` ${tbView.quoteNumber}` : ""}</h3>
                  ${tbView.estimate !== null ? `<p style="margin: 5px 0;"><strong>${isPartyView ? "Estimate (children × package rate)" : "Estimate (group size × venue rate, plus any event fee)"}:</strong> KES ${tbView.estimate.toLocaleString()}</p>` : ""}
                  ${tbView.quoted.length ? `<p style="margin: 5px 0;"><strong>To be quoted by our team:</strong> ${tbView.quoted.join(", ")}</p>` : ""}
                  <p style="margin: 10px 0 0 0;">${isPartyView ? "This is not yet a confirmed booking and the party time is not reserved until payment is received. Our team will be in touch to confirm any quoted items." : "Final pricing depends on group size, venue and activities. This is not yet a confirmed booking and the date is not reserved until payment. We will send a designed proposal within 5 working days."}</p>
                </div>`
          }`
      : "";

    // Check if email is suppressed
    const { data: suppression, error: suppressionError } = await supabase
      .from("email_suppressions")
      .select("email, suppression_type, reason")
      .eq("email", email)
      .maybeSingle();

    if (suppressionError) {
      console.error("Error checking suppression:", suppressionError);
    }

    if (suppression) {
      console.warn(`Email suppressed: ${email} (${suppression.suppression_type})`);
      return new Response(
        JSON.stringify({
          error: `Cannot send to ${email}: ${suppression.suppression_type}`,
          suppressed: true,
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Extract parent name with fallback
    const parentName = registrationDetails?.parentName || "Valued Customer";

    // Get camp/program title - use provided title or derive from programType
    let programTitle = registrationDetails?.campTitle || "";

    if (!programTitle) {
      switch (programType) {
        case "kenyan-experiences":
          programTitle = "Kenyan Experiences (5-Day Program)";
          break;
        case "homeschooling":
          programTitle = "Homeschooling Outdoor Experience";
          break;
        case "school-experience":
          programTitle = "School Experience Program";
          break;
        case "team-building":
          programTitle = "Team Building Experience";
          break;
        case "parties":
          programTitle = "Party Experience";
          break;
        case "day-camps":
          programTitle = "Nairobi Day Camps";
          break;
        case "holiday-camp":
          programTitle = registrationDetails?.campTitle || "Holiday Camp";
          break;
        case "little-forest":
          programTitle = "Little Forest Explorers";
          break;
        case "weekend-tamasha":
          programTitle = "Weekend Tamasha";
          break;
        default:
          programTitle = "Amuse Kenya Program";
      }
    }

    // Build children details section for camp registrations
    let childrenSection = "";
    if (programType !== "parties" && registrationDetails?.children && registrationDetails.children.length > 0) {
      const childrenHtml = registrationDetails.children
        .map((child, index) => {
          const selectedDates = child.selectedDates?.join(", ") || "Not specified";
          // Handle both naming conventions: selectedSessions (from form) or sessionTypes (legacy)
          const sessions = childSessionsText(child);
          // Handle both naming conventions: price (from form) or totalPrice (legacy)
          const childPrice = child.price || child.totalPrice;

          return `
          <div style="background-color: #f8f9fa; padding: 15px; border-radius: 8px; margin-bottom: 10px;">
            <h4 style="margin: 0 0 10px 0; color: #2d5016;">Child ${index + 1}: ${child.childName || "Not provided"}</h4>
            <p style="margin: 5px 0;"><strong>Age Group:</strong> ${child.ageRange || "Not specified"}</p>
            <p style="margin: 5px 0;"><strong>Selected Dates:</strong> ${selectedDates}</p>
            <p style="margin: 5px 0;"><strong>Sessions:</strong> ${sessions}</p>
            ${child.specialNeeds ? `<p style="margin: 5px 0;"><strong>Special Needs:</strong> ${child.specialNeeds}</p>` : ""}
            ${childPrice ? `<p style="margin: 5px 0;"><strong>Amount:</strong> KES ${childPrice.toLocaleString()}</p>` : ""}
          </div>
        `;
        })
        .join("");

      childrenSection = `
        <div style="margin: 20px 0;">
          <h3 style="color: #2d5016;">Registered Children</h3>
          ${childrenHtml}
        </div>
      `;
    }

    // Build program-specific details
    let programDetails = "";
    switch (programType) {
      case "kenyan-experiences": {
        const participantRows = Array.isArray(registrationDetails?.participants) ? registrationDetails.participants : [];
        const breakdown = participantRows.map((participant) => {
          const range = String(participant?.ageRange || "age not recorded").slice(0, 40);
          const count = Object.prototype.hasOwnProperty.call(participant || {}, "count") ? Math.max(0, Number(participant.count) || 0) : 1;
          return `${count} aged ${range}`;
        }).filter(Boolean).join(", ");
        programDetails = `
          <div style="margin: 20px 0;">
            <h3 style="color: #2d5016;">Program Information</h3>
            <ul style="padding-left: 20px;">
              <li><strong>Duration:</strong> 5 Days</li>
              <li><strong>Participants:</strong> ${escapeHtml(breakdown || "Not provided")}</li>
              <li><strong>Activities:</strong> Cultural immersion, nature walks, traditional crafts</li>
              <li><strong>Location:</strong> Various locations across Kenya</li>
            </ul>
          </div>
        `;
        break;
      }
      case "homeschooling":
        programDetails = `
          <div style="margin: 20px 0;">
            <h3 style="color: #2d5016;">Program Information</h3>
            <ul style="padding-left: 20px;">
              <li><strong>Focus:</strong> Nature-based learning and outdoor education</li>
              <li><strong>Activities:</strong> Science experiments, nature exploration, hands-on learning</li>
              <li><strong>Location:</strong> Sigiria Karura Forest Gate F entrance (Sigiria coffee house), Nairobi</li>
            </ul>
          </div>
        `;
        break;
      case "school-experience":
        programDetails = `
          <div style="margin: 20px 0;">
            <h3 style="color: #2d5016;">Program Information</h3>
            <ul style="padding-left: 20px;">
              <li><strong>Type:</strong> Educational outdoor experience for schools</li>
              <li><strong>Activities:</strong> Team building, environmental education, adventure activities</li>
              <li><strong>Location:</strong> Sigiria Karura Forest Gate F entrance (Sigiria coffee house), Nairobi</li>
            </ul>
          </div>
        `;
        break;
      case "team-building":
        programDetails = `
          <div style="margin: 20px 0;">
            <h3 style="color: #2d5016;">Program Information</h3>
            <ul style="padding-left: 20px;">
              <li><strong>Focus:</strong> Corporate team building and bonding</li>
              <li><strong>Activities:</strong> Challenge courses, problem-solving activities, outdoor adventures</li>
              <li><strong>Location:</strong> ${eventVenueText(registrationDetails)}</li>
            </ul>
          </div>
        `;
        if (tbView) programDetails = tbBookingHtml;
        break;
      case "parties":
        if (tbView) {
          programDetails = tbBookingHtml;
          break;
        }
        programDetails = `
          <div style="margin: 20px 0;">
            <h3 style="color: #2d5016;">Event Information</h3>
            <ul style="padding-left: 20px;">
              <li><strong>Type:</strong> Birthday parties and special celebrations</li>
              <li><strong>Activities:</strong> Games, nature activities, customized experiences</li>
              <li><strong>Location:</strong> ${eventVenueText(registrationDetails)}</li>
            </ul>
          </div>
        `;
        break;
      case "day-camps":
      case "holiday-camp":
      case "little-forest": {
        const location = registrationDetails?.location || "Karura Gate F";
        const emailContent = registrationDetails?.emailContent;
        const isNgong = location.toLowerCase().includes("ngong");

        let timing: string;
        let activities: string[];
        let whatToBring: string[];
        let locationDisplay: string;

        if (isNgong) {
          const ngongContent = emailContent?.ngong;
          timing = ngongContent?.timing || "9:00 AM - 1:00 PM";
          activities = ngongContent?.activities || [
            "Archery",
            "Outdoor exploration",
            "Team-building activities",
            "Creative workshops",
            "Nature walks",
            "Group games",
            "Environmental education",
          ];
          whatToBring = ngongContent?.whatToBring || [
            "Comfortable clothes",
            "Closed shoes",
            "Water bottle",
            "Sunscreen",
            "Packed snack",
          ];
          locationDisplay = "Ngong Sanctuary";
        } else {
          const karuraContent = emailContent?.karura;
          timing = karuraContent?.timing || "Full Day: 9:00 AM - 3:00 PM / Half Day: 9:00 AM - 1:00 PM";
          activities = karuraContent?.activities || [
            "Nature exploration",
            "Adventure activities",
            "Team games",
            "Creative crafts",
            "Environmental education",
          ];
          whatToBring = karuraContent?.whatToBring || [
            "Comfortable clothes",
            "Closed shoes",
            "Water bottle",
            "Sunscreen",
            "Packed lunch (full day)",
          ];
          locationDisplay = "Sigiria Karura Forest Gate F entrance (Sigiria coffee house)";
        }

        programDetails = `
          <div style="margin: 20px 0;">
            <h3 style="color: #2d5016;">Camp Information</h3>
            <ul style="padding-left: 20px;">
              <li><strong>Location:</strong> ${locationDisplay}</li>
              <li><strong>Time:</strong> ${timing}</li>
              <li><strong>Activities:</strong> ${activities.join(", ")}</li>
              <li><strong>What to Bring:</strong> ${whatToBring.join(", ")}</li>
            </ul>
          </div>
        `;
        break;
      }
      case "weekend-tamasha": {
        const venue = (registrationDetails?.location || "").toLowerCase().includes("ngong")
          ? "Ngong Road Forest Sanctuary (Block A)"
          : "Sigiria (Karura Forest Gate F)";
        programDetails = `
          <div style="margin: 20px 0;">
            <h3 style="color: #2d5016;">Weekend Tamasha Information</h3>
            <ul style="padding-left: 20px;">
              <li><strong>Location:</strong> ${venue}</li>
              <li><strong>Time:</strong> Open 9:00 AM - 5:00 PM on Saturdays and Sundays. The Tamasha runs for up to 3 hours from check-in.</li>
              <li><strong>What to Bring:</strong> Comfortable clothes, closed shoes, water bottle, sunscreen</li>
              <li><strong>Check-in:</strong> Show your QR code at the desk when you arrive.</li>
            </ul>
          </div>
        `;
        break;
      }
      default:
        programDetails = "";
    }

    // Build a truthful billing block from real payment state (never echo raw internal values)
    const buildBillingLines = (): string => {
      if (!invoiceDetails || !invoiceDetails.totalAmount) return "";
      const total = Number(invoiceDetails.totalAmount) || 0;
      const paid = Math.max(0, Number(invoiceDetails.amountPaid) || 0);
      const balance = Math.max(0, total - paid);
      const status =
        invoiceDetails.paymentStatus ||
        (paid >= total && total > 0 ? "paid" : paid > 0 ? "partial" : "unpaid");

      const isCash = invoiceDetails.paymentMethod === "cash";
      const statusLabel =
        status === "paid"
          ? "Paid online — thank you!"
          : status === "partial"
            ? "Partially paid — balance outstanding"
            : isCash
              ? "Payment pending — pay on arrival"
              : "Payment pending — no payment has been received yet. You can pay online from My Registrations or on arrival.";

      return `
          <p style="font-size: 18px; margin: 10px 0;"><strong>Total Amount:</strong> KES ${total.toLocaleString()}</p>
          ${paid > 0 ? `<p style="margin: 5px 0;"><strong>Amount Paid:</strong> KES ${paid.toLocaleString()}</p>` : ""}
          ${balance > 0 ? `<p style="margin: 5px 0;"><strong>Balance Due:</strong> KES ${balance.toLocaleString()}</p>` : ""}
          <p style="margin: 5px 0;"><strong>Payment Status:</strong> ${statusLabel}</p>
          ${status !== "unpaid" && invoiceDetails.paymentReference ? `<p style="margin: 5px 0;"><strong>Payment Reference:</strong> ${invoiceDetails.paymentReference}</p>` : ""}
      `;
    };
    const billingLines = buildBillingLines();

    // Build invoice section if provided
    let invoiceSection = "";
    if (invoiceDetails && invoiceDetails.totalAmount) {
      invoiceSection = `
        <div style="background-color: #e8f5e9; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #2d5016;">
          <h3 style="margin-top: 0; color: #2d5016;">Payment Summary</h3>
          ${billingLines}
          ${registrationDetails?.registrationId ? `<p style="margin: 5px 0;"><strong>Registration ID:</strong> ${registrationDetails.registrationId.substring(0, 8).toUpperCase()}</p>` : ""}
        </div>
      `;
    }


    // ===== QR Code: fetch registration and generate PNG attachment =====
    let qrSection = "";
    const qrAttachments: Array<{ filename: string; content: string; content_id?: string }> = [];
    try {
      const regId = registrationDetails?.registrationId;
      const regNum = registrationDetails?.registrationNumber;
      // Team Building sends a QR code only once the booking is paid, using the booking's own code.
      const tbQr = tbView ? (tbView.qrCode ? { qr_code_data: tbView.qrCode, registration_number: tbView.quoteNumber } : false) : null;
      if (tbQr !== false && (regId || regNum)) {
        let regRow: any = tbQr;
        if (!regRow && regId) {
          const { data } = await supabase
            .from("camp_registrations")
            .select("qr_code_data, registration_number")
            .eq("id", regId)
            .maybeSingle();
          regRow = data;
        }
        if (!regRow && regNum) {
          const { data } = await supabase
            .from("camp_registrations")
            .select("qr_code_data, registration_number")
            .eq("registration_number", regNum)
            .maybeSingle();
          regRow = data;
        }

        const qrPayload =
          regRow?.qr_code_data ||
          JSON.stringify({ type: "camp_registration", id: regId || regNum, timestamp: Date.now() });

        const pngBuffer: Uint8Array = await QRCode.toBuffer(qrPayload, {
          width: 320,
          margin: 1,
          color: { dark: "#1f3d2b", light: "#FFFFFF" },
        });
        // Convert to base64 in chunks to avoid call stack issues
        let binary = "";
        const chunk = 0x8000;
        for (let i = 0; i < pngBuffer.length; i += chunk) {
          binary += String.fromCharCode.apply(null, pngBuffer.subarray(i, i + chunk) as unknown as number[]);
        }
        const base64 = btoa(binary);
        const filename = `amuse-checkin-qr-${regRow?.registration_number || regNum || "registration"}.png`;

        qrAttachments.push({
          filename,
          content: base64,
          content_id: "checkin-qr@amusekenya",
        });

        qrSection = `
          <div style="margin: 20px 0; padding: 20px; background-color: #f1f5f4; border-radius: 8px; border-left: 4px solid #2d5016; text-align: center;">
            <h3 style="margin: 0 0 10px 0; color: #2d5016;">Your Check-in QR Code</h3>
            <p style="margin: 0 0 15px 0; font-size: 14px; color: #555;">Present this QR code at the gate for instant check-in. A copy is also attached to this email.</p>
            <img src="cid:checkin-qr@amusekenya" alt="Check-in QR Code" width="180" height="180" style="display: inline-block; background: #fff; padding: 8px; border-radius: 8px; border: 1px solid #ddd;" />
            ${regRow?.registration_number ? `<p style="margin: 12px 0 0 0; font-size: 13px; color: #2d5016;"><strong>Ref:</strong> ${regRow.registration_number}</p>` : ""}
          </div>
        `;
      }
    } catch (qrErr) {
      console.error("⚠️ Failed to generate QR code attachment:", qrErr);
    }

    // Build complete email HTML
    const emailHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
        </head>
        <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
          <div style="background-color: #2d5016; color: white; padding: 25px; text-align: center; border-radius: 8px 8px 0 0;">
            <h1 style="margin: 0; font-size: 28px;">Amuse Kenya</h1>
            <p style="margin: 10px 0 0 0; font-size: 14px; opacity: 0.9;">Transformative Outdoor Experiences</p>
          </div>
          
          <div style="background-color: white; padding: 30px; border: 1px solid #ddd; border-top: none; border-radius: 0 0 8px 8px;">
            <h2 style="color: #2d5016; margin-top: 0;">${tbView ? (tbView.paid ? "Booking Confirmed! 🎉" : "We've received your booking request") : "Registration Confirmed! 🎉"}</h2>
            
            <p style="font-size: 16px;">Dear <strong>${parentName}</strong>,</p>
            
            <p>${tbView && !tbView.paid ? `Thank you for your ${isPartyView ? "birthday party booking request" : "team building enquiry"}. Your quotation is below.` : `Thank you for registering for <strong>${programTitle}</strong>. We're excited to have you join us for an unforgettable outdoor experience!`}</p>
            
            ${childrenSection}
            
            ${invoiceSection}
            
            ${programDetails}

            ${qrSection}

            
            <div style="background-color: #fff3cd; padding: 15px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #ffc107;">
              <h3 style="margin-top: 0; color: #856404;">What's Next?</h3>
              <ol style="padding-left: 20px; margin-bottom: 0;">
                <li>${tbView && !tbView.paid ? (isPartyView ? "Pay to reserve your party time, or wait for our team to confirm any quoted items" : "Our team will be in touch with a designed proposal within 5 working days") : "Arrive 15 minutes before the scheduled start time"}</li>
              </ol>
            </div>
            
            <div style="margin-top: 30px; padding-top: 20px; border-top: 1px solid #ddd;">
              <h3 style="color: #2d5016;">Need Help?</h3>
              <p style="margin: 5px 0;">
                <strong>📧 Email:</strong> info@amusekenya.co.ke<br>
                <strong>📞 Phone:</strong> +254 114 705 763<br>
                <strong>🌐 Website:</strong> <a href="https://amusekenya.co.ke" style="color: #2d5016;">amusekenya.co.ke</a><br>
                <strong>📍 Location:</strong> ${["day-camps", "holiday-camp", "little-forest", "weekend-tamasha"].includes(programType) && registrationDetails?.location && registrationDetails.location.toLowerCase().includes("ngong") ? registrationDetails.location + ", Nairobi" : ["parties", "team-building"].includes(programType) ? eventVenueText(registrationDetails) : "Sigiria Karura Forest Gate F entrance (Sigiria coffee house), Nairobi"}
              </p>
            </div>
          </div>
          
          <div style="margin-top: 20px; padding: 12px; text-align: center;">
            <p style="color: #dc2626; font-size: 12px; margin: 0;"><strong>Refund Policy:</strong> ${programType === "parties" ? "7+ days before: full refund | Within 7 days: 50% refund | Within 48 hours or no-show: non-refundable | Park fees: non-refundable | Severe weather: we reschedule" : "7+ days before: full refund minus 10% admin fee | 3–6 days before: 50% refund | Less than 3 days: non-refundable | No-shows: non-refundable"}</p>
          </div>

          <div style="text-align: center; margin-top: 20px; color: #666; font-size: 12px;">
            <p>Follow us on social media for updates and photos!</p>
            <p style="margin-top: 10px;">&copy; 2025 Amuse Kenya. All rights reserved.</p>
          </div>
        </body>
      </html>
    `;

    // Initialize Resend and send email - Updated 2025-06-04 to use verified domain
    const resend = new Resend(resendApiKey);
    const senderEmail = "Amuse Kenya <info@amusekenya.co.ke>";

    console.log("📤 Sending email via Resend...");
    console.log("📧 From:", senderEmail);
    console.log("📧 To:", email);
    const emailSubject = tbView
      ? tbView.paid
        ? `Booking Confirmed - ${isPartyView ? "Birthday Party" : "Team Building"}`
        : `Your ${isPartyView ? "Birthday Party" : "Team Building"} Quotation${tbView.quoteNumber ? ` ${tbView.quoteNumber}` : ""} - Amuse Kenya`
      : `Registration Confirmed - ${programTitle}`;
    console.log("📧 Subject:", emailSubject);

    let emailResponse;
    try {
      emailResponse = await resend.emails.send({
        from: senderEmail,
        to: [email],
        subject: emailSubject,
        html: emailHtml,
        ...(qrAttachments.length > 0 ? { attachments: qrAttachments } : {}),
      });

      console.log("📧 Resend response:", JSON.stringify(emailResponse));
    } catch (resendError: any) {
      console.error("❌ Resend API error:", resendError);
      console.error("❌ Resend error message:", resendError?.message);
      throw new Error(`Resend API error: ${resendError?.message || "Unknown Resend error"}`);
    }

    // Check if Resend returned an error in the response
    if (emailResponse.error) {
      console.error("❌ Resend returned error:", JSON.stringify(emailResponse.error));
      throw new Error(`Resend error: ${emailResponse.error.message || JSON.stringify(emailResponse.error)}`);
    }

    console.log("✅ Email sent successfully:", JSON.stringify(emailResponse));

    // Track delivery in database
    const messageId = emailResponse.data?.id || `resend-${Date.now()}`;

    try {
      await supabase.from("email_deliveries").insert({
        email: email,
        message_id: messageId,
        recipient_type: "registration",
        email_type: "confirmation",
        subject: emailSubject,
        status: "sent",
        postmark_data: { provider: "resend", message_id: messageId },
        sent_at: new Date().toISOString(),
      });
      console.log("📊 Email delivery tracked in database");
    } catch (trackingError) {
      console.error("⚠️ Error tracking email delivery:", trackingError);
    }

    // ===== Second, standalone email: "What to Pack & Prepare" (seasonal camps only) =====
    // The wording comes from the camp's saved form settings, never from the request body,
    // and a failure here must never fail the confirmation that was already sent.
    let packingEmailSent = false;
    try {
      const packingCampType = [registrationDetails?.campType, programType].find(isPackingCampType);
      if (packingCampType) {
        const { data: campForm } = await supabase
          .from("content_items")
          .select("metadata")
          .eq("content_type", "camp_form")
          .eq("slug", `${packingCampType}-form`)
          .eq("status", "published")
          .maybeSingle();
        const packingConfig = normalizePackingConfig(
          (campForm as any)?.metadata?.formConfig?.emailContent?.packing,
          packingCampType,
        );
        const packingEmail = buildPackingEmail({
          config: packingConfig,
          parentName: registrationDetails?.parentName,
          campTitle: programTitle,
          location: registrationDetails?.location,
          children: registrationDetails?.children,
          today: kenyaTodayKey(),
        });
        if (packingEmail) {
          const packingResponse = await resend.emails.send({
            from: senderEmail,
            to: [email],
            subject: packingEmail.subject,
            html: packingEmail.html,
          });
          if (packingResponse.error) {
            console.error("⚠️ Packing email rejected:", JSON.stringify(packingResponse.error));
          } else {
            packingEmailSent = true;
            const packingMessageId = packingResponse.data?.id || `resend-packing-${Date.now()}`;
            const { error: packingTrackError } = await supabase.from("email_deliveries").insert({
              email,
              message_id: packingMessageId,
              recipient_type: "registration",
              email_type: "transactional",
              subject: packingEmail.subject,
              status: "sent",
              postmark_data: { provider: "resend", message_id: packingMessageId, notification_type: "packing_list" },
              sent_at: new Date().toISOString(),
            });
            if (packingTrackError) console.error("⚠️ Error tracking packing email:", packingTrackError);
          }
        } else {
          console.log("ℹ️ Packing email skipped (switched off, or no booked day still to come)");
        }
      }
    } catch (packingError) {
      console.error("⚠️ Failed to send packing email:", packingError);
    }

    // Resolve admin notification recipient & toggle from system_settings (with fallback)
    let adminEmail = "amusekenya@gmail.com";
    let notifyOnRegistration = true;
    try {
      const { data: settingsRows } = await supabase
        .from("system_settings")
        .select("key, value")
        .in("key", ["admin_notification_email", "notify_on_registration"]);
      const settingsMap: Record<string, string> = {};
      (settingsRows as { key: string; value: string }[] | null)?.forEach(r => {
        settingsMap[r.key] = r.value;
      });
      if (settingsMap.admin_notification_email && settingsMap.admin_notification_email.includes("@")) {
        adminEmail = settingsMap.admin_notification_email.trim();
      }
      if (settingsMap.notify_on_registration === "false") {
        notifyOnRegistration = false;
      }
    } catch (settingsError) {
      console.warn("⚠️ Could not load system_settings, using defaults:", settingsError);
    }

    if (!notifyOnRegistration) {
      console.log("🔕 Admin registration notifications disabled in system_settings; skipping admin email.");
      return new Response(
        JSON.stringify({ success: true, data: emailResponse, packingEmailSent }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    console.log("📤 Sending admin notification email to:", adminEmail);

    // Build admin notification email with registration details
    const adminNotificationHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
        </head>
        <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
          <div style="background-color: #1e40af; color: white; padding: 25px; text-align: center; border-radius: 8px 8px 0 0;">
            <h1 style="margin: 0; font-size: 24px;">📋 New Registration Alert</h1>
            <p style="margin: 10px 0 0 0; font-size: 14px; opacity: 0.9;">${programTitle}</p>
          </div>
          
          <div style="background-color: white; padding: 30px; border: 1px solid #ddd; border-top: none; border-radius: 0 0 8px 8px;">
            <div style="background-color: #dcfce7; padding: 15px; border-radius: 8px; margin-bottom: 20px; border-left: 4px solid #16a34a;">
              <h3 style="margin: 0; color: #166534;">✅ A new client has registered!</h3>
            </div>
            
            <h3 style="color: #1e40af; border-bottom: 2px solid #1e40af; padding-bottom: 10px;">Parent/Guardian Details</h3>
            <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px;">
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>Name:</strong></td>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;">${parentName}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>Email:</strong></td>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;"><a href="mailto:${email}">${email}</a></td>
              </tr>
              ${
                registrationDetails?.registrationId
                  ? `
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>Registration ID:</strong></td>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;">${registrationDetails.registrationId.substring(0, 8).toUpperCase()}</td>
              </tr>`
                  : ""
              }
              ${
                registrationDetails?.registrationNumber
                  ? `
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>Registration #:</strong></td>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;">${registrationDetails.registrationNumber}</td>
              </tr>`
                  : ""
              }
            </table>
            
            <h3 style="color: #1e40af; border-bottom: 2px solid #1e40af; padding-bottom: 10px;">Program Information</h3>
            <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px;">
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>Program:</strong></td>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;">${programTitle}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>Type:</strong></td>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;">${programType}</td>
              </tr>
              ${
                registrationDetails?.campType
                  ? `
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>Camp Type:</strong></td>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;">${registrationDetails.campType}</td>
              </tr>`
                  : ""
              }
              ${
                registrationDetails?.eventDate
                  ? `
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>Event Date:</strong></td>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;">${registrationDetails.eventDate}</td>
              </tr>`
                  : ""
              }
              ${
                registrationDetails?.eventType
                  ? `
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>Event Type:</strong></td>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;">${registrationDetails.eventType}</td>
              </tr>`
                  : ""
              }
              ${
                registrationDetails?.numberOfGuests
                  ? `
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>Number of Guests:</strong></td>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;">${registrationDetails.numberOfGuests}</td>
              </tr>`
                  : ""
              }
              ${
                registrationDetails?.schoolName
                  ? `
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;"><strong>School Name:</strong></td>
                <td style="padding: 8px 0; border-bottom: 1px solid #eee;">${registrationDetails.schoolName}</td>
              </tr>`
                  : ""
              }
            </table>
            
            ${
              registrationDetails?.children && registrationDetails.children.length > 0
                ? `
            <h3 style="color: #1e40af; border-bottom: 2px solid #1e40af; padding-bottom: 10px;">Registered Children (${registrationDetails.children.length})</h3>
            ${registrationDetails.children
              .map((child, index) => {
                const selectedDates = child.selectedDates?.join(", ") || "Not specified";
                const sessions = childSessionsText(child);
                const childPrice = child.price || child.totalPrice;

                return `
              <div style="background-color: #f8f9fa; padding: 15px; border-radius: 8px; margin-bottom: 10px; border-left: 3px solid #1e40af;">
                <h4 style="margin: 0 0 10px 0; color: #1e40af;">Child ${index + 1}: ${child.childName || "Not provided"}</h4>
                <p style="margin: 5px 0; font-size: 14px;"><strong>Age Group:</strong> ${child.ageRange || "Not specified"}</p>
                <p style="margin: 5px 0; font-size: 14px;"><strong>Selected Dates:</strong> ${selectedDates}</p>
                <p style="margin: 5px 0; font-size: 14px;"><strong>Sessions:</strong> ${sessions}</p>
                ${child.specialNeeds ? `<p style="margin: 5px 0; font-size: 14px;"><strong>Special Needs:</strong> ${child.specialNeeds}</p>` : ""}
                ${childPrice ? `<p style="margin: 5px 0; font-size: 14px;"><strong>Amount:</strong> KES ${childPrice.toLocaleString()}</p>` : ""}
              </div>`;
              })
              .join("")}
            `
                : ""
            }
            
            ${tbBookingHtml}

            ${
              invoiceDetails && invoiceDetails.totalAmount
                ? `
            <h3 style="color: #1e40af; border-bottom: 2px solid #1e40af; padding-bottom: 10px;">Payment Information</h3>
            <div style="background-color: #fef3c7; padding: 15px; border-radius: 8px; margin-bottom: 20px; border-left: 4px solid #f59e0b;">
              ${billingLines}

            </div>
            `
                : ""
            }
            
            ${
              registrationDetails?.message
                ? `
            <h3 style="color: #1e40af; border-bottom: 2px solid #1e40af; padding-bottom: 10px;">Additional Message</h3>
            <div style="background-color: #f8f9fa; padding: 15px; border-radius: 8px; margin-bottom: 20px;">
              <p style="margin: 0; font-style: italic;">"${registrationDetails.message}"</p>
            </div>
            `
                : ""
            }
            
            <div style="margin-top: 30px; padding-top: 20px; border-top: 2px solid #eee;">
              <p style="color: #666; font-size: 12px; text-align: center;">
                This is an automated notification from Amuse Kenya Registration System.<br>
                Received at: ${new Date().toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}
              </p>
            </div>
          </div>
        </body>
      </html>
    `;

    // Send admin notification in background (don't block the response)
    try {
      const adminEmailResponse = await resend.emails.send({
        from: senderEmail,
        to: [adminEmail],
        subject: `🔔 New Registration: ${programTitle} - ${parentName}`,
        html: adminNotificationHtml,
      });

      console.log("✅ Admin notification email sent:", JSON.stringify(adminEmailResponse));

      // Track admin notification in database
      const adminMessageId = adminEmailResponse.data?.id || `resend-admin-${Date.now()}`;
      try {
        await supabase.from("email_deliveries").insert({
          email: adminEmail,
          message_id: adminMessageId,
          recipient_type: "admin",
          email_type: "notification",
          subject: `New Registration: ${programTitle} - ${parentName}`,
          status: "sent",
          postmark_data: { provider: "resend", message_id: adminMessageId, notification_type: "registration_alert" },
          sent_at: new Date().toISOString(),
        });
        console.log("📊 Admin notification tracked in database");
      } catch (trackingError) {
        console.error("⚠️ Error tracking admin notification:", trackingError);
      }
    } catch (adminError) {
      // Log but don't fail the request - client email was already sent successfully
      console.error("⚠️ Failed to send admin notification:", adminError);
    }

    return new Response(
      JSON.stringify({
        success: true,
        data: emailResponse,
        packingEmailSent,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (error: any) {
    console.error("❌ Error in send-confirmation-email:", error);
    console.error("❌ Error stack:", error.stack);

    // Return generic error to client - don't expose internal details
    return new Response(JSON.stringify({ error: "Failed to send confirmation email. Please try again." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
};

serve(handler);
