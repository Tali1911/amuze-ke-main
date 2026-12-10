import { resolveProgramFormText } from "@/lib/programFormText";
import { useState, useEffect, useCallback } from 'react';
import { cmsService } from '@/services/cmsService';
import { DEFAULT_TAMASHA_OPTIONS, mergeTamashaOptions, TamashaOption } from '@/utils/weekendTamasha';

export const WEEKEND_TAMASHA_CMS_KEY = 'weekend-tamasha';

export interface TamashaTextItem { title: string; description: string }
export interface TamashaYearTheme { period: string; theme: string; description: string }
export interface TamashaFaq { question: string; answer: string }

export interface WeekendTamashaConfig {
  formConfig: { text: Record<string, string> };
  title: string;
  subtitle: string;
  /** Short answer shown directly under the page heading. */
  quickAnswer: string;
  description: string;
  featuredImage: string;
  mediaType: 'photo' | 'video';
  imageAlt: string;
  /** Extra photos; shown only once a photo is uploaded. */
  gallery: Array<{ url: string; alt: string }>;
  quickFacts: Array<{ label: string; value: string }>;
  howItWorks: TamashaTextItem[];
  venues: TamashaTextItem[];
  thisWeekend: { theme: string; description: string };
  yearThemesIntro: string;
  yearThemes: TamashaYearTheme[];
  planYourVisit: string[];
  goodToKnow: string[];
  faqs: TamashaFaq[];
  ageOptions: Array<{ value: string; label: string }>;
  openingHours: { opens: string; closes: string };
  options: TamashaOption[];
  currency: string;
  payOnDay: string;
  buttons: { registerOnly: string; registerAndPay: string; addChild: string; adultJoining: string };
  messages: { registrationSuccess: string; registrationError: string; chooseOption: string };
  metaTitle: string;
  metaDescription: string;
  keywords: string;
  /** Title used when the page is shared on social media. */
  ogTitle: string;
}

export const defaultWeekendTamashaConfig: WeekendTamashaConfig = {
  formConfig: { text: resolveProgramFormText("weekend-tamasha") },
  title: 'Weekend Tamasha: a new outdoor adventure every weekend',
  subtitle: 'Saturdays & Sundays · 9:00 am – 5:00 pm · Ages 4–15',
  quickAnswer:
    "Weekend Tamasha is Amuse's walk-in weekend programme for children in Nairobi. Every Saturday and Sunday from 9:00 am to 5:00 pm, children can do a 3-hour themed Tamasha (one physical, one creative and one nature activity) for KES {tamashaPrice} at Sigiria, Karura Forest Gate F, or at Ngong Road Forest Sanctuary, Block A. Single stations start at KES {lowestStationPrice}, and Fig & Olives in Tigoni offers art and crafts from KES 300 per item. No booking is needed.",
  description: '',
  featuredImage: '',
  mediaType: 'photo',
  imageAlt: 'Family at Weekend Tamasha, Karura Forest Gate F',
  gallery: [
    { url: '', alt: 'Children on the rope course at Sigiria, Karura Forest, Nairobi' },
    { url: '', alt: 'Child aiming a bow at the archery range, Ngong Road Forest Sanctuary' },
    { url: '', alt: 'Kids painting canvases at Fig & Olives, Tigoni' },
  ],
  quickFacts: [
    { label: 'What is it?', value: 'Themed outdoor activity stations for children, run by Amuse' },
    { label: 'When?', value: 'Every Saturday and Sunday, 9:00 am – 5:00 pm (East Africa Time)' },
    { label: 'Ages', value: '4 – 15 years' },
    { label: 'How much?', value: '3-hour Tamasha KES {tamashaPrice} (3 hours maximum). Single stations are priced separately.' },
    { label: 'Booking?', value: 'Walk in. Only bike training needs booking.' },
    { label: 'Book ahead?', value: 'Optional: book online on this page and receive a QR code to show on arrival' },
    { label: 'Price in US$?', value: '3-hour Tamasha about US$12 (KES 1,500); stations from about US$5' },
    { label: 'Contact', value: '+254 114 705 763 (WhatsApp) · info@amusekenya.co.ke' },
  ],
  howItWorks: [
    { title: 'Come any time between 9:00 am and 5:00 pm', description: 'Walk in, or show your QR code if you booked online. The Tamasha runs for up to 3 hours.' },
    { title: 'One physical activity', description: 'Part of every 3-hour themed Tamasha.' },
    { title: 'One creative activity', description: 'Part of every 3-hour themed Tamasha.' },
    { title: 'One nature activity', description: 'Part of every 3-hour themed Tamasha.' },
    { title: 'Prefer a single station?', description: 'Choose single stations instead of the full Tamasha and pay per station.' },
  ],
  venues: [
    { title: 'Sigiria, Karura Forest Gate F (Thigiri Lane)', description: '3-hour themed Tamasha, rope course, painting and bike training.' },
    { title: 'Ngong Road Forest Sanctuary, Block A, behind Talanta Stadium', description: '3-hour themed Tamasha, archery, trampoline, painting and bike training.' },
    { title: 'Fig & Olives, Tigoni', description: 'Art and crafts from KES 300 per item. Pay per item on the day; there is no online booking for Tigoni.' },
  ],
  thisWeekend: { theme: '', description: '' },
  yearThemesIntro: 'A different theme every weekend, all year, at all three locations.',
  yearThemes: [],
  planYourVisit: [
    'Walk in on any Saturday or Sunday between 9:00 am and 5:00 pm.',
    'Want to book ahead? Book online on this page and show your QR code on arrival.',
    'Bike training is the only activity that needs booking.',
    'Pay online when you book, or by M-Pesa on the day.',
  ],
  goodToKnow: [
    'For children aged 4 to 15.',
    'The themed Tamasha lasts 3 hours at most.',
    'The rope course is at Sigiria only; archery and trampoline are at Ngong Road Forest Sanctuary only.',
    'In Tigoni you pay per item on the day.',
    'A nanny or carer is welcome to accompany your child.',
  ],
  faqs: [
    { question: 'What is Weekend Tamasha?', answer: 'Themed outdoor activity stations for children, run by Amuse.' },
    { question: 'When is Weekend Tamasha?', answer: 'Every Saturday and Sunday, 9:00 am – 5:00 pm (East Africa Time).' },
    { question: 'Where is Weekend Tamasha?', answer: 'Sigiria, Karura Forest Gate F (Thigiri Lane) · Ngong Road Forest Sanctuary, Block A, behind Talanta Stadium · Fig & Olives, Tigoni.' },
    { question: 'How much does Weekend Tamasha cost?', answer: '3-hour Tamasha KES {tamashaPrice} · rope course KES 600 (2 rounds or less) or KES 1,000 (1 hour) · archery KES 600 (10 arrows) or KES 1,000 (45 minutes) · painting KES 700 · Tigoni crafts from KES 300.' },
    { question: 'Do I need to book?', answer: 'Walk in. Only bike training needs booking.' },
    { question: 'Can I book ahead?', answer: 'Optional: book online on the Weekend Tamasha page and receive a QR code to show on arrival.' },
    { question: 'What is the price in US dollars?', answer: '3-hour Tamasha about US$12 (KES 1,500); stations from about US$5.' },
    { question: 'Is there a theme?', answer: 'A different theme every weekend, all year, at all three locations.' },
    { question: 'How do I contact Amuse?', answer: '+254 114 705 763 (WhatsApp) · info@amusekenya.co.ke' },
  ],
  ageOptions: [
    { value: '4-6', label: '4-6 years' },
    { value: '7-10', label: '7-10 years' },
    { value: '11-15', label: '11-15 years' },
  ],
  openingHours: { opens: '09:00', closes: '17:00' },
  options: DEFAULT_TAMASHA_OPTIONS,
  currency: 'KES',
  payOnDay: 'M-Pesa Buy Goods Till: 4572520',
  buttons: {
    registerOnly: 'Register Only',
    registerAndPay: 'Register & Pay Now',
    addChild: 'Add Another Child',
    adultJoining: 'An adult is joining too',
  },
  messages: {
    registrationSuccess: 'Registration submitted successfully! See you at the Tamasha.',
    registrationError: 'Failed to submit registration. Please try again.',
    chooseOption: 'Choose your registration option:',
  },
  metaTitle: 'Weekend Tamasha: Kids Activities in Nairobi | Amuse',
  metaDescription:
    'Walk-in weekend fun for kids at Karura Forest, Ngong Sanctuary and Tigoni. A new theme every weekend. 3-hour Tamasha KES 1,500. No booking.',
  keywords:
    'weekend activities for kids in Nairobi, things to do with kids in Nairobi this weekend, Karura Forest kids activities, kids rope course Nairobi, archery Ngong Road Forest Sanctuary, kids painting Tigoni, family day out Nairobi, walk-in kids activities Nairobi, things to do in Nairobi with kids for visitors, family activities Nairobi for tourists and expats',
  ogTitle: 'Weekend Tamasha at Amuse',
};

const list = <T,>(value: unknown, fallback: T[]): T[] => (Array.isArray(value) ? value as T[] : fallback);

/** Saved settings win; anything missing falls back to the defaults so the page never breaks. */
export function mergeWeekendTamashaConfig(saved?: Partial<WeekendTamashaConfig> | null): WeekendTamashaConfig {
  const base = defaultWeekendTamashaConfig;
  if (!saved || typeof saved !== 'object') return base;
  return {
    ...base,
    ...saved,
    formConfig: { text: resolveProgramFormText("weekend-tamasha", saved.formConfig?.text) },
    gallery: list(saved.gallery, base.gallery),
    quickFacts: list(saved.quickFacts, base.quickFacts),
    howItWorks: list(saved.howItWorks, base.howItWorks),
    venues: list(saved.venues, base.venues),
    thisWeekend: { ...base.thisWeekend, ...(saved.thisWeekend || {}) },
    yearThemes: list(saved.yearThemes, base.yearThemes),
    planYourVisit: list(saved.planYourVisit, base.planYourVisit),
    goodToKnow: list(saved.goodToKnow, base.goodToKnow),
    faqs: list(saved.faqs, base.faqs),
    ageOptions: list(saved.ageOptions, base.ageOptions).length ? list(saved.ageOptions, base.ageOptions) : base.ageOptions,
    openingHours: { ...base.openingHours, ...(saved.openingHours || {}) },
    options: mergeTamashaOptions(saved.options),
    buttons: { ...base.buttons, ...(saved.buttons || {}) },
    messages: { ...base.messages, ...(saved.messages || {}) },
  };
}

/** Lets page text quote the current prices, e.g. "KES {tamashaPrice}". */
export function fillTamashaText(text: string, options: TamashaOption[]): string {
  const price = (id: string) => (options.find((option) => option.id === id)?.price || 0).toLocaleString();
  const stationPrices = options.filter((option) => option.kind === 'station' && option.price > 0).map((option) => option.price);
  const lowest = stationPrices.length ? Math.min(...stationPrices).toLocaleString() : '';
  return (text || '')
    .replace(/\{tamashaPrice\}/g, price('tamasha'))
    .replace(/\{bikePrice\}/g, price('bike-training'))
    .replace(/\{lowestStationPrice\}/g, lowest);
}

export async function loadWeekendTamashaConfig(): Promise<WeekendTamashaConfig> {
  const data = await cmsService.getContentBySlug(`${WEEKEND_TAMASHA_CMS_KEY}-page`, 'experience_page');
  return mergeWeekendTamashaConfig(data?.metadata?.pageConfig);
}

export const useWeekendTamashaConfig = () => {
  const [config, setConfig] = useState<WeekendTamashaConfig>(defaultWeekendTamashaConfig);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadConfig = useCallback(async () => {
    try {
      setError(null);
      setConfig(await loadWeekendTamashaConfig());
    } catch (err) {
      console.error('Error fetching Weekend Tamasha config:', err);
      setError(err instanceof Error ? err.message : 'Failed to fetch config');
      setConfig(defaultWeekendTamashaConfig);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadConfig();
    const handleCmsUpdate = () => loadConfig();
    window.addEventListener('cms-content-updated', handleCmsUpdate);
    return () => window.removeEventListener('cms-content-updated', handleCmsUpdate);
  }, [loadConfig]);

  return { config, isLoading, error, refresh: loadConfig };
};
