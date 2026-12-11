import { resolveProgramFormText } from "@/lib/programFormText";
import React, { useState, useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useClientAuth } from "@/hooks/useClientAuth";
import SignUpBenefitsDialog from "@/components/SignUpBenefitsDialog";
import GoogleSignInButton from "@/components/GoogleSignInButton";
import AutoFilledBadge from "@/components/ui/AutoFilledBadge";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { toast } from "sonner";
import { PartyPopper, ArrowLeft, CheckCircle, Building, School, Heart, Download, AlertTriangle } from "lucide-react";
import { Link } from "react-router-dom";
import adventureImage from "@/assets/adventure.jpg";
import DatePickerField from "./DatePickerField";
import { RefundPolicyDialog } from "./RefundPolicyDialog";
import { ParticipationConsentDialog } from "./ParticipationConsentDialog";
import { leadsService } from "@/services/leadsService";
import { performSecurityChecks, recordSubmission } from "@/services/formSecurityService";
import { useTeamBuildingPageConfig } from "@/hooks/useTeamBuildingPageConfig";
import DynamicMedia from "@/components/content/DynamicMedia";
import SEOHead from "@/components/SEOHead";
import RegistrationPageSkeleton from "@/components/skeletons/RegistrationPageSkeleton";
import {
  CUSTOM_LOCATION_MAX,
  OTHER_LOCATION,
  customLocationError,
  locationDisplay,
  normalizeCustomLocation,
  parseCount,
} from "@/utils/eventBookingDetails";
import {
  TB_FORMAT_LABELS,
  TB_INCLUDED_ADDONS,
  TB_PROGRAMME_IDS,
  TB_QUOTED_EXTRAS,
  TeamBuildingPricing,
  dateKey,
  estimateTeamBuilding,
  formatKes,
  generateTbQuoteNumber,
  tbAddOnLabel,
  tbEarliestDate,
  tbExtraLabel,
  tbPackage,
  tbPackageAllowedAt,
  tbTierLabel,
  tbRuleErrors,
  tbVenue,
} from "@/utils/teamBuilding";
import { parseLocalDate } from "@/utils/dateUtils";
import { teamBuildingLockService } from "@/services/teamBuildingLockService";
import { TB_DATE_LOCKED, TB_DATE_LOCKED_MESSAGE } from "@/services/programRegistrationService";

const AGE_RANGES = ["3-below", "4-6", "7-10", "11-13", "14-17", "18+"] as const;
const todayKey = () => dateKey(new Date());

/** The rules depend on the rates saved in the editor, so the schema is built from them. */
const buildSchema = (pricing: TeamBuildingPricing) =>
  z
    .object({
      organisation: z.string().trim().min(2, "Organisation name is required").max(150),
      contactPerson: z.string().trim().min(2, "Contact person is required").max(100),
      groupSize: z.string().trim().min(1, "Group size is required"),
      childrenNumber: z.string().trim().optional(),
      ageRange: z.enum(AGE_RANGES).optional(),
      package: z.string({ required_error: "Please select a package" }).refine((v) => !!tbPackage(pricing, v), "Please select a package"),
      includedAddOn: z.string().optional(),
      format: z.enum(["2-3-hours", "half-day", "full-day", "overnight"], {
        errorMap: () => ({ message: "Please select a format" }),
      }),
      location: z.string({ required_error: "Please select a venue" }).refine((v) => !!tbVenue(pricing, v), "Please select a venue"),
      customLocation: z.string().max(CUSTOM_LOCATION_MAX).optional(),
      programme: z.enum(TB_PROGRAMME_IDS, { errorMap: () => ({ message: "Please select a programme" }) }),
      teamChangeNote: z
        .string()
        .trim()
        .min(5, "Tell us in a sentence what has changed in the team")
        .max(1000, "Keep this under 1,000 characters"),
      eventDate: z.date({ required_error: "Event date is required" }),
      extras: z.array(z.string()).default([]),
      decor: z.boolean().default(false),
      catering: z.boolean().default(false),
      email: z.string().trim().email("Invalid email address").max(255),
      phone: z.string().trim().min(1, "Phone number is required").max(20),
      consent: z.boolean().default(false),
      participationConsent: z.literal(true, {
        errorMap: () => ({ message: "You must read and accept the participation form" }),
      }),
    })
    .superRefine((data, ctx) => {
      const issue = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message, path: [path] });
      const rules = tbRuleErrors(
        { venue: data.location, package: data.package, includedAddOn: data.includedAddOn, format: data.format, groupSize: data.groupSize, extras: data.extras, programme: data.programme },
        pricing,
      );
      if (rules.package) issue("package", rules.package);
      if (rules.includedAddOn) issue("includedAddOn", rules.includedAddOn);
      if (rules.groupSize) issue("groupSize", rules.groupSize);
      if (rules.format) issue("format", rules.format);
      if (rules.extras) issue("extras", rules.extras);
      const children = data.childrenNumber ? parseCount(data.childrenNumber) : 0;
      if (children === null) issue("childrenNumber", "Enter the number of children as a whole number");
      else if (children > (parseCount(data.groupSize) ?? 0)) issue("childrenNumber", "Children cannot exceed the group size");
      const venue = customLocationError(data.location, data.customLocation);
      if (venue) issue("customLocation", venue);
      if (data.eventDate) {
        const day = dateKey(data.eventDate);
        if (day < todayKey()) issue("eventDate", "Please choose a future date");
        else if (day < tbEarliestDate(todayKey(), data.format, pricing)) {
          issue("eventDate", "Overnight programmes need 4 to 6 weeks' notice. Please choose a later date.");
        }
      }
    });

type TeamBuildingFormData = z.infer<ReturnType<typeof buildSchema>>;

const audienceIcons = [<Building className="w-6 h-6" />, <School className="w-6 h-6" />, <Heart className="w-6 h-6" />];

interface BookingResult {
  kind: "enquiry" | "paid" | "conflict" | "payment-issue";
  quoteNumber: string;
  message?: string;
  qrCodeDataUrl?: string;
  row: Record<string, unknown>;
}

const SITE = "https://amusekenya.co.ke";
const PAGE_URL = `${SITE}/group-activities/team-building`;

const functionErrorMessage = async (error: unknown): Promise<string> => {
  const failure = error as { message?: string; context?: { json?: () => Promise<{ error?: unknown }> } } | null;
  try {
    const body = await failure?.context?.json?.();
    if (body?.error) return String(body.error);
  } catch {
    // The response had no readable body; fall through to the generic message.
  }
  return failure?.message || "Verification failed";
};

const TeamBuildingProgram = () => {
  const { isSignedIn, isLoading: authLoading, profile: clientProfile } = useClientAuth();
  const [showBenefitsDialog, setShowBenefitsDialog] = useState(false);
  const [autoFilledFields, setAutoFilledFields] = useState<Set<string>>(new Set());
  const { config: cmsConfig, isLoading, refresh } = useTeamBuildingPageConfig();
  const formText = resolveProgramFormText("team-building", cmsConfig?.formConfig?.text);
  const [result, setResult] = useState<BookingResult | null>(null);
  const submitActionRef = useRef<"book" | "pay">("book");

  // Listen for CMS updates
  useEffect(() => {
    const handleCMSUpdate = () => refresh?.();
    window.addEventListener("cms-content-updated", handleCMSUpdate);
    return () => window.removeEventListener("cms-content-updated", handleCMSUpdate);
  }, [refresh]);

  const pricing = cmsConfig?.pricing;
  const schema = useMemo(() => (pricing ? buildSchema(pricing) : null), [pricing]);

  const {
    register,
    handleSubmit,
    setValue,
    setError,
    control,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<TeamBuildingFormData>({
    resolver: (values, context, options) =>
      schema ? zodResolver(schema)(values, context, options) : { values: {}, errors: {} },
    defaultValues: {
      extras: [],
      childrenNumber: "0",
      decor: false,
      catering: false,
      consent: false,
    },
  });

  const selectedLocation = watch("location");
  const selectedFormat = watch("format");
  const selectedPackage = watch("package");
  const includedAddOn = watch("includedAddOn");
  const selectedProgramme = watch("programme");
  const selectedExtras = watch("extras") || [];
  const groupSizeText = watch("groupSize");
  const decor = watch("decor");
  const catering = watch("catering");
  const eventDate = watch("eventDate");

  const venue = pricing ? tbVenue(pricing, selectedLocation) : null;
  const pkg = pricing ? tbPackage(pricing, selectedPackage) : null;
  const groupSize = parseCount(groupSizeText);
  const estimate = useMemo(
    () =>
      pricing
        ? estimateTeamBuilding(
            { venue: selectedLocation, package: selectedPackage, includedAddOn, format: selectedFormat, groupSize: groupSizeText, extras: selectedExtras, decor, catering },
            pricing,
          )
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pricing, selectedLocation, selectedPackage, includedAddOn, selectedFormat, groupSizeText, selectedExtras.join("|"), decor, catering],
  );
  const liveRules = pricing
    ? tbRuleErrors(
        { venue: selectedLocation, package: selectedPackage, includedAddOn, format: selectedFormat, groupSize: groupSizeText || "0", extras: selectedExtras, programme: selectedProgramme },
        pricing,
      )
    : {};

  // The package sets the length: a single day length is filled in, an unsuitable one is cleared.
  useEffect(() => {
    if (!pkg) return;
    if (!selectedFormat || !pkg.formats.includes(selectedFormat)) {
      const dayFormats = pkg.formats.filter((f) => f !== "overnight");
      if (dayFormats.length === 1) setValue("format", dayFormats[0] as TeamBuildingFormData["format"], { shouldValidate: true });
      else if (selectedFormat) setValue("format", undefined as unknown as TeamBuildingFormData["format"], { shouldValidate: false });
    }
    if (!pkg.includesAddOn && includedAddOn) setValue("includedAddOn", undefined, { shouldValidate: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pkg?.key]);

  // Locked days for the chosen venue. The database re-checks on submit, so a stale list cannot double-book.
  const { data: lockedDates = [], refetch: refetchLocked } = useQuery({
    queryKey: ["team-building-unavailable-dates", selectedLocation || ""],
    queryFn: () => teamBuildingLockService.getUnavailableDates(selectedLocation),
    enabled: !!selectedLocation,
    staleTime: 60_000,
  });
  const lockedKeys = useMemo(() => new Set(lockedDates.map(dateKey)), [lockedDates]);
  const minDate = pricing ? parseLocalDate(tbEarliestDate(todayKey(), selectedFormat, pricing)) : new Date();

  // A date picked for one venue or format may not be available for another.
  useEffect(() => {
    if (!eventDate || !pricing) return;
    const day = dateKey(eventDate);
    if (lockedKeys.has(day) || day < tbEarliestDate(todayKey(), selectedFormat, pricing)) {
      setValue("eventDate", undefined as unknown as Date, { shouldValidate: false });
      toast.info("That date is not available for this choice. Please pick another date.");
    }
  }, [eventDate, lockedKeys, selectedFormat, pricing, setValue]);

  // Benefits dialog for non-signed-in users
  useEffect(() => {
    if (authLoading) return;
    if (isSignedIn) {
      setShowBenefitsDialog(false);
      return;
    }
    if (!sessionStorage.getItem("benefits_dialog_dismissed")) {
      const timer = setTimeout(() => setShowBenefitsDialog(true), 4000);
      return () => clearTimeout(timer);
    }
  }, [isSignedIn, authLoading]);

  // Auto-fill from profile
  useEffect(() => {
    if (clientProfile && isSignedIn) {
      const filled = new Set<string>();
      if (clientProfile.email) {
        setValue("email", clientProfile.email);
        filled.add("email");
      }
      if (clientProfile.phone) {
        setValue("phone", clientProfile.phone);
        filled.add("phone");
      }
      setAutoFilledFields(filled);
    }
  }, [clientProfile, isSignedIn, setValue]);

  const toggleExtra = (id: string, checked: boolean) => {
    const next = checked ? [...selectedExtras, id] : selectedExtras.filter((e) => e !== id);
    setValue("extras", Array.from(new Set(next)), { shouldValidate: true });
  };

  const onSubmit = async (data: TeamBuildingFormData) => {
    if (!pricing) return;
    const action = submitActionRef.current;

    // Security checks: prevent duplicates and rate limiting
    const securityCheck = await performSecurityChecks(data, "team-building");
    if (!securityCheck.allowed) {
      toast.error(securityCheck.message || "Submission blocked. Please try again later.");
      return;
    }

    const dateTaken = () => {
      setError("eventDate", { message: TB_DATE_LOCKED_MESSAGE });
      toast.error(TB_DATE_LOCKED_MESSAGE);
      refetchLocked();
    };

    try {
      // Availability may have changed since the calendar was opened.
      const fresh = await teamBuildingLockService.getUnavailableDates(data.location);
      if (fresh.some((d) => dateKey(d) === dateKey(data.eventDate))) return dateTaken();

      const venueDisplay = locationDisplay(
        { location: data.location, custom_location: normalizeCustomLocation(data.location, data.customLocation) },
        "team-building",
      );
      const venueLabel = venueDisplay.isClientVenue ? venueDisplay.label : tbVenue(pricing, data.location)?.label || venueDisplay.label;
      const quote = estimateTeamBuilding(
        { venue: data.location, package: data.package, includedAddOn: data.includedAddOn, format: data.format, groupSize: data.groupSize, extras: data.extras, decor: data.decor, catering: data.catering },
        pricing,
      );
      const id = crypto.randomUUID();
      const quoteNumber = generateTbQuoteNumber();
      const qrCode = JSON.stringify({ type: "team_building_booking", id, quote: quoteNumber });

      const { teamBuildingService } = await import("@/services/programRegistrationService");
      let saved: Awaited<ReturnType<typeof teamBuildingService.create>>;
      try {
        saved = await teamBuildingService.create({
          ...data,
          includedAddOn: tbPackage(pricing, data.package)?.includesAddOn ? data.includedAddOn : undefined,
          id,
          venueLabel,
          estimatedTotal: quote.calculatedTotal,
          quoteNumber,
          qrCode,
        });
      } catch (error) {
        if ((error as { code?: string } | null)?.code === TB_DATE_LOCKED) return dateTaken();
        throw error;
      }

      try {
        await leadsService.createLead({
          full_name: data.contactPerson,
          email: data.email,
          phone: data.phone,
          program_type: "team-building",
          program_name: data.programme,
          form_data: { ...data, quoteNumber, estimatedTotal: quote.calculatedTotal },
          source: "website_registration",
        });
      } catch (leadError) {
        console.error("Lead capture failed:", leadError);
      }

      const { supabase } = await import("@/integrations/supabase/client");
      // The quotation email; also notifies staff. A failure here must never undo the booking.
      const sendQuotationEmail = async () => {
        try {
          const { error: emailError } = await supabase.functions.invoke("send-confirmation-email", {
            body: {
              email: data.email,
              programType: "team-building",
              registrationDetails: {
                registrationId: id,
                parentName: data.contactPerson,
                organisation: data.organisation,
                contactPerson: data.contactPerson,
                groupSize: quote.groupSize,
                expectedPeople: quote.groupSize,
                format: data.format,
                package: data.package,
                includedAddOn: tbPackage(pricing, data.package)?.includesAddOn ? data.includedAddOn : undefined,
                programme: data.programme,
                location: venueLabel,
                clientVenue: venueDisplay.isClientVenue ? venueLabel : undefined,
                eventDate: dateKey(data.eventDate),
                extras: data.extras,
                decor: data.decor,
                catering: data.catering,
                teamChangeNote: data.teamChangeNote,
                estimatedTotal: quote.calculatedTotal,
                quoteNumber,
              },
            },
          });
          if (emailError) console.error("Quotation email failed:", emailError);
        } catch (emailError) {
          console.error("Quotation email failed:", emailError);
        }
      };

      await recordSubmission(data, "team-building");
      const row = { ...saved, created_at: new Date().toISOString() } as Record<string, unknown>;
      const finish = (next: BookingResult) => {
        setResult(next);
        reset();
        refetchLocked();
      };

      // Paying is offered only when the whole price is known and the booking was saved with its details.
      if (action !== "pay" || !quote.payable || saved.legacy) {
        await sendQuotationEmail();
        toast.success(cmsConfig?.formConfig?.messages?.successMessage || "Booking request received.");
        return finish({ kind: "enquiry", quoteNumber, row });
      }

      const unpaid = async (message: string) => {
        await sendQuotationEmail();
        finish({ kind: "enquiry", quoteNumber, row, message });
      };

      try {
        const { openPaystackCheckout, generatePaystackReference } = await import("@/lib/paystack");
        await openPaystackCheckout({
          email: data.email,
          amountKES: quote.calculatedTotal!,
          reference: generatePaystackReference("AMT"),
          metadata: {
            registrationId: id,
            registrationType: "team-building",
            quoteNumber,
            organisation: data.organisation,
            programName: "Team Building",
          },
          onSuccess: async (ref) => {
            try {
              // The server checks the payment with Paystack, then locks the date and sends the confirmation.
              const { data: verified, error: verifyError } = await supabase.functions.invoke("team-building-payment", {
                body: { reference: ref, registrationId: id },
              });
              if (verifyError) throw new Error(await functionErrorMessage(verifyError));
              if (!verified?.success) throw new Error(verified?.error || "Verification failed");
              if (verified.conflict) {
                return finish({ kind: "conflict", quoteNumber, row, message: verified.message });
              }
              const { qrCodeService } = await import("@/services/qrCodeService");
              const qrCodeDataUrl = await qrCodeService.generateQRCode(qrCode).catch(() => undefined);
              toast.success(cmsConfig?.formConfig?.messages?.paidMessage || "Payment received. Thank you!");
              finish({ kind: "paid", quoteNumber, row, qrCodeDataUrl });
            } catch (e) {
              console.error("Team building payment verification failed:", e);
              finish({
                kind: "payment-issue",
                quoteNumber,
                row,
                message: `${(e instanceof Error && e.message) || "We could not confirm your payment yet."} Payment reference: ${ref}`,
              });
            }
          },
          onClose: () => {
            unpaid("Payment was not completed, so your date is not reserved yet. We have sent your quotation by email.");
          },
        });
      } catch (e) {
        console.error("Paystack init error:", e);
        await unpaid("Online payment could not be started. Your booking request is saved and we have sent your quotation by email.");
      }
    } catch (error) {
      console.error("Registration error:", error);
      toast.error(cmsConfig?.formConfig?.messages?.errorMessage || "Failed to submit registration. Please try again.");
    }
  };

  const downloadQuotation = async () => {
    if (!result || !pricing) return;
    try {
      const [{ quotationService }, { invoiceService }] = await Promise.all([
        import("@/services/quotationService"),
        import("@/services/invoiceService"),
      ]);
      invoiceService.downloadPDF(quotationService.buildTeamBuildingInvoiceShape(result.row, pricing), "quotation");
    } catch (e) {
      console.error("Quotation download failed:", e);
      toast.error("Could not create the quotation file. It is also in your email.");
    }
  };

  if (isLoading || !cmsConfig || !pricing) {
    return <RegistrationPageSkeleton />;
  }

  const content = cmsConfig.content;
  const buttons = cmsConfig.formConfig.buttons;
  const venueTerms = (v: (typeof pricing.venues)[number]) => {
    if (v.quoted) return "Quoted";
    const only = v.shortFormatOnly ? pricing.packages.filter((p) => tbPackageAllowedAt(p, v)).map((p) => p.label).join(", ") : "";
    const parts = [
      only ? `${only} only` : "",
      v.extraPerPerson > 0 ? `+ ${formatKes(v.extraPerPerson)} per person` : "",
      v.eventFee > 0 ? `+ ${formatKes(v.eventFee)} event fee` : "",
      !v.overnightAllowed && !v.shortFormatOnly ? "Day only" : "",
    ].filter(Boolean);
    return parts.join(" · ") || "Package rates apply";
  };

  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Service",
        "@id": `${PAGE_URL}#service`,
        name: content.heading,
        serviceType: "Corporate and group team building",
        description: cmsConfig.metaDescription,
        url: PAGE_URL,
        provider: { "@type": "Organization", name: "Amuse", url: SITE },
        areaServed: [
          { "@type": "City", name: "Nairobi" },
          { "@type": "AdministrativeArea", name: "Kiambu" },
          { "@type": "Country", name: "Kenya" },
        ],
        offers: pricing.packages.map((p) => ({
          "@type": "Offer",
          name: `${p.label} (${p.duration})`,
          priceCurrency: "KES",
          price: Math.min(...p.rates),
          priceSpecification: {
            "@type": "UnitPriceSpecification",
            minPrice: Math.min(...p.rates),
            maxPrice: Math.max(...p.rates),
            priceCurrency: "KES",
            unitText: "per person",
          },
        })),
      },
      {
        "@type": "FAQPage",
        "@id": `${PAGE_URL}#faq`,
        mainEntity: content.faqs.map((faq) => ({
          "@type": "Question",
          name: faq.question,
          acceptedAnswer: { "@type": "Answer", text: faq.answer },
        })),
      },
    ],
  };

  const fieldError = (message?: string) => (message ? <p className="text-destructive text-sm mt-1">{message}</p> : null);
  const payHint = !estimate?.payable
    ? estimate?.quoted.length
      ? "Pay in full is available for day programmes with no quoted extras. Book now and we will send your quotation."
      : "Choose a venue, package and group size to see whether you can pay in full now."
    : null;

  return (
    <div className="min-h-screen bg-background">
      <SEOHead
        title={cmsConfig.metaTitle}
        description={cmsConfig.metaDescription}
        keywords={cmsConfig.keywords}
        canonical={PAGE_URL}
        structuredData={structuredData}
      />
      <div className="container mx-auto px-4 py-8">
        <div className="mb-8">
          <Link to="/" className="inline-flex items-center gap-2 text-primary hover:text-primary/80 font-medium">
            <ArrowLeft size={20} />
            {buttons.back || "Back to Home"}
          </Link>
        </div>

        {/* Hero Section */}
        <div className="mb-12">
          <div className="flex items-center gap-3 mb-4">
            <div className="bg-primary/10 rounded-full p-3 shrink-0">
              <PartyPopper className="w-8 h-8 text-primary" />
            </div>
            <div>
              <h1 className="text-4xl md:text-5xl font-bold text-primary">{content.heading}</h1>
              <p className="text-lg text-muted-foreground">{content.tagline}</p>
            </div>
          </div>
          {content.quickAnswer?.trim() && (
            <p className="text-xl text-muted-foreground leading-relaxed max-w-4xl">{content.quickAnswer}</p>
          )}
          {content.intro?.trim() && (
            <p className="text-lg text-muted-foreground leading-relaxed max-w-4xl mt-4">{content.intro}</p>
          )}
        </div>

        {/* Two Column Layout */}
        <div className="grid lg:grid-cols-2 gap-12 items-start">
          {/* Left Column - Information */}
          <div className="space-y-8 min-w-0">
            {/* Featured Image */}
            <div className="relative h-80 rounded-2xl overflow-hidden">
              <DynamicMedia
                mediaType={cmsConfig.mediaType}
                mediaUrl={cmsConfig.featuredMediaUrl || adventureImage}
                fallbackImage={adventureImage}
                thumbnailUrl={cmsConfig.videoThumbnail}
                altText={content.imageAlt}
                className="w-full h-full object-cover"
                isLoading={isLoading}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
            </div>

            {/* Quick facts */}
            <Card className="p-6 bg-accent/30">
              <h2 className="text-xl font-bold text-primary mb-4">Quick facts</h2>
              <dl className="space-y-3">
                {content.quickFacts.map((fact) => (
                  <div key={fact.question}>
                    <dt className="font-semibold">{fact.question}</dt>
                    <dd className="text-muted-foreground">{fact.answer}</dd>
                  </div>
                ))}
              </dl>
            </Card>

            {/* How every programme works */}
            <Card className="p-6 bg-primary/5">
              <h2 className="text-xl font-bold text-primary mb-4">How every programme works</h2>
              <ol className="grid grid-cols-1 gap-3">
                {content.howItWorksSteps.map((step, index) => (
                  <li key={step.title} className="bg-background rounded-lg p-3">
                    <strong className="text-primary">
                      {index + 1}. {step.title}:
                    </strong>
                    <p className="text-sm text-muted-foreground">{step.text}</p>
                  </li>
                ))}
              </ol>
              <p className="text-muted-foreground mt-4">{content.howItWorksAfter}</p>
            </Card>

            {/* Seven programmes */}
            <div>
              <h2 className="text-xl font-bold text-primary mb-4">Seven programmes</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {content.programmes.map((programme) => (
                  <Card key={programme.id} className="p-4 hover:shadow-lg transition-all hover:border-primary/50">
                    <h3 className="font-semibold mb-2">{programme.name}</h3>
                    <p className="text-sm text-muted-foreground">{programme.whatHappens}</p>
                    <p className="text-sm mt-2">
                      <strong className="text-primary">Best for:</strong> {programme.bestFor}
                    </p>
                  </Card>
                ))}
              </div>
            </div>

            {/* Venues and rates */}
            <div>
              <h2 className="text-xl font-bold text-primary mb-4">Venues and rates (per person, from)</h2>
              <Card className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Package</TableHead>
                      <TableHead>Activities</TableHead>
                      <TableHead>Duration</TableHead>
                      {[0, 1, 2].map((tier) => (
                        <TableHead key={tier} className="whitespace-nowrap">{tbTierLabel(pricing, tier)} people</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pricing.packages.map((p) => (
                      <TableRow key={p.key}>
                        <TableCell className="font-medium">{p.label}</TableCell>
                        <TableCell>{p.activities}</TableCell>
                        <TableCell>{p.duration}</TableCell>
                        {p.rates.map((rate, tier) => (
                          <TableCell key={tier} className="whitespace-nowrap">{formatKes(rate)}</TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
              <p className="text-sm text-muted-foreground mt-3">Per participant, by group size.</p>
              <Card className="overflow-x-auto mt-4">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Venue</TableHead>
                      <TableHead>Terms</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pricing.venues.map((v) => (
                      <TableRow key={v.key}>
                        <TableCell className="font-medium">{v.label}</TableCell>
                        <TableCell>{venueTerms(v)}</TableCell>
                      </TableRow>
                    ))}
                    <TableRow>
                      <TableCell className="font-medium">Overnight (1 or 2 nights)</TableCell>
                      <TableCell>Quoted on venue and tier</TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </Card>
              <p className="text-sm text-muted-foreground mt-3">{content.ratesNote}</p>
            </div>

            {/* Extras */}
            <div>
              <h2 className="text-xl font-bold text-primary mb-4">Extras</h2>
              <Card className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Extra</TableHead>
                      <TableHead>From</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {content.extras.map((row) => (
                      <TableRow key={row.extra}>
                        <TableCell>{row.extra}</TableCell>
                        <TableCell className="whitespace-nowrap">{row.from}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
              <p className="text-sm text-muted-foreground mt-3">{content.extrasNote}</p>
            </div>

            {/* What's included */}
            <Card className="p-6 bg-accent/30">
              <h2 className="text-xl font-bold text-primary mb-4">What's included</h2>
              <ul className="space-y-3">
                {content.included.map((item) => (
                  <li key={item} className="flex items-start gap-3">
                    <CheckCircle className="w-5 h-5 text-primary shrink-0 mt-1" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-4">
                <strong>Please bring:</strong> <span className="text-muted-foreground">{content.bring}</span>
              </p>
            </Card>

            {/* Safety, accessibility and weather */}
            <Card className="p-6 bg-primary/5">
              <h2 className="text-xl font-bold text-primary mb-4">Safety, accessibility and weather</h2>
              <ul className="space-y-3">
                {content.safety.map((item) => (
                  <li key={item} className="flex items-start gap-3">
                    <CheckCircle className="w-5 h-5 text-primary shrink-0 mt-1" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <div className="grid grid-cols-1 gap-3 mt-4">
                {content.safetyNotes.map((note) => (
                  <div key={note.title} className="bg-background rounded-lg p-3">
                    <strong className="text-primary">{note.title}:</strong>
                    <p className="text-sm text-muted-foreground">{note.text}</p>
                  </div>
                ))}
              </div>
            </Card>

            {/* Why Choose Us */}
            <Card className="p-6 bg-accent/30">
              <h2 className="text-xl font-bold text-primary mb-4">Why Choose Amuse Kenya for Team-Building?</h2>
              <div className="space-y-3">
                {content.whyChooseUs.map((item) => (
                  <div key={item.title} className="flex items-start gap-3">
                    <CheckCircle className="w-5 h-5 text-primary shrink-0 mt-1" />
                    <div>
                      <strong>{item.title}:</strong> {item.text}
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            {/* Who We Work With */}
            <div>
              <h2 className="text-xl font-bold text-primary mb-4">Who We Work With</h2>
              <div className="space-y-3">
                {content.audiences.map((audience, index) => (
                  <Card key={audience.title} className="p-4">
                    <div className="flex items-center gap-3">
                      <div className="bg-primary/10 rounded-full p-2 text-primary">
                        {audienceIcons[index % audienceIcons.length]}
                      </div>
                      <div>
                        <h3 className="font-semibold">{audience.title}</h3>
                        <p className="text-sm text-muted-foreground">{audience.text}</p>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </div>

            {/* How to book */}
            <div>
              <h2 className="text-xl font-bold text-primary mb-4">How to book</h2>
              <p className="text-muted-foreground">{content.howToBook}</p>
            </div>

            {/* FAQ */}
            <div>
              <h2 className="text-xl font-bold text-primary mb-4">Questions clients ask</h2>
              <Accordion type="single" collapsible className="w-full">
                {content.faqs.map((faq, index) => (
                  <AccordionItem key={faq.question} value={`faq-${index}`}>
                    <AccordionTrigger className="text-left">{faq.question}</AccordionTrigger>
                    <AccordionContent className="text-muted-foreground">{faq.answer}</AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </div>

            <Card className="p-6 bg-primary/5">
              <p>
                <strong className="text-primary">{content.cta}</strong> Call{" "}
                <a href="tel:+254114705763" className="text-primary underline">+254 114 705 763</a> or email{" "}
                <a href="mailto:info@amusekenya.co.ke" className="text-primary underline">info@amusekenya.co.ke</a>.
              </p>
              <p className="text-sm text-muted-foreground mt-3">
                Planning something else? See{" "}
                <Link to="/group-activities/parties" className="text-primary underline">Parties</Link> for celebrations,{" "}
                <Link to="/programs/school-experience" className="text-primary underline">School experiences</Link> and{" "}
                <Link to="/experiences/kenyan-experiences" className="text-primary underline">Kenyan Experiences</Link>.
              </p>
            </Card>
          </div>

          {/* Right Column - Registration Form */}
          <Card className="p-8 lg:sticky lg:top-8 min-w-0 lg:max-h-[calc(100vh-4rem)] lg:overflow-y-auto">
            <h2 className="text-2xl font-bold text-primary mb-6">{cmsConfig.formConfig.formTitle}</h2>

            <SignUpBenefitsDialog open={showBenefitsDialog} onOpenChange={setShowBenefitsDialog} />

            {!isSignedIn && !authLoading && (
              <div className="mb-6 p-3 rounded-lg bg-primary/5 border border-primary/20 flex items-center justify-between">
                <p className="text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">Sign in with Google</span> to auto-fill your details and
                  save time
                </p>
                <GoogleSignInButton />
              </div>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="organisation" className="text-base font-medium">{formText.organisationName} *</Label>
                  <Input id="organisation" {...register("organisation")} maxLength={150} className="mt-2" placeholder={formText.companyOrOrganisationPlaceholder} />
                  {fieldError(errors.organisation?.message)}
                </div>
                <div>
                  <Label htmlFor="contactPerson" className="text-base font-medium">{formText.contactPerson} *</Label>
                  <Input id="contactPerson" {...register("contactPerson")} maxLength={100} className="mt-2" placeholder={formText.fullNamePlaceholder} />
                  {fieldError(errors.contactPerson?.message)}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="groupSize" className="text-base font-medium">{formText.groupSize} *</Label>
                  <Input
                    id="groupSize"
                    {...register("groupSize")}
                    type="number"
                    inputMode="numeric"
                    min={pricing.minGroupSize}
                    className="mt-2"
                    placeholder={`${pricing.minGroupSize} to 400+`}
                  />
                  {fieldError(errors.groupSize?.message)}
                </div>
                <div>
                  <Label htmlFor="childrenNumber" className="text-base font-medium">{formText.ofWhomChildren}</Label>
                  <Input id="childrenNumber" {...register("childrenNumber")} type="number" inputMode="numeric" min={0} className="mt-2" placeholder={formText.childrenCountPlaceholder} />
                  {fieldError(errors.childrenNumber?.message)}
                </div>
                <p className="sm:col-span-2 text-sm text-muted-foreground" aria-live="polite">
                  {groupSize !== null && groupSize > pricing.parallelCircuitsAbove
                    ? `Above about ${pricing.parallelCircuitsAbove} people we run parallel circuits with a central scoreboard.`
                    : `Groups of ${pricing.minGroupSize} to 400+ people.`}
                </p>
              </div>

              <div>
                <Label className="text-base font-medium">{formText.ageRangeOptional}</Label>
                <Select value={watch("ageRange") ?? ""} onValueChange={(value) => setValue("ageRange", value as TeamBuildingFormData["ageRange"])}>
                  <SelectTrigger className="mt-2" aria-label={formText.ageRangeLabel}>
                    <SelectValue placeholder={formText.selectAgeRangePlaceholder} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="3-below">3 & Below</SelectItem>
                    <SelectItem value="4-6">4-6 years</SelectItem>
                    <SelectItem value="7-10">7-10 years</SelectItem>
                    <SelectItem value="11-13">11-13 years</SelectItem>
                    <SelectItem value="14-17">14-17 years</SelectItem>
                    <SelectItem value="18+">18+ years</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-base font-medium">{formText.venue} *</Label>
                <Select
                  value={selectedLocation ?? ""}
                  onValueChange={(value) => setValue("location", value, { shouldValidate: true })}
                >
                  <SelectTrigger className="mt-2" aria-label={formText.venueLabel}>
                    <SelectValue placeholder={formText.selectVenuePlaceholder} />
                  </SelectTrigger>
                  <SelectContent>
                    {pricing.venues.map((v) => (
                      <SelectItem key={v.key} value={v.key}>
                        {v.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {fieldError(errors.location?.message)}
              </div>

              {selectedLocation === OTHER_LOCATION && (
                <div>
                  <Label htmlFor="customLocation" className="text-base font-medium">
                    {formText.yourPreferredLocation} *
                  </Label>
                  <Input
                    id="customLocation"
                    {...register("customLocation")}
                    maxLength={CUSTOM_LOCATION_MAX}
                    className="mt-2"
                    placeholder={formText.venueNameAreaOrAddressPlaceholder}
                  />
                  <p className="text-sm text-muted-foreground mt-1">
                    Our team will contact you to confirm we can host at this venue.
                  </p>
                  {fieldError(errors.customLocation?.message)}
                </div>
              )}

              <div>
                <Label className="text-base font-medium">{formText.package} *</Label>
                <Select
                  value={selectedPackage ?? ""}
                  onValueChange={(value) => setValue("package", value, { shouldValidate: true })}
                >
                  <SelectTrigger className="mt-2" aria-label={formText.packageLabel}>
                    <SelectValue placeholder={formText.selectPackagePlaceholder} />
                  </SelectTrigger>
                  <SelectContent>
                    {pricing.packages.map((p) => {
                      const blocked = !tbPackageAllowedAt(p, venue);
                      return (
                        <SelectItem key={p.key} value={p.key} disabled={blocked}>
                          {p.label} · {p.duration}
                          {blocked ? " (not at this venue)" : ""}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
                {fieldError(errors.package?.message || (selectedPackage ? liveRules.package : undefined))}
                {pkg && (
                  <p className="text-sm text-muted-foreground mt-1">
                    {pkg.activities}.{" "}
                    {estimate?.entryAtGate
                      ? "Forest entry is not included and is paid separately at the gate."
                      : pkg.includesEntry
                        ? "Forest entry is included."
                        : ""}
                  </p>
                )}
              </div>

              {pkg?.includesAddOn && (
                <div>
                  <Label className="text-base font-medium">{formText.includedAddOn} *</Label>
                  <Select
                    value={includedAddOn ?? ""}
                    onValueChange={(value) => setValue("includedAddOn", value, { shouldValidate: true })}
                  >
                    <SelectTrigger className="mt-2" aria-label={formText.includedAddOnLabel}>
                      <SelectValue placeholder={formText.selectIncludedAddOnPlaceholder} />
                    </SelectTrigger>
                    <SelectContent>
                      {TB_INCLUDED_ADDONS.map((id) => {
                        const blocked = id === "archery" && !!venue && !venue.archeryAllowed;
                        return (
                          <SelectItem key={id} value={id} disabled={blocked}>
                            {tbAddOnLabel(id)}
                            {blocked ? " (not at this venue)" : ""}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                  {fieldError(errors.includedAddOn?.message || (includedAddOn ? liveRules.includedAddOn : undefined))}
                  <p className="text-sm text-muted-foreground mt-1">One add-on is part of the package price. Further add-ons are quoted.</p>
                </div>
              )}

              <div>
                <Label className="text-base font-medium">{formText.format} *</Label>
                <Select
                  value={selectedFormat ?? ""}
                  onValueChange={(value) => setValue("format", value as TeamBuildingFormData["format"], { shouldValidate: true })}
                >
                  <SelectTrigger className="mt-2" aria-label={formText.formatLabel}>
                    <SelectValue placeholder={formText.selectFormatPlaceholder} />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(TB_FORMAT_LABELS).map(([value, label]) => {
                      const notHere = venue
                        ? (value === "overnight" && !venue.overnightAllowed) || (venue.shortFormatOnly && value !== "2-3-hours")
                        : false;
                      const notInPackage = !!pkg && !pkg.formats.includes(value);
                      const blocked = notHere || notInPackage;
                      return (
                        <SelectItem key={value} value={value} disabled={blocked}>
                          {label}
                          {notHere ? " (not at this venue)" : notInPackage ? " (not in this package)" : ""}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
                {fieldError(errors.format?.message || (selectedFormat ? liveRules.format : undefined))}
                {selectedFormat === "overnight" && (
                  <p className="text-sm text-muted-foreground mt-1">
                    Overnight programmes need 4 to 6 weeks' notice and are quoted on venue and tier.
                  </p>
                )}
              </div>

              <div>
                <Label className="text-base font-medium">{formText.programme} *</Label>
                <Select
                  value={selectedProgramme ?? ""}
                  onValueChange={(value) => setValue("programme", value as TeamBuildingFormData["programme"], { shouldValidate: true })}
                >
                  <SelectTrigger className="mt-2" aria-label={formText.programmeLabel}>
                    <SelectValue placeholder={formText.selectAProgrammePlaceholder} />
                  </SelectTrigger>
                  <SelectContent>
                    {content.programmes
                      .filter((p) => (TB_PROGRAMME_IDS as readonly string[]).includes(p.id))
                      .map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                {fieldError(errors.programme?.message)}
              </div>

              <Controller
                name="eventDate"
                control={control}
                render={({ field }) => (
                  <DatePickerField
                    label={formText.eventDateLabel}
                    placeholder={selectedLocation ? "Select event date" : "Choose a venue first"}
                    value={field.value}
                    onChange={field.onChange}
                    error={errors.eventDate?.message}
                    disabled={!selectedLocation}
                    disabledDates={lockedDates}
                    minDate={minDate}
                    unavailableNote="Struck-through dates are already booked at this venue."
                    required
                  />
                )}
              />

              <div>
                <Label htmlFor="teamChangeNote" className="text-base font-medium">{formText.whatHasChangedInTheTeam} *</Label>
                <Textarea
                  id="teamChangeNote"
                  {...register("teamChangeNote")}
                  maxLength={1000}
                  rows={3}
                  className="mt-2"
                  placeholder={formText.oneHonestSentenceNewPeopleAMergerANewLeaderATiredTeamPlaceholder}
                />
                {fieldError(errors.teamChangeNote?.message)}
              </div>

              <div>
                <Label className="text-base font-medium">{formText.extrasQuotedByOurTeam}</Label>
                <div className="mt-3 space-y-3">
                  {TB_QUOTED_EXTRAS.map((id) => {
                    const blocked =
                      !!venue && ((id === "archery" && !venue.archeryAllowed) || (id === "sound-system" && !venue.soundSystemAllowed));
                    return (
                      <div key={id} className="flex items-center space-x-3">
                        <Checkbox
                          id={`extra-${id}`}
                          checked={selectedExtras.includes(id)}
                          disabled={blocked && !selectedExtras.includes(id)}
                          onCheckedChange={(checked) => toggleExtra(id, checked === true)}
                        />
                        <Label htmlFor={`extra-${id}`} className={blocked ? "text-muted-foreground" : undefined}>
                          {tbExtraLabel(id)}
                          {blocked ? ` (not available at ${venue!.label})` : ""}
                        </Label>
                      </div>
                    );
                  })}
                  <div className="flex items-center space-x-3">
                    <Controller
                      name="decor"
                      control={control}
                      render={({ field }) => <Checkbox id="decor" checked={field.value} onCheckedChange={(v) => field.onChange(v === true)} />}
                    />
                    <Label htmlFor="decor">{formText.decorAndBranding}</Label>
                  </div>
                  <div className="flex items-center space-x-3">
                    <Controller
                      name="catering"
                      control={control}
                      render={({ field }) => <Checkbox id="catering" checked={field.value} onCheckedChange={(v) => field.onChange(v === true)} />}
                    />
                    <Label htmlFor="catering">{formText.mealsAndCatering}</Label>
                  </div>
                </div>
                {fieldError(errors.extras?.message || liveRules.extras)}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="email" className="text-base font-medium">
                    {formText.email} *{autoFilledFields.has("email") && <AutoFilledBadge />}
                  </Label>
                  <Input id="email" type="email" {...register("email")} className="mt-2" placeholder={formText.yourEmailComPlaceholder} />
                  {fieldError(errors.email?.message)}
                </div>
                <div>
                  <Label htmlFor="phone" className="text-base font-medium">
                    {formText.phone} *{autoFilledFields.has("phone") && <AutoFilledBadge />}
                  </Label>
                  <Input id="phone" {...register("phone")} className="mt-2" placeholder={formText.phonePlaceholder} />
                  {fieldError(errors.phone?.message)}
                </div>
              </div>

              {/* Live estimate */}
              <div className="rounded-lg border border-primary/20 bg-primary/5 p-4" aria-live="polite" data-testid="tb-estimate">
                <h3 className="font-semibold text-primary mb-2">{formText.priceEstimate}</h3>
                {estimate && estimate.calculatedTotal !== null ? (
                  <>
                    <p className="text-sm text-muted-foreground">
                      {estimate.groupSize} people × {formatKes(estimate.perPerson!)} ({estimate.packageLabel}, {estimate.tierLabel} group rate
                      {estimate.extraPerPerson > 0 ? `, including ${formatKes(estimate.extraPerPerson)} venue extra` : ""})
                      {estimate.eventFee > 0 ? ` + ${formatKes(estimate.eventFee)} event fee` : ""}
                    </p>
                    <p className="text-2xl font-bold text-primary">{formatKes(estimate.calculatedTotal)}</p>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {estimate?.quoted.length
                      ? "This booking is quoted by our team."
                      : "Choose a venue, package and group size to see your estimate."}
                  </p>
                )}
                {estimate?.entryAtGate && (
                  <p className="text-sm mt-2">Forest entry is not included in this package and is paid separately at the gate.</p>
                )}
                {!!estimate?.quoted.length && (
                  <p className="text-sm mt-2">
                    <strong>Quoted separately:</strong> {estimate.quoted.join(", ")}
                  </p>
                )}
                <p className="text-xs text-muted-foreground mt-2">
                  Final pricing depends on group size, venue and activities.
                </p>
              </div>

              <Controller
                name="participationConsent"
                control={control}
                render={({ field }) => (
                  <ParticipationConsentDialog
                    checked={field.value === true}
                    onCheckedChange={(v) => field.onChange(v ? true : undefined)}
                    error={errors.participationConsent?.message}
                    variant="adult"
                    eventName="Team Building"
                  />
                )}
              />

              <div className="flex items-start space-x-3 pt-4">
                <Controller
                  name="consent"
                  control={control}
                  render={({ field }) => (
                    <Checkbox id="consent" checked={field.value} onCheckedChange={field.onChange} />
                  )}
                />
                <Label htmlFor="consent" className="text-sm leading-relaxed">
                  I agree to the terms and conditions and consent to participate in the team-building activities. *
                </Label>
              </div>
              {errors.consent && <p className="text-destructive text-sm">{errors.consent.message}</p>}

              <div className="flex flex-wrap gap-4 pt-4">
                <RefundPolicyDialog />
              </div>

              <div className="space-y-3">
                <Button
                  type="submit"
                  className="w-full"
                  disabled={isSubmitting || !estimate?.payable}
                  onClick={() => (submitActionRef.current = "pay")}
                >
                  {isSubmitting && submitActionRef.current === "pay"
                    ? cmsConfig.formConfig.messages.loadingMessage || "Submitting..."
                    : `${buttons.payInFull || "Pay in full"}${estimate?.payable ? ` (${formatKes(estimate.calculatedTotal!)})` : ""}`}
                </Button>
                <Button
                  type="submit"
                  variant="outline"
                  className="w-full"
                  disabled={isSubmitting}
                  onClick={() => (submitActionRef.current = "book")}
                >
                  {isSubmitting && submitActionRef.current === "book"
                    ? cmsConfig.formConfig.messages.loadingMessage || "Submitting..."
                    : buttons.submit || cmsConfig.formConfig.ctaText || "Book"}
                </Button>
                <p className="text-xs text-muted-foreground">
                  {payHint ||
                    "Pay in full reserves your date straight away. Book sends you a quotation; the date is reserved once payment is received."}
                </p>
              </div>
            </form>
          </Card>
        </div>
      </div>

      {/* Booking result */}
      <Dialog open={!!result} onOpenChange={(open) => !open && setResult(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-2xl flex items-center gap-2">
              {result?.kind === "paid" || result?.kind === "enquiry" ? (
                <CheckCircle className="w-6 h-6 text-primary" />
              ) : (
                <AlertTriangle className="w-6 h-6 text-destructive" />
              )}
              {result?.kind === "paid"
                ? "Booking confirmed"
                : result?.kind === "conflict"
                  ? "Payment received: date needs attention"
                  : result?.kind === "payment-issue"
                    ? "We could not confirm your payment"
                    : "Booking request received"}
            </DialogTitle>
            <DialogDescription className="text-base text-foreground">
              {result?.kind === "paid" &&
                "Your payment is confirmed and your date is reserved. Your confirmation and QR code are on their way to your email."}
              {result?.kind === "conflict" && result.message}
              {result?.kind === "payment-issue" &&
                `${result.message} Your booking request is saved. Please keep this reference and contact us on +254 114 705 763.`}
              {result?.kind === "enquiry" &&
                (result.message ||
                  "Thank you. Your quotation is on its way to your email and we will send a designed proposal within 5 working days. The date is not reserved until payment is received.")}
            </DialogDescription>
          </DialogHeader>
          {result && (
            <div className="space-y-4">
              <p className="text-sm">
                <strong>Booking number:</strong> {result.quoteNumber}
              </p>
              {result.kind === "paid" && result.qrCodeDataUrl && (
                <div className="flex flex-col items-center gap-2">
                  <img src={result.qrCodeDataUrl} alt={`QR code for booking ${result.quoteNumber}`} width={180} height={180} className="rounded-lg border" />
                  <a href={result.qrCodeDataUrl} download={`amuse-team-building-${result.quoteNumber}.png`} className="text-sm text-primary underline">
                    Download QR code
                  </a>
                </div>
              )}
              {result.kind === "enquiry" && (
                <Button variant="outline" className="w-full" onClick={downloadQuotation}>
                  <Download className="w-4 h-4 mr-2" />
                  Download quotation (PDF)
                </Button>
              )}
              <Button className="w-full" onClick={() => setResult(null)}>
                Close
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default TeamBuildingProgram;
