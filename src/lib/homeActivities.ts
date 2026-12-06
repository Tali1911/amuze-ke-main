/**
 * The activities promoted on the landing page (hero slides and the
 * Programs & Activities cards), with the page each one books on and the
 * rules for where the two buttons on a slide or card lead.
 */
export interface HomeActivity {
  id: string;
  title: string;
  /** Page or booking form the primary button opens. */
  path: string;
  /** Lower-case fragments that identify this activity in a CMS title or slug. */
  keywords: string[];
  slide: {
    subtitle: string;
    /** Short word shown on the preview card. */
    description: string;
    badge: string;
    buttonText: string;
  };
}

export const DEFAULT_CONTACT_BUTTON_TEXT = 'Contact Us';
export const FALLBACK_DESTINATION = '/programs';

// Order matters when matching: more specific activities come first
// ("homeschool" before "school", "team building" before "parties").
export const HOME_ACTIVITIES: HomeActivity[] = [
  {
    id: 'weekend-tamasha',
    title: 'Weekend Tamasha',
    path: '/group-activities/weekend-tamasha',
    keywords: ['tamasha'],
    slide: {
      subtitle: 'Themed weekend play with rope course, archery, painting and bike training stations',
      description: 'Weekend play',
      badge: 'Ages 4-15',
      buttonText: 'Book Weekend Tamasha',
    },
  },
  {
    id: 'homeschooling',
    title: 'Homeschooling Outdoor Experiences',
    path: '/programs/homeschooling',
    keywords: ['homeschool', 'home school'],
    slide: {
      subtitle: 'Physical education and nature immersion with sports modules for homeschooling families',
      description: 'Outdoor learning',
      badge: 'Ages 4-17',
      buttonText: 'Enrol in Homeschooling',
    },
  },
  {
    id: 'little-forest',
    title: 'Little Forest Explorers',
    path: '/programs/little-forest',
    keywords: ['little forest', 'little explorer'],
    slide: {
      subtitle: 'Sensory exploration and early development for children aged three and below',
      description: 'Nurturing',
      badge: 'Ages 3 & below',
      buttonText: 'Explore Little Forest',
    },
  },
  {
    id: 'school-adventures',
    title: 'School Adventures',
    path: '/programs/school-experience',
    keywords: ['school adventure', 'school experience', 'school-adventure', 'school-experience'],
    slide: {
      subtitle: 'Curriculum-aligned outdoor education, field trips, forest school days and sleep-away camps',
      description: 'For schools',
      badge: 'Ages 6-17',
      buttonText: 'Plan a School Adventure',
    },
  },
  {
    id: 'team-building',
    title: 'Team Building',
    path: '/group-activities/team-building',
    keywords: ['team building', 'team-building', 'teambuilding'],
    slide: {
      subtitle: 'Safe, fun, memory-filled group challenges with measurable outcomes',
      description: 'For groups',
      badge: 'All ages',
      buttonText: 'Plan Team Building',
    },
  },
  {
    id: 'parties',
    title: 'Parties & Celebrations',
    path: '/group-activities/parties',
    keywords: ['part', 'celebration', 'birthday'],
    slide: {
      subtitle: 'Outdoor birthday parties and celebrations tailored to your group',
      description: 'Celebrate outdoors',
      badge: 'All ages',
      buttonText: 'Plan a Party',
    },
  },
  {
    id: 'kenyan-experiences',
    title: 'Kenyan Experiences',
    path: '/experiences/kenyan-experiences',
    keywords: ['kenyan', '5-day', 'experience'],
    slide: {
      subtitle: 'Five-day camps building resilience, teamwork, cultural awareness and outdoor confidence',
      description: 'Expeditions',
      badge: 'Ages 9-17',
      buttonText: 'Explore Experiences',
    },
  },
  {
    id: 'camps',
    title: 'Camps',
    path: '/camp',
    keywords: ['camp'],
    slide: {
      subtitle: 'Holiday and mid-term camps that build confidence, friendships and life skills',
      description: 'Holiday camps',
      badge: 'Holiday Camps',
      buttonText: 'Explore Camps',
    },
  },
];

const clean = (value?: string | null) => (value || '').trim();

/** Internal paths ("/programs") and full web addresses only; nothing else is followed. */
export const isSafeLink = (link?: string | null): boolean => {
  const value = clean(link);
  return /^\/(?!\/)/.test(value) || /^https?:\/\/\S+$/i.test(value);
};

export const isExternalLink = (link: string): boolean => /^https?:\/\//i.test(link);

export const getActivityById = (id?: string | null): HomeActivity | undefined =>
  HOME_ACTIVITIES.find((activity) => activity.id === clean(id).toLowerCase());

export const getActivityByPath = (path?: string | null): HomeActivity | undefined => {
  const value = clean(path).split(/[?#]/)[0].replace(/\/+$/, '');
  return HOME_ACTIVITIES.find((activity) => activity.path === value);
};

/** Recognises an activity from free text such as a CMS title or slug. */
export const matchActivity = (...texts: Array<string | null | undefined>): HomeActivity | undefined => {
  const haystack = texts.map(clean).join(' ').toLowerCase();
  if (!haystack.trim()) return undefined;
  return HOME_ACTIVITIES.find((activity) => activity.keywords.some((keyword) => haystack.includes(keyword)));
};

export interface SlideLinkInput {
  title?: string | null;
  link?: string | null;
  detailPageSlug?: string | null;
  secondaryButtonText?: string | null;
}

/** Where a slide's primary button leads: the chosen page, else its detail page, else its activity. */
export const getSlideDestination = (slide: SlideLinkInput): string => {
  if (isSafeLink(slide.link)) return clean(slide.link);
  const detailSlug = clean(slide.detailPageSlug);
  if (detailSlug) return `/activity/${encodeURIComponent(detailSlug)}`;
  return matchActivity(slide.title)?.path || FALLBACK_DESTINATION;
};

export const getContactUrl = (program?: string | null): string => {
  const value = clean(program);
  return value ? `/contact?program=${encodeURIComponent(value)}` : '/contact';
};

/** Where a slide's secondary button leads: the contact page, naming the activity. */
export const getSlideContactUrl = (slide: SlideLinkInput): string => {
  const activity = getActivityByPath(getSlideDestination(slide)) || matchActivity(slide.title);
  return getContactUrl(activity?.id || slide.title);
};

/**
 * Slides saved before destinations existed carry wording written for a
 * "view the programme" button, so they show the standard contact label
 * until Marketing saves them again.
 */
export const getSlideContactLabel = (slide: SlideLinkInput): string =>
  (isSafeLink(slide.link) && clean(slide.secondaryButtonText)) || DEFAULT_CONTACT_BUTTON_TEXT;

/** Page a programme card opens; unknown programmes keep their /programs/<slug> page. */
export const getProgramDestination = (slug: string, title: string): string =>
  (getActivityById(slug) || matchActivity(title, slug))?.path || `/programs/${slug}`;

export const getProgramContactUrl = (slug: string, title: string): string =>
  getContactUrl((getActivityById(slug) || matchActivity(title, slug))?.id || title);

/** Subject line the contact form starts with for /contact?program=... */
export const getContactSubject = (program?: string | null): string => {
  const value = clean(program).replace(/[\u0000-\u001f<>]/g, '').slice(0, 80).trim();
  if (!value) return '';
  return `${getActivityById(value)?.title || value} enquiry`;
};
