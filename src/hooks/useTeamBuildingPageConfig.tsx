import { resolveProgramFormText } from "@/lib/programFormText";
import { useState, useEffect, useCallback } from "react";
import { cmsService } from "@/services/cmsService";
import { DEFAULT_TB_PRICING, TeamBuildingPricing, normalizeTbPricing } from "@/utils/teamBuildingPricing";

export interface TitledText {
  title: string;
  text: string;
}

export interface TeamBuildingProgramme {
  id: string;
  name: string;
  whatHappens: string;
  bestFor: string;
}

export interface TeamBuildingVenueRow {
  /** Links the row to a venue rate, so the "From" price always follows the rates. */
  venueKey?: string;
  venue: string;
  activities: string;
  duration: string;
  /** Shown when the row has no linked rate (for example overnights). */
  from: string;
}

export interface TeamBuildingContent {
  heading: string;
  tagline: string;
  quickAnswer: string;
  intro: string;
  quickFacts: Array<{ question: string; answer: string }>;
  howItWorksSteps: TitledText[];
  howItWorksAfter: string;
  programmes: TeamBuildingProgramme[];
  venueRows: TeamBuildingVenueRow[];
  ratesNote: string;
  extras: Array<{ extra: string; from: string }>;
  extrasNote: string;
  included: string[];
  bring: string;
  safety: string[];
  safetyNotes: TitledText[];
  howToBook: string;
  faqs: Array<{ question: string; answer: string }>;
  whyChooseUs: TitledText[];
  audiences: TitledText[];
  cta: string;
  imageAlt: string;
}

export interface TeamBuildingPageConfig {
  /** 2 = the 2026 Team Building profile. Older saved pages keep only their picture. */
  contentVersion: number;
  featuredMediaUrl: string;
  mediaType: "photo" | "video";
  videoThumbnail?: string;
  content: TeamBuildingContent;
  pricing: TeamBuildingPricing;
  formConfig: {
    text: Record<string, string>;
    formTitle: string;
    ctaText: string;
    buttons: Record<string, string>;
    messages: Record<string, string>;
  };
  metaTitle: string;
  metaDescription: string;
  keywords: string;
}

export const TEAM_BUILDING_CONTENT_VERSION = 2;

export const defaultTeamBuildingConfig: TeamBuildingPageConfig = {
  contentVersion: TEAM_BUILDING_CONTENT_VERSION,
  featuredMediaUrl: "",
  mediaType: "photo",
  content: {
    heading: "Team building",
    tagline: "Groups of 15 to 400+ · 2 hours to 2 nights · Nairobi's green spaces · from KES 1,000 per person",
    // Left empty on purpose: the page hides these two paragraphs until staff type text in the editor.
    quickAnswer: "Team building that changes how your team works on Monday",
    intro: "",
    quickFacts: [
      { question: "Who for?", answer: "Corporate, institutional, NGO, government and other groups of 15 to 400+" },
      { question: "Formats?", answer: "2–3 hours · half day · full day · extended day · 1 or 2 nights" },
      {
        question: "Venues?",
        answer:
          "Karura Gate A and Gate F (day only) · Ngong Sanctuary · Rowallan Camp · Bracken Hurst · your own venue",
      },
      {
        question: "Price from?",
        answer:
          "Team Starter KES 1,000 per person · Team Challenge KES 1,300 – 1,700 · Team Ultimate KES 1,900 – 2,300, by group size · Karura Gate A + KES 1,000 per person · your venue + KES 2,000 event fee",
      },
      {
        question: "Included?",
        answer:
          "Facilitation, equipment, registration, security, pre-brief, structured debrief, risk assessment, written report and photographs",
      },
      {
        question: "How to book?",
        answer: "Send group size, date and goal using the form on this page; proposal within 5 working days",
      },
    ],
    howItWorksSteps: [
      { title: "Pre-brief", text: "We tell teams how to succeed, so the day starts with purpose." },
      { title: "The activity", text: "Challenges designed around your goal." },
      {
        title: "Structured debrief",
        text: "Included as standard, because it's the part that decides whether anything reaches Monday.",
      },
    ],
    howItWorksAfter:
      "Within 5 working days you receive a written report, cleared photographs, discussion prompts for managers and collated feedback.",
    programmes: [
      {
        id: "nyati",
        name: "Nyati · Buffalo",
        whatHappens:
          "Rotating timed challenge stations: obstacle circuits, strategy relays and team builds. No single station decides the result.",
        bestFor: "A team that has grown and doesn't know itself yet",
      },
      {
        id: "tembo",
        name: "Tembo · Elephant",
        whatHappens:
          "Teams build something useful, such as play equipment, reading corners or classroom kits, then the recipients arrive to collect it.",
        bestFor: "A CSR day that is more than a photo",
      },
      {
        id: "chui",
        name: "Chui · Leopard",
        whatHappens:
          "A written trail of clues across the venue. Running doesn't help and isn't allowed. Custom questions about your organisation on request.",
        bestFor: "Mixing people who never work together",
      },
      {
        id: "simba",
        name: "Simba · Lion",
        whatHappens:
          "Navigation and strategy missions, ending with several teams coordinating without a shared leader.",
        bestFor: "Poor communication between departments",
      },
      {
        id: "nyegere",
        name: "Nyegere · Honey Badger",
        whatHappens: "Limited-resource builds and innovation sprints, judged against a brief and defended in a pitch.",
        bestFor: "Teams that need to solve rather than just execute",
      },
      {
        id: "twiga",
        name: "Twiga · Giraffe",
        whatHappens:
          "Guided nature walks, journaling and bushcraft: unhurried and low-intensity, optionally with a wellness practitioner.",
        bestFor: "A team that is tired rather than disconnected",
      },
      {
        id: "pundamilia",
        name: "Pundamilia · Zebra",
        whatHappens: "Any programme above, extended to one or two nights, with a deliberately unstructured evening.",
        bestFor: "Relationships that need more than a day",
      },
    ],
    venueRows: [
      { venueKey: "other", venue: "Your own venue", activities: "1–2", duration: "2–3 hours", from: "" },
      {
        venueKey: "karura-gate-f",
        venue: "Karura Forest Gate F",
        activities: "1–7",
        duration: "Half to full day (day only)",
        from: "",
      },
      {
        venueKey: "ngong",
        venue: "Ngong Road Forest Sanctuary",
        activities: "1–7",
        duration: "Half to full day",
        from: "",
      },
      { venueKey: "rowallan", venue: "Rowallan Camp", activities: "1–7", duration: "Half to full day", from: "" },
      {
        venueKey: "karura-gate-a",
        venue: "Karura Forest Gate A",
        activities: "1–10",
        duration: "Half to full day (day only)",
        from: "",
      },
      {
        venue: "Overnight (Rowallan, Bracken Hurst, Ngong or a lodge)",
        activities: "Any programme",
        duration: "1 or 2 nights",
        from: "Quoted on venue and tier",
      },
    ],
    ratesNote:
      "Team Challenge and Team Ultimate include forest entry; Team Starter does not, so entry is paid separately at the gate. Whatever the package, every forest booking includes at least one nature-based activity. Final pricing depends on group size, venue and the activities you choose. Above about 120 people we run parallel circuits with a central scoreboard.",
    extras: [
      {
        extra: "Themed talk or speaker session (counsellor, tech, engineering, coach, wellness)",
        from: "On application",
      },
      {
        extra:
          "Add-on activities: archery, canvas or T-shirt painting, origami, face painting, balloon art, mountain biking",
        from: "KES 700 – 1,500 per head",
      },
      { extra: "Conference rooms and seating", from: "KES 10,000 – 100,000" },
      { extra: "Overnight accommodation, catering and night cover", from: "Quoted on venue and tier" },
      { extra: "Meals and catering · sound and technical · décor and branding · transport", from: "On request" },
    ],
    extrasNote:
      "Archery is not available at Karura. Sound systems are not allowed at Karura Gate F. Overnight programmes never run at Karura, which is licensed for day use only.",
    included: [
      "Facilitation and operational support",
      "All activity equipment and materials",
      "Entrance management, registration, security and sanitation",
      "Pre-brief and structured debrief",
      "Written risk assessment, post-event report and photographs",
    ],
    bring:
      "Closed shoes with grip (no office shoes), clothes that can get dirty or wet, a hat, sunscreen, a light rain layer, a refillable water bottle, and a charged phone for hunt-based programmes.",
    safety: [
      "Facilitators hold current first-aid certification, and a first-aid kit is with every group.",
      "A written risk assessment is produced for every event. Ratios tighten at live-risk points such as archery, height, fire or water.",
      "On overnights, a facilitator stays on site and can be reached through the night.",
    ],
    safetyNotes: [
      {
        title: "Accessibility",
        text: "Tell us about mobility needs, injuries or anyone who would rather not do anything physical. We build real roles into the day (navigator, recorder, strategist, judge) instead of leaving anyone to watch.",
      },
      {
        title: "Weather",
        text: "Events run in the rain. We bring tents, most venues have sheltered backup, and every programme has an undercover version planned.",
      },
      {
        title: "Alcohol",
        text: "None during activities, for anyone. After the programme closes, it's your call as the employer.",
      },
    ],
    howToBook:
      "Tell us the group size, the date and one honest sentence about what has changed in the team, using the form on this page. We'll send a designed proposal within 5 working days. Overnight programmes need 4 to 6 weeks' notice, because accommodation (not our diary) is the constraint. Overnight rooming is allocated by you in advance, never on arrival.",
    faqs: [
      {
        question: "How much does team building cost?",
        answer:
          "Team Starter is KES 1,000 per person (plus a KES 2,000 event fee at your own venue). Team Challenge is from KES 1,300 and Team Ultimate from KES 1,900 per person, depending on group size. Karura Gate A adds KES 1,000 per person. Final pricing depends on group size, venue and activities.",
      },
      {
        question: "How big can the group be?",
        answer: "From 15 to 400+. Above about 120 we run parallel circuits with a central scoreboard.",
      },
      {
        question: "Do people need to be fit?",
        answer: "No. No fitness or experience is needed, and everyone gets a real role.",
      },
      {
        question: "Is the debrief extra?",
        answer: "No. The pre-brief, structured debrief and written report are included in every programme.",
      },
      {
        question: "Can we stay overnight?",
        answer: "Yes, at Rowallan, Bracken Hurst, Ngong or a lodge. Please allow 4 to 6 weeks.",
      },
      {
        question: "What if it rains?",
        answer: "We go ahead. We bring tents, and every programme has an undercover version.",
      },
    ],
    whyChooseUs: [
      {
        title: "Built around your goal",
        text: "Every day is designed around what you want to change: how people communicate, decide, lead or simply know each other.",
      },
      {
        title: "A real role for everyone",
        text: "It's not a race and not a fitness test. No experience or fitness is needed.",
      },
      {
        title: "Debrief and report included",
        text: "A pre-brief, a structured debrief and a written report come with every programme.",
      },
      {
        title: "Safe and professionally run",
        text: "First-aid certified facilitators and a written risk assessment for every event.",
      },
    ],
    audiences: [
      {
        title: "Corporate teams",
        text: "Teams that have grown, merged or changed and need to work together better on Monday.",
      },
      {
        title: "Institutions and NGOs",
        text: "Staff and project teams, including CSR days where teams build something useful for the people who collect it.",
      },
      {
        title: "Government and other groups",
        text: "Departments and groups of 15 to 400+, with parallel circuits for larger numbers.",
      },
    ],
    cta: "Let's design your day.",
    imageAlt: "Corporate team on a challenge station in Karura Forest, Nairobi",
  },
  pricing: DEFAULT_TB_PRICING,
  formConfig: {
    text: resolveProgramFormText("team-building"),
    formTitle: "Plan Your Team Building Day",
    ctaText: "Book",
    buttons: {
      submit: "Book",
      payInFull: "Pay in full",
      back: "Back to Home",
    },
    messages: {
      successMessage: "Booking request received. Your quotation is on its way to your email.",
      paidMessage: "Payment received. Your date is reserved and your confirmation is on its way to your email.",
      errorMessage: "We could not submit your booking. Please try again.",
      loadingMessage: "Submitting...",
    },
  },
  metaTitle: "Team Building in Nairobi | Outdoor & Corporate | Amuse",
  metaDescription:
    "Experiential team building in Karura, Ngong and Rowallan for 15 to 400+ people. Half day to overnight, debrief and report included. From KES 1,000.",
  keywords:
    "team building Nairobi, corporate team building Kenya, outdoor team building Nairobi, team building Karura Forest, CSR team building Nairobi, team building venues Nairobi, staff retreat Kenya, NGO team building Nairobi",
};

/** Saved editor values over the defaults; a page saved before the 2026 profile keeps only its picture. */
export const mergeTeamBuildingConfig = (saved: unknown): TeamBuildingPageConfig => {
  const s = (saved && typeof saved === "object" ? saved : {}) as Partial<TeamBuildingPageConfig>;
  const base = defaultTeamBuildingConfig;
  const media = {
    featuredMediaUrl: typeof s.featuredMediaUrl === "string" ? s.featuredMediaUrl : base.featuredMediaUrl,
    mediaType: s.mediaType === "video" ? ("video" as const) : ("photo" as const),
    videoThumbnail: s.videoThumbnail,
  };
  if (s.contentVersion !== TEAM_BUILDING_CONTENT_VERSION) return { ...base, ...media };
  return {
    ...base,
    ...media,
    content: { ...base.content, ...(s.content || {}) },
    pricing: normalizeTbPricing(s.pricing),
    formConfig: {
      ...base.formConfig,
      ...(s.formConfig || {}),
      text: resolveProgramFormText("team-building", s.formConfig?.text),
      buttons: { ...base.formConfig.buttons, ...(s.formConfig?.buttons || {}) },
      messages: { ...base.formConfig.messages, ...(s.formConfig?.messages || {}) },
    },
    metaTitle: s.metaTitle || base.metaTitle,
    metaDescription: s.metaDescription || base.metaDescription,
    keywords: s.keywords || base.keywords,
  };
};

export const useTeamBuildingPageConfig = () => {
  const [config, setConfig] = useState<TeamBuildingPageConfig | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadConfig = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);

      // Load from experience_page content type
      const content = await cmsService.getContentBySlug("team-building-page", "experience_page");
      setConfig(mergeTeamBuildingConfig(content?.metadata?.pageConfig));
    } catch (err) {
      console.error("Error loading team building config:", err);
      setError("Failed to load configuration");
      setConfig(defaultTeamBuildingConfig);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadConfig();

    const handleCmsUpdate = () => loadConfig();
    window.addEventListener("cms-content-updated", handleCmsUpdate);

    return () => window.removeEventListener("cms-content-updated", handleCmsUpdate);
  }, [loadConfig]);

  return { config, isLoading, error, refresh: loadConfig };
};
