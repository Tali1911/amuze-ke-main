import React, { useMemo } from 'react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import SEOHead from '@/components/SEOHead';
import WeekendTamashaProgram from '@/components/forms/WeekendTamashaProgram';
import { fillTamashaText, useWeekendTamashaConfig, WeekendTamashaConfig } from '@/hooks/useWeekendTamashaConfig';
import { isTamashaOptionBookable, tamashaOptionName } from '@/utils/weekendTamasha';

const CANONICAL = 'https://amusekenya.co.ke/group-activities/weekend-tamasha';

const VENUE_PLACES = [
  { name: 'Sigiria, Karura Forest Gate F', street: 'Karura Forest Gate F, Thigiri Lane', locality: 'Nairobi' },
  { name: 'Ngong Road Forest Sanctuary, Block A', street: 'Block A, behind Talanta Stadium', locality: 'Nairobi' },
  { name: 'Fig & Olives, Tigoni', street: 'Fig & Olives', locality: 'Tigoni' },
];

const buildWeekendTamashaStructuredData = (config: WeekendTamashaConfig) => {
  const provider = {
    '@type': 'Organization',
    name: 'Amuse',
    url: 'https://amusekenya.co.ke',
    telephone: '+254 114 705 763',
    email: 'info@amusekenya.co.ke',
  };
  const places = VENUE_PLACES.map((venue) => ({
    '@type': 'Place',
    name: venue.name,
    address: { '@type': 'PostalAddress', streetAddress: venue.street, addressLocality: venue.locality, addressCountry: 'KE' },
  }));

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Service',
        '@id': `${CANONICAL}#service`,
        name: config.title,
        serviceType: "Children's weekend outdoor activity",
        description: fillTamashaText(config.quickAnswer, config.options),
        url: CANONICAL,
        provider,
        areaServed: { '@type': 'City', name: 'Nairobi', containedInPlace: { '@type': 'Country', name: 'Kenya' } },
        audience: { '@type': 'PeopleAudience', audienceType: 'Children and families', suggestedMinAge: 4, suggestedMaxAge: 15 },
        hoursAvailable: {
          '@type': 'OpeningHoursSpecification',
          dayOfWeek: ['https://schema.org/Saturday', 'https://schema.org/Sunday'],
          opens: config.openingHours.opens,
          closes: config.openingHours.closes,
        },
        availableChannel: {
          '@type': 'ServiceChannel',
          serviceUrl: CANONICAL,
          serviceLocation: places,
        },
        offers: config.options.filter(isTamashaOptionBookable).map((option) => ({
          '@type': 'Offer',
          name: tamashaOptionName(option),
          price: option.price,
          priceCurrency: config.currency,
          url: CANONICAL,
        })),
      },
      {
        '@type': 'FAQPage',
        '@id': `${CANONICAL}#faq`,
        mainEntity: config.faqs.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: { '@type': 'Answer', text: fillTamashaText(faq.answer, config.options) },
        })),
      },
    ],
  };
};

const WeekendTamasha = () => {
  const { config, isLoading } = useWeekendTamashaConfig();
  const structuredData = useMemo(() => buildWeekendTamashaStructuredData(config), [config]);

  return (
    <>
      <SEOHead
        title={config.metaTitle}
        description={config.metaDescription}
        keywords={config.keywords}
        canonical={CANONICAL}
        ogTitle={config.ogTitle || config.metaTitle}
        ogDescription={config.metaDescription}
        ogImage={config.mediaType === 'photo' && config.featuredImage ? config.featuredImage : undefined}
        structuredData={structuredData}
      />
      <div className="min-h-screen bg-background">
        <Navbar />

        <div className="pt-20">
          <WeekendTamashaProgram config={config} isLoading={isLoading} />
        </div>

        <Footer />
      </div>
    </>
  );
};

export default WeekendTamasha;
