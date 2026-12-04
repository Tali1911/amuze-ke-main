// Packing-list email ("What to Pack & Prepare") — pure logic, no Deno or browser APIs.
// Shared by the send-confirmation-email function, the Camp Form editor defaults and the tests,
// so the wording Marketing edits and the email parents receive can never drift apart.

export interface PackingAgeBand {
  /** Matches the booking's ageRange value: '3-below' | '4-6' | '7-10' | '11-15'. */
  ageRange: string;
  label: string;
  karuraGroup: string;
  ngongGroup: string;
  items: string[];
  bikeDayItems: string[];
  ngongItems: string[];
}

export interface PackingVenueDays {
  karura: string[];
  ngong: string[];
}

export interface PackingConfig {
  enabled: boolean;
  subject: string;
  intro: string;
  everydayItems: string[];
  fullDayItems: string[];
  medicalReminder: string;
  ageBands: PackingAgeBand[];
  bikeDays: PackingVenueDays;
  horseDays: PackingVenueDays;
  horseDayItems: string[];
  specialDates: Array<{ date: string; item: string }>;
  houseRules: string[];
}

export interface PackingChild {
  childName?: string;
  ageRange?: string;
  selectedDates?: string[];
  selectedSessions?: Record<string, string>;
  sessionTypes?: Record<string, string>;
  specialNeeds?: string;
}

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Seasonal camps that use the Camp Form editor; only these receive the packing email. */
export const PACKING_CAMP_TYPES = [
  "easter",
  "summer",
  "end-year",
  "mid-term",
  "mid-term-feb-march",
  "mid-term-may-june",
  "mid-term-october",
  "holiday-camp",
];

export const isPackingCampType = (campType: unknown): boolean =>
  typeof campType === "string" && PACKING_CAMP_TYPES.includes(campType);

const SEVEN_TO_TEN_ITEMS = [
  "Hydration bag or bottle sling",
  "Extra pair of shoes",
  "Long trousers and long sleeves for bushcraft days",
  "Nature journal and pencil",
];

const BASE_PACKING_CONFIG: PackingConfig = {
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
const CAMP_PACKING_OVERRIDES: Record<string, Partial<PackingConfig>> = {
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

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export const defaultPackingConfig = (campType?: string): PackingConfig =>
  clone({ ...BASE_PACKING_CONFIG, ...(campType ? CAMP_PACKING_OVERRIDES[campType] || {} : {}) });

const cleanList = (value: unknown, fallback: string[]): string[] =>
  Array.isArray(value) ? value.map((v) => String(v ?? "").trim()).filter(Boolean) : fallback;

const cleanText = (value: unknown, fallback: string): string => (typeof value === "string" ? value.trim() : fallback);

const cleanWeekdays = (value: unknown, fallback: string[]): string[] => {
  if (!Array.isArray(value)) return fallback;
  const picked = value
    .map((v) => WEEKDAYS.find((day) => day.toLowerCase() === String(v ?? "").trim().slice(0, 3).toLowerCase()))
    .filter((day): day is string => Boolean(day));
  return WEEKDAYS.filter((day) => picked.includes(day));
};

/** Merge whatever Marketing saved over the defaults; a missing or malformed part keeps its default. */
export const normalizePackingConfig = (saved: unknown, campType?: string): PackingConfig => {
  const defaults = defaultPackingConfig(campType);
  if (!saved || typeof saved !== "object") return defaults;
  type Loose = Record<string, unknown>;
  const s = saved as Loose;
  const savedBands: Loose[] = Array.isArray(s.ageBands) ? s.ageBands : [];
  const bikeDays = (s.bikeDays || {}) as Loose;
  const horseDays = (s.horseDays || {}) as Loose;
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
          .map((entry: Loose | null) => ({ date: String(entry?.date ?? "").trim(), item: String(entry?.item ?? "").trim() }))
          .filter((entry: { date: string; item: string }) => parseDateKey(entry.date) && entry.item)
      : defaults.specialDates,
    houseRules: cleanList(s.houseRules, defaults.houseRules),
  };
};

/** Date-only strings are read as calendar days (UTC maths), never shifted by a timezone. */
function parseDateKey(value: unknown): { key: string; weekday: string; label: string } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ""));
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  const weekday = WEEKDAYS[date.getUTCDay()];
  return { key: `${match[1]}-${match[2]}-${match[3]}`, weekday, label: `${weekday} ${day} ${MONTHS[month - 1]}` };
}

/** Today's date in Kenya (UTC+3, no daylight saving). */
export const kenyaTodayKey = (now: Date = new Date()): string =>
  new Date(now.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);

const escapeHtml = (value: unknown): string =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

const NO_MEDICAL_NOTE = /^(no|none|nil|n\/?a|na|nothing|-+|\.+)$/i;

export interface ChildPackingList {
  childName: string;
  group: string;
  bandLabel: string;
  days: Array<{ date: string; label: string; session: "full" | "half" | "" }>;
  everyday: string[];
  ageItems: string[];
  bikeDays: string[];
  bikeItems: string[];
  horseDays: string[];
  horseItems: string[];
  specialDays: Array<{ label: string; item: string }>;
  medicalReminder: string;
}

export interface PackingEmailInput {
  config: PackingConfig;
  parentName?: string;
  campTitle?: string;
  location?: string;
  children?: PackingChild[];
  /** Kenya date, YYYY-MM-DD. Days on or before it are left out. */
  today: string;
}

/** What each child needs for the days still ahead of them; children with no upcoming day are left out. */
export const buildChildPackingLists = ({ config, location, children, today }: PackingEmailInput): ChildPackingList[] => {
  const venue: "karura" | "ngong" = String(location ?? "").toLowerCase().includes("ngong") ? "ngong" : "karura";
  const lists: ChildPackingList[] = [];

  for (const child of children || []) {
    const sessions = child.selectedSessions || child.sessionTypes || {};
    const seen = new Set<string>();
    const days = (Array.isArray(child.selectedDates) ? child.selectedDates : [])
      .map((raw) => ({ raw, parsed: parseDateKey(raw) }))
      .filter(({ parsed }) => parsed && parsed.key > today && !seen.has(parsed.key) && seen.add(parsed.key))
      .map(({ raw, parsed }) => {
        const session = sessions[raw] ?? sessions[parsed!.key];
        return {
          date: parsed!.key,
          weekday: parsed!.weekday,
          label: parsed!.label,
          session: (session === "full" ? "full" : session === "half" ? "half" : "") as "full" | "half" | "",
        };
      })
      .sort((a, b) => a.date.localeCompare(b.date));
    if (days.length === 0) continue;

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
        .map(({ entry, day }) => ({ label: day!.label, item: entry.item })),
      medicalReminder: note && !NO_MEDICAL_NOTE.test(note) ? config.medicalReminder : "",
    });
  }
  return lists;
};

const listHtml = (items: string[]): string =>
  `<ul style="padding-left: 20px; margin: 6px 0 12px 0;">${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;

const sectionHtml = (title: string, items: string[]): string =>
  items.length > 0 ? `<p style="margin: 12px 0 0 0;"><strong>${escapeHtml(title)}</strong></p>${listHtml(items)}` : "";

/** The standalone packing email, or null when it is switched off or no child has a day still to come. */
export const buildPackingEmail = (input: PackingEmailInput): { subject: string; html: string } | null => {
  const { config } = input;
  if (!config.enabled) return null;
  const lists = buildChildPackingLists(input);
  if (lists.length === 0) return null;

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
            ${
              config.houseRules.length > 0
                ? `<div style="background-color: #e8f5e9; padding: 15px; border-radius: 8px; margin: 20px 0 0 0; border-left: 4px solid #2d5016;">
              <h3 style="margin: 0; color: #2d5016;">Please remember</h3>
              ${listHtml(config.houseRules)}
            </div>`
                : ""
            }
            <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #ddd;">
              <p style="margin: 0;">Your check-in QR code is in your registration confirmation email.</p>
              <p style="margin: 8px 0 0 0;"><strong>Email:</strong> info@amusekenya.co.ke<br><strong>Phone:</strong> +254 114 705 763</p>
            </div>
          </div>
        </body>
      </html>`;

  return { subject: config.subject, html };
};
