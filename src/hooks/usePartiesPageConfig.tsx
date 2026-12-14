import { resolveProgramFormText } from "@/lib/programFormText";
import { useState, useEffect, useCallback } from "react";
import { cmsService } from "@/services/cmsService";
import { DEFAULT_PARTIES_PRICING, PartiesPricing, normalizePartiesPricing } from "@/utils/partiesPricing";

/** Bump when the page's wording is replaced, so text saved for an older profile is not shown under the new one. */
export const PARTIES_CONTENT_VERSION = "2026-parties-rate-card";

export interface PartyOption {
  id: string;
  title: string;
  icon: string;
  shortDescription: string;
  fullDescription: string;
  features: string[];
  idealFor: string;
  note?: string;
}

export interface PartyQuestion {
  question: string;
  answer: string;
}

export interface PartyAgeBandText {
  title: string;
  text: string;
}

export interface PartiesContent {
  heading: string;
  tagline: string;
  /** Shown under the heading and used for search engines. */
  quickAnswer: string;
  imageAlt: string;
  quickFacts: PartyQuestion[];
  ageBands: PartyAgeBandText[];
  packagesNote: string;
  included: string[];
  /** Hidden on the page while empty. */
  parentsBring: string[];
  extrasNote: string;
  hostIntro: string;
  hostRules: string[];
  howToBook: string[];
  paymentNote: string;
  cancellation: string[];
  faqs: PartyQuestion[];
}

export interface PartiesPageConfig {
  contentVersion: string;
  featuredMediaUrl: string;
  mediaType: "photo" | "video";
  videoThumbnail?: string;
  content: PartiesContent;
  partyOptions: PartyOption[];
  pricing: PartiesPricing;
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

const defaultPartyOptions: PartyOption[] = [
  {
    id: "karura-forest",
    title: "Come to Karura Forest",
    icon: "TreePine",
    shortDescription: "A facilitator-led party in Karura Forest (Gate F, Sigiria), with park entry included.",
    fullDescription:
      "Bring the birthday child and their friends to Karura Forest (Gate F, Sigiria) for a facilitator-led outdoor party in a safe, supervised setting.",
    features: [
      "Facilitation, all activity equipment and safety supervision",
      "Park entry included for Karura bookings, except Pick & Play",
      "Packages for ages 2 and under, 3 to 15 and 16+",
    ],
    idealFor: "For families who want a birthday in the forest.",
    note: "Sound systems are not allowed at Karura Gate F, and archery is available at Ngong only. In line with forest guidelines, no single-use plastics are allowed.",
  },
  {
    id: "we-come-to-you",
    title: "We Come to You",
    icon: "Home",
    shortDescription: "We bring the party to your home or garden.",
    fullDescription:
      "No need to travel: our facilitators bring the games, adventures and equipment to your own home or garden.",
    features: [
      "Facilitation, all activity equipment and safety supervision",
      "The same packages and per-child prices as in the forest",
      "Any travel charge is quoted by our team before you pay",
    ],
    idealFor: "For families who want an outdoor birthday party without leaving home.",
  },
  {
    id: "overnight-camping",
    title: "Overnight Camping (Preteens & Teens)",
    icon: "Moon",
    shortDescription: "An overnight birthday adventure, quoted by our team.",
    fullDescription:
      "Take the birthday to the next level with an overnight camping party. Every overnight is planned and quoted by our team.",
    features: [
      "Quoted for your group, venue and date",
      "Book on this page and we will send your quotation",
    ],
    idealFor: "For preteens and teenagers who want more than an afternoon.",
    note: "Overnights never run at Karura, which is licensed for day use only.",
  },
];

const defaultContent: PartiesContent = {
  heading: "Birthday parties in the forest, or at your home",
  tagline: "Facilitator-led outdoor birthday parties in Nairobi, for ages 2 and under up to 16+",
  quickAnswer:
    "Amuse runs facilitator-led outdoor birthday parties in Nairobi, in Karura Forest or at the family's home or garden, for children aged 2 and under up to 16+. Packages are priced per child and start at KES 1,000 (about US$8): Pick & Play (any 2 activities, KES 1,000), Little Explorers for 2 and under (KES 1,200), the Amuse Party (up to 5 activities, KES 1,300–1,700) and the Ultimate Celebration (KES 1,900–2,300). Rates include facilitation, equipment and safety supervision. Forest entry is included in every package except Pick & Play.",
  imageAlt: "Children playing party games in Karura Forest, Nairobi",
  quickFacts: [
    { question: "What is it?", answer: "Outdoor, facilitator-led birthday parties for children and teens" },
    { question: "Where?", answer: "Karura Forest (Gate F, Sigiria), Ngong Road Forest Sanctuary, or the family's own home or garden" },
    { question: "Ages?", answer: "2 and under (Little Explorers) · 3–15 years · 16+ years" },
    { question: "Lowest price?", answer: "KES 1,000 per child (Pick & Play); Little Explorers for 2 and under is KES 1,200 per child" },
    { question: "What is included?", answer: "Facilitation, all activity equipment and safety supervision; forest entry in every package except Pick & Play" },
    { question: "How to book?", answer: "Online at amusekenya.co.ke/group-activities/parties; a confirmation and QR code are emailed after booking" },
    { question: "Payment?", answer: "Online when booking, or M-Pesa; cards are not accepted at the venues" },
  ],
  ageBands: [
    { title: "2 and under", text: "Little Explorers, our package for the youngest children." },
    { title: "3–15 years", text: "Pick & Play (any 2 activities), the Amuse Party (up to 5 activities) or the Ultimate Celebration." },
    { title: "16+ years", text: "Pick & Play, the Adventure Package or the Ultimate Adventure." },
  ],
  packagesNote: "Prices are per child and depend on how many children come. Rates include facilitation, equipment and safety supervision. Forest entry is included in every package except Pick & Play: for Pick & Play at Karura or Ngong Road Forest Sanctuary, entry is paid at the gate. Whatever the package, every forest booking includes at least one nature-based activity, such as a nature walk or bushcraft.",
  included: [
    "Facilitation by our team",
    "All activity equipment",
    "Safety supervision",
    "Forest entry in every package except Pick & Play",
    "At least one nature-based activity, such as a nature walk or bushcraft, with every forest booking",
  ],
  parentsBring: [],
  extrasNote: "Extras are delivered by our vetted partners and coordinated by Amuse on the day: one plan, one point of contact. Each one is quoted with your party, paid on top of the package price, and best booked early, as partner diaries fill fast.",
  hostIntro: "We host parties in Karura Forest (Gate F, Sigiria), at Ngong Road Forest Sanctuary, or at your own home or garden.",
  hostRules: [
    "Sound systems are not allowed at Karura Gate F.",
    "Archery is available at Ngong only.",
    "Overnights never run at Karura.",
  ],
  howToBook: [
    "Choose your package, date, time and venue in the form on this page.",
    "Pay in full online to reserve your time, or book and we will email your quotation.",
    "A confirmation and QR code are emailed after booking.",
  ],
  paymentNote: "Pay online when booking, or by M-Pesa. Cards are not accepted at the venues.",
  cancellation: [
    "Full refund when you cancel 7 or more days before the party.",
    "50% refund when you cancel within 7 days of the party.",
    "No refund within 48 hours of the party, or for no-shows.",
    "Park fees are non-refundable.",
    "In severe weather we reschedule the party.",
  ],
  faqs: [
    { question: "How much does a birthday party cost?", answer: "Packages are priced per child and start at KES 1,000 (about US$8). Pick & Play is KES 1,000 per child and Little Explorers (2 and under) is KES 1,200. The Amuse Party is KES 1,300–1,700 and the Ultimate Celebration is KES 1,900–2,300, depending on how many children come." },
    { question: "What ages do you host parties for?", answer: "Children aged 2 and under (Little Explorers), 3–15 years, and 16+ years." },
    { question: "Where do the parties take place?", answer: "In Karura Forest (Gate F, Sigiria), at Ngong Road Forest Sanctuary, or at the family's own home or garden." },
    { question: "What is included in the price?", answer: "Facilitation, all activity equipment and safety supervision. Forest entry is included in every package except Pick & Play, where it is paid at the gate. Every forest booking includes at least one nature-based activity." },
    { question: "How do I book and pay?", answer: "Book online on this page. You can pay online when booking, or by M-Pesa; cards are not accepted at the venues. A confirmation and QR code are emailed after booking." },
    { question: "Can we have a sound system, archery or an overnight at Karura?", answer: "Sound systems are not allowed at Karura Gate F, archery is available at Ngong only, and overnights never run at Karura." },
    { question: "What happens if we cancel or it rains?", answer: "You receive a full refund 7 or more days before the party and 50% within 7 days. There is no refund within 48 hours or for no-shows, and park fees are non-refundable. In severe weather we reschedule." },
  ],
};

export const defaultPartiesConfig: PartiesPageConfig = {
  contentVersion: PARTIES_CONTENT_VERSION,
  featuredMediaUrl: "",
  mediaType: "photo",
  content: defaultContent,
  partyOptions: defaultPartyOptions,
  pricing: DEFAULT_PARTIES_PRICING,
  formConfig: {
    text: resolveProgramFormText("parties"),
    formTitle: "Book Your Party",
    ctaText: "Book",
    buttons: {
      submit: "Book only",
      payInFull: "Pay in full",
      addChild: "Add Child",
      back: "Back to Programs",
    },
    messages: {
      successMessage: "Booking request received. Your quotation is on its way to your email.",
      paidMessage: "Payment received. Thank you!",
      errorMessage: "We could not submit your booking. Please try again.",
      loadingMessage: "Submitting...",
    },
  },
  metaTitle: "Kids Birthday Parties in Nairobi | Forest Parties | Amuse",
  metaDescription:
    "Outdoor birthday parties in Karura Forest or at your home. Facilitator-led games and adventures for ages 2 to 16+. From KES 1,000 per child.",
  keywords:
    "kids birthday party Nairobi, outdoor birthday party Nairobi, Karura Forest birthday party, kids party venues Nairobi, birthday party at home Nairobi, teen birthday party Nairobi, toddler birthday party Nairobi, party entertainers Nairobi",
};

/** Saved editor values over the defaults; a page saved before the 2026 rate card keeps only its picture. */
export const mergePartiesConfig = (saved: unknown): PartiesPageConfig => {
  const s = (saved && typeof saved === "object" ? saved : {}) as Partial<PartiesPageConfig>;
  const base = defaultPartiesConfig;
  const media = {
    featuredMediaUrl: typeof s.featuredMediaUrl === "string" ? s.featuredMediaUrl : base.featuredMediaUrl,
    mediaType: s.mediaType === "video" ? ("video" as const) : ("photo" as const),
    videoThumbnail: s.videoThumbnail,
  };
  if (s.contentVersion !== PARTIES_CONTENT_VERSION) return { ...base, ...media };
  const savedText = { ...(s.formConfig?.text || {}) };
  delete savedText.dateOfBirthLabel;
  delete savedText.selectDateOfBirthPlaceholder;
  return {
    ...base,
    ...media,
    content: { ...base.content, ...(s.content || {}) },
    partyOptions: Array.isArray(s.partyOptions) && s.partyOptions.length ? s.partyOptions : base.partyOptions,
    pricing: normalizePartiesPricing(s.pricing),
    formConfig: {
      ...base.formConfig,
      ...(s.formConfig || {}),
      text: resolveProgramFormText("parties", savedText),
      buttons: { ...base.formConfig.buttons, ...(s.formConfig?.buttons || {}) },
      messages: { ...base.formConfig.messages, ...(s.formConfig?.messages || {}) },
    },
    metaTitle: s.metaTitle || base.metaTitle,
    metaDescription: s.metaDescription || base.metaDescription,
    keywords: s.keywords || base.keywords,
  };
};

export const usePartiesPageConfig = () => {
  const [config, setConfig] = useState<PartiesPageConfig | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadConfig = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);

      // Load from experience_page content type
      const content = await cmsService.getContentBySlug("parties-page", "experience_page");
      setConfig(mergePartiesConfig(content?.metadata?.pageConfig));
    } catch (err) {
      console.error("Error loading parties config:", err);
      setError("Failed to load configuration");
      setConfig(defaultPartiesConfig);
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
