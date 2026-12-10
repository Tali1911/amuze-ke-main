import { resolveProgramFormText } from "@/lib/programFormText";
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useClientAuth } from '@/hooks/useClientAuth';
import SignUpBenefitsDialog from '@/components/SignUpBenefitsDialog';
import GoogleSignInButton from '@/components/GoogleSignInButton';
import AutoFilledBadge from '@/components/ui/AutoFilledBadge';
import { useForm, useFieldArray, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { format } from 'date-fns';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { toast } from 'sonner';
import { ArrowLeft, CalendarDays, Clock, Info, MapPin, PartyPopper, Plus, Smartphone, Sparkles, Trash2 } from 'lucide-react';
import RegistrationPageSkeleton from '@/components/skeletons/RegistrationPageSkeleton';
import { Link } from 'react-router-dom';
import adventureImage from '@/assets/adventure.jpg';
import { ConsentDialog } from './ConsentDialog';
import { RefundPolicyDialog } from './RefundPolicyDialog';
import { ParticipationConsentDialog } from './ParticipationConsentDialog';
import { PaymentGatewayPlaceholder } from '@/components/camp/PaymentGatewayPlaceholder';
import { QRCodeDownloadModal } from '@/components/camp/QRCodeDownloadModal';
import { DateSelector } from './DateSelector';
import { campRegistrationService } from '@/services/campRegistrationService';
import { qrCodeService } from '@/services/qrCodeService';
import { leadsService } from '@/services/leadsService';
import { invoiceService } from '@/services/invoiceService';
import type { CampRegistration } from '@/types/campRegistration';
import { scrollToFirstError } from '@/utils/scrollToError';
import { fillTamashaText, WeekendTamashaConfig } from '@/hooks/useWeekendTamashaConfig';
import { useCampDatesForLocation } from '@/hooks/useCampDatesForLocation';
import DynamicMedia from '@/components/content/DynamicMedia';
import { performSecurityChecks, recordSubmission } from '@/services/formSecurityService';
import { parseLocalDate } from '@/utils/dateUtils';
import { retainAvailableDates } from '@/utils/publishedProgramDates';
import {
  TAMASHA_CAMP_TYPE, TAMASHA_LOCATIONS, TAMASHA_PROGRAM_NAME, TamashaOption, buildTamashaChildBooking,
  isTamashaOptionBookable, tamashaAvailableDates, tamashaDayTotal, tamashaLocationLabel, tamashaOptionName,
  tamashaOptionsForLocation, toggleTamashaOption, validateTamashaDay,
  pruneTamashaAdults, tamashaAdultPrice, tamashaOptionAllowsAdult,
} from '@/utils/weekendTamasha';

const dayLabel = (date: string) => format(parseLocalDate(date), 'EEEE, MMM d');

const buildSchema = (options: TamashaOption[]) => {
  const childSchema = z.object({
    childName: z.string().trim().min(2, 'Child name must be at least 2 characters').max(100),
    childAge: z.string({ required_error: 'Please select child age' }).min(1, 'Please select child age'),
    selectedDates: z.array(z.string()).min(1, 'Select at least one date'),
    activities: z.record(z.array(z.string())).default({}),
    adults: z.record(z.array(z.string())).default({}),
    nannyRequired: z.boolean().default(false),
  });

  return z.object({
    parentName: z.string().trim().min(2, 'Parent name must be at least 2 characters').max(100),
    location: z.string().min(1, 'Please choose a location'),
    children: z.array(childSchema).min(1, 'At least one child is required'),
    emergencyContact: z.string().trim().min(10, 'Emergency contact must be at least 10 digits').max(100),
    altEmergencyContactName: z.string().trim().max(100).optional(),
    altEmergencyContact: z.string().trim().max(100).optional(),
    email: z.string().trim().email('Invalid email address').max(255),
    phone: z.string().trim().min(10, 'Phone number must be at least 10 digits').max(20),
    consent: z.boolean({ required_error: 'Please choose a photography & video preference', invalid_type_error: 'Please choose a photography & video preference' }),
    participationConsent: z.literal(true, { errorMap: () => ({ message: 'You must read and accept the participation form' }) }),
  }).superRefine((data, context) => {
    data.children.forEach((child, index) => {
      for (const date of child.selectedDates) {
        const problem = validateTamashaDay(child.activities?.[date] || [], options, data.location, child.adults?.[date] || []);
        if (problem) {
          context.addIssue({ code: z.ZodIssueCode.custom, path: ['children', index, 'activities'], message: `${dayLabel(date)}: ${problem}` });
          return;
        }
      }
    });
  });
};

type WeekendTamashaFormData = z.infer<ReturnType<typeof buildSchema>>;

const emptyChild = () => ({ childName: '', childAge: '', selectedDates: [] as string[], activities: {} as Record<string, string[]>, adults: {} as Record<string, string[]>, nannyRequired: false });

interface WeekendTamashaProgramProps {
  config: WeekendTamashaConfig;
  isLoading: boolean;
}

const WeekendTamashaProgram: React.FC<WeekendTamashaProgramProps> = ({ config, isLoading: configLoading }) => {
  const { isSignedIn, isLoading: authLoading, profile: clientProfile } = useClientAuth();
  const [showBenefitsDialog, setShowBenefitsDialog] = useState(false);
  const [autoFilledFields, setAutoFilledFields] = useState<Set<string>>(new Set());
  const [submitType, setSubmitType] = useState<'register' | 'pay'>('register');
  const submitActionRef = React.useRef<'register' | 'pay'>('register');
  const [registrationType, setRegistrationType] = useState<'online_only' | 'online_paid'>('online_only');
  const [showQRModal, setShowQRModal] = useState(false);
  const [registrationResult, setRegistrationResult] = useState<CampRegistration | null>(null);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>('');

  const options = config.options;
  const formText = resolveProgramFormText("weekend-tamasha", config.formConfig.text);
  const schema = useMemo(() => buildSchema(options), [options]);

  const {
    register, handleSubmit, setValue, watch, getValues, control, reset,
    formState: { errors, isSubmitting },
  } = useForm<WeekendTamashaFormData>({
    resolver: zodResolver(schema),
    defaultValues: { consent: undefined, location: TAMASHA_LOCATIONS[0].value, children: [emptyChild()] },
  });

  const { fields, append, remove } = useFieldArray({ control, name: 'children' });
  const watchChildren = watch('children');
  const watchConsent = watch('consent');
  const selectedLocation = watch('location');

  const { dates: publishedDates, isLoading: datesLoading } = useCampDatesForLocation(
    TAMASHA_CAMP_TYPE, selectedLocation, [], { calendarOnly: true },
  );
  // Published weekend days first; weekends with nothing published fall back to Sat and Sun.
  const availableDates = useMemo(() => tamashaAvailableDates(publishedDates), [publishedDates]);
  const locationOptions = useMemo(() => tamashaOptionsForLocation(options, selectedLocation), [options, selectedLocation]);

  // Past or withdrawn dates, and activities the venue or price list no longer offers, never stay selected or charged.
  useEffect(() => {
    if (datesLoading) return;
    getValues('children').forEach((child, index) => {
      const selected = child.selectedDates || [];
      const retained = retainAvailableDates(selected, availableDates);
      if (retained.length !== selected.length) {
        setValue(`children.${index}.selectedDates`, retained, { shouldValidate: true, shouldDirty: true });
      }
      const activities = child.activities || {};
      const cleaned: Record<string, string[]> = {};
      retained.forEach((date) => {
        cleaned[date] = (activities[date] || []).filter((id) => locationOptions.some((option) => option.id === id && isTamashaOptionBookable(option)));
      });
      if (JSON.stringify(cleaned) !== JSON.stringify(activities)) {
        setValue(`children.${index}.activities`, cleaned, { shouldDirty: true });
      }
    });
  }, [availableDates, datesLoading, locationOptions, getValues, setValue]);

  useEffect(() => {
    if (authLoading) return;
    if (isSignedIn) { setShowBenefitsDialog(false); return; }
    if (!sessionStorage.getItem('benefits_dialog_dismissed')) {
      const timer = setTimeout(() => setShowBenefitsDialog(true), 4000);
      return () => clearTimeout(timer);
    }
  }, [isSignedIn, authLoading]);

  useEffect(() => {
    if (clientProfile && isSignedIn) {
      const filled = new Set<string>();
      if (clientProfile.full_name) { setValue('parentName', clientProfile.full_name); filled.add('parentName'); }
      if (clientProfile.email) { setValue('email', clientProfile.email); filled.add('email'); }
      if (clientProfile.phone) { setValue('phone', clientProfile.phone); filled.add('phone'); }
      setAutoFilledFields(filled);
    }
  }, [clientProfile, isSignedIn, setValue]);

  const defaultDayChoice = useCallback(() => {
    const tamasha = locationOptions.find((option) => option.kind === 'tamasha' && isTamashaOptionBookable(option));
    return tamasha ? [tamasha.id] : [];
  }, [locationOptions]);

  const handleDatesChange = useCallback((childIndex: number, dates: string[]) => {
    const current = getValues(`children.${childIndex}.activities`) || {};
    const next: Record<string, string[]> = {};
    // A newly picked day starts on the themed Tamasha; parents can switch to stations.
    dates.forEach((date) => { next[date] = current[date] ?? defaultDayChoice(); });
    setValue(`children.${childIndex}.selectedDates`, dates, { shouldDirty: true });
    setValue(`children.${childIndex}.activities`, next, { shouldDirty: true });
    const adults = getValues(`children.${childIndex}.adults`) || {};
    setValue(`children.${childIndex}.adults`, Object.fromEntries(dates.filter((date) => adults[date]).map((date) => [date, adults[date]])), { shouldDirty: true });
  }, [getValues, setValue, defaultDayChoice]);

  const handleOptionToggle = useCallback((childIndex: number, date: string, optionId: string) => {
    const current = getValues(`children.${childIndex}.activities`) || {};
    const chosen = toggleTamashaOption(current[date] || [], optionId, options);
    // An adult can only join what the child is doing, so removed activities drop their adult.
    const adults = getValues(`children.${childIndex}.adults`) || {};
    setValue(`children.${childIndex}.adults`, { ...adults, [date]: pruneTamashaAdults(adults[date], chosen, options) }, { shouldDirty: true });
    setValue(`children.${childIndex}.activities`, { ...current, [date]: chosen }, { shouldDirty: true, shouldValidate: !!errors.children });
  }, [getValues, setValue, options, errors.children]);

  const handleAdultToggle = useCallback((childIndex: number, date: string, optionId: string, joining: boolean) => {
    const adults = getValues(`children.${childIndex}.adults`) || {};
    const current = (adults[date] || []).filter((id) => id !== optionId);
    setValue(`children.${childIndex}.adults`, { ...adults, [date]: joining ? [...current, optionId] : current }, { shouldDirty: true, shouldValidate: !!errors.children });
  }, [getValues, setValue, errors.children]);

  const handleLocationChange = (location: string) => {
    setValue('location', location, { shouldDirty: true, shouldValidate: true });
    getValues('children').forEach((_, index) => {
      setValue(`children.${index}.selectedDates`, [], { shouldDirty: true });
      setValue(`children.${index}.activities`, {}, { shouldDirty: true });
      setValue(`children.${index}.adults`, {}, { shouldDirty: true });
    });
  };

  const handleConsentChange = useCallback((checked: boolean) => {
    setValue('consent', checked, { shouldDirty: true });
  }, [setValue]);

  const getChildPrice = (childIndex: number) => {
    const child = watchChildren[childIndex];
    return (child?.selectedDates || []).reduce((sum, date) => sum + tamashaDayTotal(child?.activities?.[date] || [], options, child?.adults?.[date] || []), 0);
  };
  // Not memoised: react-hook-form mutates nested arrays in place.
  const totalAmount = watchChildren.reduce((total, _, index) => total + getChildPrice(index), 0);

  const onSubmit = async (data: WeekendTamashaFormData) => {
    if (datesLoading || data.children.some((child) =>
      retainAvailableDates(child.selectedDates, availableDates).length !== child.selectedDates.length
    )) {
      toast.error('Session dates have changed or are still loading. Please check your selected dates.');
      return;
    }

    const securityCheck = await performSecurityChecks(data, TAMASHA_CAMP_TYPE);
    if (!securityCheck.allowed) {
      toast.error(securityCheck.message || 'Submission blocked. Please try again later.');
      return;
    }

    try {
      const bookings = data.children.map((child) => buildTamashaChildBooking(
        Object.fromEntries(child.selectedDates.map((date) => [date, child.activities?.[date] || []])), options,
        Object.fromEntries(child.selectedDates.map((date) => [date, child.adults?.[date] || []])),
      ));
      const bookingTotal = bookings.reduce((sum, booking) => sum + booking.price, 0);
      const children = data.children.map((child, index) => ({
        childName: child.childName,
        dateOfBirth: '',
        ageRange: child.childAge,
        specialNeeds: child.nannyRequired ? 'Accompanied by Nanny/Carer' : '',
        ...bookings[index],
      }));

      const registrationData = {
        camp_type: TAMASHA_CAMP_TYPE,
        parent_name: data.parentName,
        email: data.email,
        phone: data.phone,
        emergency_contact: [
          data.emergencyContact,
          data.altEmergencyContact
            ? `Alternate: ${data.altEmergencyContactName || 'Not specified'} - ${data.altEmergencyContact}`
            : null,
        ].filter(Boolean).join(' | '),
        location: data.location,
        children,
        total_amount: bookingTotal,
        payment_status: 'unpaid' as const,
        payment_method: 'pending' as const,
        registration_type: 'online_only' as const,
        qr_code_data: '',
        consent_given: data.consent,
        participation_consent_given: data.participationConsent === true,
        participation_consent_at: data.participationConsent === true ? new Date().toISOString() : null,
        status: 'active' as const,
      };

      registrationData.qr_code_data = qrCodeService.generateQRCodeData(`WT-${Date.now()}`);

      const result = await campRegistrationService.createRegistration(registrationData);
      const qrCodeUrl = await qrCodeService.generateQRCode(result.qr_code_data);

      // The booking is saved; nothing after this point may fail the registration.
      try {
        await leadsService.createLead({
          full_name: data.parentName,
          email: data.email,
          phone: data.phone,
          program_type: TAMASHA_CAMP_TYPE,
          program_name: TAMASHA_PROGRAM_NAME,
          form_data: data,
          source: 'website',
        });
      } catch (leadError) {
        console.error('Failed to capture Weekend Tamasha lead:', leadError);
      }

      try {
        await invoiceService.createFromRegistration({
          id: result.id,
          type: 'camp',
          parentName: data.parentName,
          email: data.email,
          programName: TAMASHA_PROGRAM_NAME,
          totalAmount: bookingTotal,
          children: children.map((child) => ({
            childName: child.childName,
            price: child.price,
            selectedDates: child.selectedDates,
          })),
        });
      } catch (invoiceError) {
        console.error('Failed to create Weekend Tamasha invoice:', invoiceError);
      }

      try {
        const { supabase } = await import('@/integrations/supabase/client');
        const { error: emailError } = await supabase.functions.invoke('send-confirmation-email', {
          body: {
            email: data.email,
            programType: TAMASHA_CAMP_TYPE,
            registrationDetails: {
              parentName: data.parentName,
              campTitle: TAMASHA_PROGRAM_NAME,
              campType: TAMASHA_CAMP_TYPE,
              registrationId: result.id,
              location: data.location,
              locationLabel: tamashaLocationLabel(data.location),
              children: children.map((child) => ({
                childName: child.childName,
                ageRange: child.ageRange,
                selectedDates: child.selectedDates,
                selectedSessions: {},
                selectedActivities: child.selectedActivities,
                specialNeeds: child.specialNeeds,
                price: child.price,
              })),
            },
            invoiceDetails: { totalAmount: bookingTotal, paymentMethod: 'pending' },
          },
        });
        if (emailError) console.error('Weekend Tamasha confirmation email error:', emailError);
      } catch (emailError) {
        console.error('Failed to send Weekend Tamasha confirmation email:', emailError);
      }

      setRegistrationResult(result);
      setQrCodeDataUrl(qrCodeUrl);
      toast.success(config.messages.registrationSuccess);
      await recordSubmission(data, TAMASHA_CAMP_TYPE);
      reset({ consent: undefined, location: data.location, children: [emptyChild()] });

      const buttonType = submitActionRef.current || submitType;
      if (buttonType === 'pay') {
        try {
          const { supabase } = await import('@/integrations/supabase/client');
          const { openPaystackCheckout, generatePaystackReference } = await import('@/lib/paystack');
          const reference = generatePaystackReference('AMU');
          await openPaystackCheckout({
            email: data.email,
            amountKES: bookingTotal,
            reference,
            metadata: {
              registrationId: result.id,
              registrationNumber: result.registration_number,
              parentName: data.parentName,
              programName: TAMASHA_PROGRAM_NAME,
            },
            onSuccess: async (ref) => {
              try {
                const { data: verifyData, error: verifyErr } = await supabase.functions.invoke(
                  'paystack-verify',
                  { body: { reference: ref, registrationId: result.id } }
                );
                if (verifyErr) throw verifyErr;
                if (!verifyData?.success) throw new Error(verifyData?.error || 'Verification failed');
                toast.success('Payment received. Thank you!');
                setRegistrationType('online_paid');
              } catch (e) {
                console.error('Verify error:', e);
                toast.error(`Payment processed but verification failed. Reference: ${ref}`);
              } finally {
                setShowQRModal(true);
              }
            },
            onClose: () => {
              toast.info('Payment cancelled. You can complete it later from My Registrations.');
              setRegistrationType('online_only');
              setShowQRModal(true);
            },
          });
        } catch (e) {
          console.error('Paystack init error:', e);
          toast.error('Could not start online payment. Please try again from My Registrations.');
          setRegistrationType('online_only');
          setShowQRModal(true);
        }
      } else {
        setRegistrationType('online_only');
        setShowQRModal(true);
      }
    } catch (error) {
      console.error('Registration error:', error);
      toast.error(config.messages.registrationError);
    }
  };

  if (configLoading) {
    return <RegistrationPageSkeleton />;
  }

  const priceText = (option: TamashaOption) =>
    isTamashaOptionBookable(option) ? `${config.currency} ${option.price.toLocaleString()}` : 'Pay on the day';

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto px-4 py-8">
        <div className="mb-8">
          <Link to="/" className="inline-flex items-center gap-2 text-primary hover:text-primary/80 font-medium">
            <ArrowLeft size={20} />
            Back to Home
          </Link>
        </div>

        <div className="grid lg:grid-cols-2 gap-12 items-start">
          {/* Program Information */}
          <div className="space-y-8 min-w-0">
            <div>
              <div className="flex items-center gap-3 mb-4">
                <div className="bg-primary/10 rounded-full p-3">
                  <PartyPopper className="w-8 h-8 text-primary" />
                </div>
                <div>
                  <h1 className="text-3xl md:text-4xl font-bold text-primary">{config.title}</h1>
                  <p className="text-lg text-muted-foreground">{config.subtitle}</p>
                </div>
              </div>
              {config.description && (
                <p className="text-lg text-muted-foreground leading-relaxed">{fillTamashaText(config.description, options)}</p>
              )}
            </div>

            <div className="relative h-80 rounded-2xl overflow-hidden">
              <DynamicMedia
                mediaUrl={config.featuredImage}
                mediaType={config.mediaType}
                altText={config.imageAlt}
                fallbackImage={adventureImage}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
            </div>

            {config.gallery.some((photo) => photo.url) && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {config.gallery.filter((photo) => photo.url).map((photo, index) => (
                  <img key={index} src={photo.url} alt={photo.alt} loading="lazy" className="w-full h-40 object-cover rounded-2xl" />
                ))}
              </div>
            )}

            <Card className="p-6">
              <h2 className="text-2xl font-bold text-primary mb-4 flex items-center gap-2">
                <Info className="w-6 h-6" />
                Quick Facts
              </h2>
              <dl className="grid sm:grid-cols-2 gap-4">
                {config.quickFacts.map((fact, index) => (
                  <div key={index} className="p-4 rounded-lg bg-accent/30">
                    <dt className="text-sm text-muted-foreground">{fact.label}</dt>
                    <dd className="font-medium">{fillTamashaText(fact.value, options)}</dd>
                  </div>
                ))}
              </dl>
            </Card>

            <Card className="p-6">
              <h2 className="text-2xl font-bold text-primary mb-4">Prices</h2>
              <ul className="divide-y divide-border">
                {options.map((option) => (
                  <li key={option.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                    <div className="min-w-0">
                      <span className="font-medium">{tamashaOptionName(option)}</span>
                      <span className="block text-sm text-muted-foreground">
                        {option.locations.map(tamashaLocationLabel).join(' · ')}
                      </span>
                    </div>
                    <span className="font-semibold text-primary whitespace-nowrap">{priceText(option)}</span>
                  </li>
                ))}
              </ul>
            </Card>

            <Card className="p-6">
              <h2 className="text-2xl font-bold text-primary mb-6 flex items-center gap-2">
                <Clock className="w-6 h-6" />
                How the 3-Hour Tamasha Works
              </h2>
              <ol className="space-y-4">
                {config.howItWorks.map((step, index) => (
                  <li key={index} className="flex gap-4 p-4 rounded-lg bg-accent/30">
                    <div className="text-primary font-semibold min-w-[28px]">{index + 1}.</div>
                    <div className="flex-1">
                      <h3 className="font-medium">{step.title}</h3>
                      <p className="text-sm text-muted-foreground">{fillTamashaText(step.description, options)}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </Card>

            <Card className="p-6">
              <h2 className="text-2xl font-bold text-primary mb-4 flex items-center gap-2">
                <MapPin className="w-6 h-6" />
                Our Three Locations
              </h2>
              <ul className="space-y-4">
                {config.venues.map((venue, index) => (
                  <li key={index}>
                    <h3 className="font-medium">{venue.title}</h3>
                    <p className="text-sm text-muted-foreground">{venue.description}</p>
                  </li>
                ))}
              </ul>
            </Card>

            <Card className="p-6 bg-primary/5">
              <h2 className="text-2xl font-bold text-primary mb-2 flex items-center gap-2">
                <Sparkles className="w-6 h-6" />
                This Weekend's Theme
              </h2>
              {config.thisWeekend.theme ? (
                <p className="text-xl font-semibold">{config.thisWeekend.theme}</p>
              ) : (
                <p className="text-muted-foreground">This weekend's theme will be announced here.</p>
              )}
              {config.thisWeekend.description && (
                <p className="text-muted-foreground mt-1">{config.thisWeekend.description}</p>
              )}
            </Card>

            {(config.yearThemes.length > 0 || config.yearThemesIntro) && (
              <Card className="p-6">
                <h2 className="text-2xl font-bold text-primary mb-4 flex items-center gap-2">
                  <CalendarDays className="w-6 h-6" />
                  Themes for the Year
                </h2>
                {config.yearThemesIntro && <p className="text-muted-foreground mb-4">{config.yearThemesIntro}</p>}
                <ul className="grid sm:grid-cols-2 gap-3">
                  {config.yearThemes.map((item, index) => (
                    <li key={index} className="p-3 rounded-lg bg-accent/30">
                      <p className="text-sm text-muted-foreground">{item.period}</p>
                      <p className="font-medium">{item.theme}</p>
                      {item.description && <p className="text-sm text-muted-foreground">{item.description}</p>}
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            <Card className="p-6">
              <h2 className="text-2xl font-bold text-primary mb-4">Plan Your Visit</h2>
              <ol className="space-y-2 text-muted-foreground list-decimal pl-5">
                {config.planYourVisit.map((item, index) => <li key={index}>{fillTamashaText(item, options)}</li>)}
              </ol>
            </Card>

            <Card className="p-6">
              <h2 className="text-2xl font-bold text-primary mb-4">Good to Know</h2>
              <ul className="space-y-2 text-muted-foreground">
                {config.goodToKnow.map((item, index) => <li key={index}>• {fillTamashaText(item, options)}</li>)}
              </ul>
            </Card>

            {config.faqs.length > 0 && (
              <Card className="p-6">
                <h2 className="text-2xl font-bold text-primary mb-2">Questions Parents Ask</h2>
                <Accordion type="single" collapsible className="w-full">
                  {config.faqs.map((faq, index) => (
                    <AccordionItem key={index} value={`faq-${index}`}>
                      <AccordionTrigger className="text-left">{faq.question}</AccordionTrigger>
                      <AccordionContent className="text-muted-foreground">{fillTamashaText(faq.answer, options)}</AccordionContent>
                    </AccordionItem>
                  ))}
                </Accordion>
              </Card>
            )}

            <Card className="p-6">
              <h2 className="text-2xl font-bold text-primary mb-4">More from Amuse Kenya</h2>
              <ul className="space-y-2">
                <li>
                  Planning a celebration? See our <Link to="/group-activities/parties" className="text-primary font-medium underline underline-offset-4">Parties</Link>.
                </li>
                <li>
                  School holidays coming up? Explore our <Link to="/camps/summer" className="text-primary font-medium underline underline-offset-4">holiday camps</Link>.
                </li>
                <li>
                  Learning at home? Join our <Link to="/programs/homeschooling" className="text-primary font-medium underline underline-offset-4">Homeschooling</Link> programme.
                </li>
              </ul>
            </Card>
          </div>

          {/* Registration Form */}
          <Card className="p-8 lg:sticky lg:top-8 min-w-0">
            <h2 className="text-2xl font-bold text-primary mb-6">{formText.formHeading}</h2>

            <SignUpBenefitsDialog open={showBenefitsDialog} onOpenChange={setShowBenefitsDialog} />

            {!isSignedIn && !authLoading && (
              <div className="mb-6 p-3 rounded-lg bg-primary/5 border border-primary/20 flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">Sign in with Google</span> to auto-fill your details and save time
                </p>
                <GoogleSignInButton />
              </div>
            )}

            <form onSubmit={handleSubmit(onSubmit, scrollToFirstError)} className="space-y-6" noValidate>
              <div>
                <Label htmlFor="parentName" className="text-base font-medium">{formText.parentGuardianName}{autoFilledFields.has('parentName') && <AutoFilledBadge />}</Label>
                <Input id="parentName" {...register('parentName')} className="mt-2" placeholder={formText.enterYourFullNamePlaceholder} />
                {errors.parentName && <p className="text-destructive text-sm mt-1">{errors.parentName.message}</p>}
              </div>

              <div>
                <Label htmlFor="tamasha-location" className="text-base font-medium flex items-center gap-2">
                  <MapPin className="w-4 h-4" />
                  {formText.location} *
                </Label>
                <Select value={selectedLocation} onValueChange={handleLocationChange}>
                  <SelectTrigger id="tamasha-location" className="mt-2">
                    <SelectValue placeholder={formText.selectLocationPlaceholder} />
                  </SelectTrigger>
                  <SelectContent>
                    {TAMASHA_LOCATIONS.map((location) => (
                      <SelectItem key={location.value} value={location.value}>{location.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.location && <p className="text-destructive text-sm mt-1">{errors.location.message}</p>}
                <p className="text-sm text-muted-foreground mt-2">
                  Tigoni (Fig &amp; Olives): activities are paid per item on the day. No online booking.
                </p>
              </div>

              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label className="text-base font-medium">{formText.childrenInformation}</Label>
                  <Button type="button" onClick={() => append(emptyChild())} variant="outline" size="sm" className="gap-2">
                    <Plus className="h-4 w-4" />
                    {config.buttons.addChild}
                  </Button>
                </div>

                {fields.map((field, index) => {
                  const child = watchChildren[index];
                  const childDates = [...(child?.selectedDates || [])].sort();
                  return (
                    <Card key={field.id} className="p-4 space-y-4 border-2">
                      <div className="flex items-center justify-between">
                        <h3 className="font-semibold">{formText.childHeading} {index + 1}</h3>
                        {fields.length > 1 && (
                          <Button type="button" onClick={() => remove(index)} variant="ghost" size="sm" className="text-destructive hover:text-destructive" aria-label={`Remove child ${index + 1}`}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>

                      <div>
                        <Label htmlFor={`child-name-${index}`}>{formText.childSFullName}</Label>
                        <Input id={`child-name-${index}`} {...register(`children.${index}.childName`)} placeholder={formText.enterChildSFullNamePlaceholder} className="mt-2" />
                        {errors.children?.[index]?.childName && (
                          <p className="text-destructive text-sm mt-1">{errors.children[index]?.childName?.message}</p>
                        )}
                      </div>

                      <div>
                        <Label htmlFor={`child-age-${index}`}>{formText.ageRange}</Label>
                        <Controller
                          name={`children.${index}.childAge`}
                          control={control}
                          render={({ field: ageField }) => (
                            <Select onValueChange={ageField.onChange} value={ageField.value || undefined}>
                              <SelectTrigger id={`child-age-${index}`} className="mt-2">
                                <SelectValue placeholder={formText.selectAgeRangePlaceholder} />
                              </SelectTrigger>
                              <SelectContent>
                                {config.ageOptions.map((option) => (
                                  <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )}
                        />
                        {errors.children?.[index]?.childAge && (
                          <p className="text-destructive text-sm mt-1">{errors.children[index]?.childAge?.message}</p>
                        )}
                      </div>

                      <div>
                        {datesLoading ? (
                          <p role="status" className="text-sm text-muted-foreground">Loading weekend dates…</p>
                        ) : (
                          <DateSelector
                            availableDates={availableDates}
                            selectedDates={childDates}
                            onDatesChange={(dates) => handleDatesChange(index, dates)}
                            flatRate={0}
                            hidePricing
                            currency={config.currency}
                            label={formText.selectSaturdaysSundaysLabel}
                            initialVisibleWeeks={4}
                          />
                        )}
                        {errors.children?.[index]?.selectedDates && (
                          <p className="text-destructive text-sm mt-1">{errors.children[index]?.selectedDates?.message}</p>
                        )}
                      </div>

                      {childDates.length > 0 && (
                        <div className="space-y-3" data-field={`children.${index}.activities`}>
                          <Label className="text-sm font-medium">{formText.activityQuestion.replace('{child}', child?.childName?.trim() || formText.unnamedChild)}</Label>
                          <p className="text-xs text-muted-foreground">For each day, choose the 3-hour Tamasha or one or more single stations. An adult can join on archery, painting and trampoline.</p>
                          {childDates.map((date) => {
                            const chosen = child?.activities?.[date] || [];
                            const adultChosen = child?.adults?.[date] || [];
                            return (
                              <div key={date} className="rounded-lg border border-border p-3 space-y-2" role="group" aria-label={`Activities for ${dayLabel(date)}`}>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-sm font-semibold">{dayLabel(date)}</span>
                                  <Badge variant="secondary">{config.currency} {tamashaDayTotal(chosen, options, adultChosen).toLocaleString()}</Badge>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  {locationOptions.map((option) => {
                                    const bookable = isTamashaOptionBookable(option);
                                    const isSelected = chosen.includes(option.id);
                                    const adultId = `adult-${index}-${date}-${option.id}`;
                                    return (
                                      <div key={option.id} className="space-y-1.5">
                                      <Button
                                        type="button"
                                        variant="outline"
                                        role="checkbox"
                                        aria-checked={isSelected}
                                        disabled={!bookable}
                                        onClick={() => handleOptionToggle(index, date, option.id)}
                                        className={`h-auto w-full justify-between gap-2 whitespace-normal text-left font-normal p-2.5 ${isSelected ? 'bg-primary/10 border-primary' : 'bg-background hover:bg-muted/50 border-border'}`}
                                      >
                                        <span className="min-w-0">
                                          <span className="block text-sm font-medium text-foreground">{option.label}</span>
                                          {option.detail && <span className="block text-xs text-muted-foreground">{option.detail}</span>}
                                        </span>
                                        <span className="text-xs font-semibold text-primary whitespace-nowrap">{priceText(option)}</span>
                                      </Button>
                                      {isSelected && bookable && tamashaOptionAllowsAdult(option) && (
                                        <div className="flex items-center justify-between gap-2 pl-3 pr-2.5">
                                          <div className="flex items-center gap-2 min-w-0">
                                            <Checkbox
                                              id={adultId}
                                              checked={adultChosen.includes(option.id)}
                                              onCheckedChange={(value) => handleAdultToggle(index, date, option.id, value === true)}
                                            />
                                            <Label htmlFor={adultId} className="text-xs font-normal">{config.buttons.adultJoining}</Label>
                                          </div>
                                          <span className="text-xs font-semibold text-primary whitespace-nowrap">+ {config.currency} {tamashaAdultPrice(option).toLocaleString()}</span>
                                        </div>
                                      )}
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                          {errors.children?.[index]?.activities && (
                            <p className="text-destructive text-sm" role="alert">
                              {(errors.children[index]?.activities as { message?: string })?.message}
                            </p>
                          )}
                          <div className="flex items-center justify-between rounded-lg bg-primary/5 border border-primary/20 p-3">
                            <span className="text-sm font-medium">Total for this child:</span>
                            <span className="text-lg font-bold text-primary">{config.currency} {getChildPrice(index).toLocaleString()}</span>
                          </div>
                        </div>
                      )}

                      <div className="bg-accent/30 p-4 rounded-lg">
                        <div className="flex items-center space-x-3">
                          <Controller
                            name={`children.${index}.nannyRequired`}
                            control={control}
                            render={({ field: nannyField }) => (
                              <Checkbox id={`nanny-${index}`} checked={!!nannyField.value} onCheckedChange={(value) => nannyField.onChange(value === true)} />
                            )}
                          />
                          <Label htmlFor={`nanny-${index}`} className="text-base">{formText.isTheChildAccompaniedByANannyOrCarerOptional}</Label>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>

              <div className="space-y-4">
                <div>
                  <Label htmlFor="emergencyContact" className="text-base font-medium">{formText.emergencyContactNamePhone}</Label>
                  <Input id="emergencyContact" {...register('emergencyContact')} className="mt-2" placeholder={formText.enterEmergencyContactDetailsPlaceholder} />
                  {errors.emergencyContact && <p className="text-destructive text-sm mt-1">{errors.emergencyContact.message}</p>}
                </div>

                <div className="rounded-lg border border-border bg-muted/40 p-4">
                  <p className="text-sm text-muted-foreground">
                    Optional: add a second emergency contact in case we cannot reach the first one.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-3">
                    <div>
                      <Label htmlFor="altEmergencyContactName" className="text-base font-medium">{formText.alternateContactName}</Label>
                      <Input id="altEmergencyContactName" {...register('altEmergencyContactName')} className="mt-2" placeholder={formText.alternateContactNamePlaceholder} />
                      {errors.altEmergencyContactName && <p className="text-destructive text-sm mt-1">{errors.altEmergencyContactName.message}</p>}
                    </div>
                    <div>
                      <Label htmlFor="altEmergencyContact" className="text-base font-medium">{formText.alternateContactNumber}</Label>
                      <Input id="altEmergencyContact" {...register('altEmergencyContact')} className="mt-2" placeholder={formText.eG072200000childrenCountPlaceholder} />
                      {errors.altEmergencyContact && <p className="text-destructive text-sm mt-1">{errors.altEmergencyContact.message}</p>}
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="email" className="text-base font-medium">{formText.emailAddress}{autoFilledFields.has('email') && <AutoFilledBadge />}</Label>
                  <Input id="email" type="email" {...register('email')} className="mt-2" placeholder={formText.yourEmailExampleComPlaceholder} />
                  {errors.email && <p className="text-destructive text-sm mt-1">{errors.email.message}</p>}
                </div>
                <div>
                  <Label htmlFor="phone" className="text-base font-medium">{formText.phoneNumber}{autoFilledFields.has('phone') && <AutoFilledBadge />}</Label>
                  <Input id="phone" {...register('phone')} className="mt-2" placeholder={formText.phonePlaceholder} />
                  {errors.phone && <p className="text-destructive text-sm mt-1">{errors.phone.message}</p>}
                </div>
              </div>

              <Controller
                name="participationConsent"
                control={control}
                render={({ field: consentField }) => (
                  <ParticipationConsentDialog
                    checked={consentField.value === true}
                    onCheckedChange={(value) => consentField.onChange(value ? true : undefined)}
                    error={errors.participationConsent?.message}
                    variant="child"
                    eventName={TAMASHA_PROGRAM_NAME}
                  />
                )}
              />

              <ConsentDialog checked={watchConsent} onCheckedChange={handleConsentChange} error={errors.consent?.message} />

              <RefundPolicyDialog />

              <div className="bg-primary/10 rounded-lg p-6 text-center" aria-live="polite">
                <p className="text-sm text-muted-foreground mb-2">Total Amount</p>
                <p className="text-3xl font-bold text-primary" data-testid="tamasha-total">
                  {config.currency} {totalAmount.toLocaleString()}
                </p>
              </div>

              <PaymentGatewayPlaceholder />

              {config.payOnDay && (
                <div className="rounded-lg border border-border bg-muted/40 p-4 flex gap-3">
                  <Smartphone className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                  <div>
                    <p className="font-medium">Paying on the day?</p>
                    <p className="text-sm text-muted-foreground whitespace-pre-line">{config.payOnDay}</p>
                  </div>
                </div>
              )}

              <div className="space-y-4">
                <p className="text-center text-muted-foreground text-sm">{config.messages.chooseOption}</p>
                <div className="grid gap-3">
                  <Button
                    type="submit"
                    variant="outline"
                    size="lg"
                    onClick={() => { submitActionRef.current = 'register'; setSubmitType('register'); }}
                    disabled={isSubmitting}
                    className="w-full"
                  >
                    {config.buttons.registerOnly}
                  </Button>
                  <Button
                    type="submit"
                    size="lg"
                    onClick={() => { submitActionRef.current = 'pay'; setSubmitType('pay'); }}
                    disabled={isSubmitting}
                    className="w-full"
                  >
                    {config.buttons.registerAndPay}
                  </Button>
                </div>
              </div>
            </form>
          </Card>
        </div>

        {registrationResult && (
          <QRCodeDownloadModal
            open={showQRModal}
            onOpenChange={setShowQRModal}
            registration={registrationResult}
            qrCodeDataUrl={qrCodeDataUrl}
            registrationType={registrationType}
          />
        )}
      </div>
    </div>
  );
};

export default WeekendTamashaProgram;
