import { resolveProgramFormText } from "@/lib/programFormText";
import React, { useState, useEffect, useMemo, useRef } from "react";
import { useClientAuth } from "@/hooks/useClientAuth";
import SignUpBenefitsDialog from "@/components/SignUpBenefitsDialog";
import GoogleSignInButton from "@/components/GoogleSignInButton";
import AutoFilledBadge from "@/components/ui/AutoFilledBadge";
import { useForm, Controller, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { PartyPopper, ArrowLeft, Plus, Trash2, TreePine, Home, Moon, CheckCircle, Download } from "lucide-react";
import { Link } from "react-router-dom";
import birthdayImage from "@/assets/birthday.jpg";
import campingImage from "@/assets/camping.jpg";
import adventureImage from "@/assets/adventure.jpg";
import DatePickerField from "./DatePickerField";
import { RefundPolicyDialog } from "./RefundPolicyDialog";
import { ParticipationConsentDialog } from "./ParticipationConsentDialog";
import { leadsService } from "@/services/leadsService";
import { performSecurityChecks, recordSubmission } from "@/services/formSecurityService";
import { usePartiesPageConfig } from "@/hooks/usePartiesPageConfig";
import DynamicMedia from "@/components/content/DynamicMedia";
import PartiesInformation from "./PartiesInformation";
import SEOHead from "@/components/SEOHead";
import { partiesLockService } from "@/services/partiesLockService";
import { parseLocalDate } from "@/utils/dateUtils";
import { partyAgeBand, partyPackagesFor, partyPackageLabel, partyVenue, estimateParty, partyRuleErrors, partySlotsOverlap, partyUsd, dateKey, formatKes, generatePartyQuoteNumber, PartiesPricing, partyDocument } from "@/utils/parties";
import RegistrationPageSkeleton from "@/components/skeletons/RegistrationPageSkeleton";
import {
  CUSTOM_LOCATION_MAX,
  OTHER_LOCATION,
  customLocationError,
  locationDisplay,
  normalizeCustomLocation,
} from "@/utils/eventBookingDetails";

const childSchema = z.object({
  childName: z.string().min(1, "Child name is required").max(100),
  dateOfBirth: z.date({ required_error: "Date of birth is required" }),
  specialNeeds: z.string().max(500).optional(),
});

const buildPartySchema = (pricing: PartiesPricing) => z.object({
  occasion: z.enum(["birthday", "anniversary", "reunion", "other"]).optional(),
  parentName: z.string().trim().min(1, "Organizer name is required").max(100),
  children: z.array(childSchema).min(1, "At least one birthday child is required"),
  childrenCount: z.string().regex(/^[1-9]\d{0,4}$/, "Enter a whole number of children, at least 1"),
  adultsBilled: z.string().regex(/^\d{0,5}$/, "Enter a whole number of adults").default(""),
  packageType: z.enum(["little-explorers", "pick-and-play", "amuse-party", "ultimate-celebration"]),
  eventTiming: z.enum(["day", "night", "both"]).default("day"),
  eventDate: z.date({ required_error: "Event date is required" }),
  startTime: z.string().min(1, "Start time is required"),
  endTime: z.string().min(1, "End time is required"),
  location: z.enum(["karura-f", "ngong", "tigoni", "other", "overnight"]),
  customLocation: z.string().max(CUSTOM_LOCATION_MAX).optional(),
  extras: z.array(z.string()).default([]),
  email: z.string().email("Invalid email address").max(255),
  phone: z.string().min(1, "Phone number is required").max(20),
  consent: z.literal(true, { errorMap: () => ({ message: "Please accept the terms and conditions" }) }),
  participationConsent: z.literal(true, { errorMap: () => ({ message: "You must read and accept the participation form" }) }),
}).superRefine((data, ctx) => {
  const issue = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
  const venueError = customLocationError(data.location, data.customLocation);
  if (venueError) issue("customLocation", venueError);
  const band = partyAgeBand(dateKey(data.children[0].dateOfBirth), dateKey(data.eventDate));
  if (!band) issue("children", "The birthday child's date of birth must be before the party date");
  if (dateKey(data.eventDate) < dateKey(new Date())) issue("eventDate", "Choose today or a future date");
  const rules = partyRuleErrors({ venue: data.location, package: data.packageType, childrenCount: data.childrenCount, adultsBilled: data.adultsBilled, ageBand: band, extras: data.extras, startTime: data.startTime, endTime: data.endTime }, pricing);
  Object.entries(rules).forEach(([key, message]) => issue(key === "package" ? "packageType" : key === "time" ? "endTime" : key, message));
  if (data.location === "karura-f" && data.eventTiming !== "day") issue("eventTiming", "Karura is for day parties only; overnights never run at Karura");
});
type PartiesFormData = z.infer<ReturnType<typeof buildPartySchema>>;
interface BookingResult { kind: "enquiry" | "paid" | "conflict" | "payment-issue"; quoteNumber: string; message?: string; qrCodeDataUrl?: string; row: Record<string, unknown>; }
const PAGE_URL = "https://amusekenya.co.ke/group-activities/parties";

const PartiesProgram = () => {
  const { isSignedIn, isLoading: authLoading, profile: clientProfile } = useClientAuth();
  const [showBenefitsDialog, setShowBenefitsDialog] = useState(false);
  const [autoFilledFields, setAutoFilledFields] = useState<Set<string>>(new Set());
  const [selectedPartyOption, setSelectedPartyOption] = useState<(typeof partyOptions)[number] | null>(null);
  const { config: cmsConfig, isLoading, refresh } = usePartiesPageConfig();
  const formText = resolveProgramFormText("parties", cmsConfig?.formConfig?.text);

  const pricing = cmsConfig?.pricing;
  const schema = useMemo(() => pricing ? buildPartySchema(pricing) : null, [pricing]);
  const submitActionRef = useRef<"book" | "pay">("book");
  const [result, setResult] = useState<BookingResult | null>(null);
  const partyOptions = (cmsConfig?.partyOptions || []).map((o, i) => ({ ...o,
    image: [adventureImage, birthdayImage, campingImage][i] || birthdayImage,
    icon: i === 0 ? <TreePine className="w-6 h-6" /> : i === 1 ? <Home className="w-6 h-6" /> : <Moon className="w-6 h-6" />,
  }));

  // Listen for CMS updates
  useEffect(() => {
    const handleCMSUpdate = () => refresh?.();
    window.addEventListener("cms-content-updated", handleCMSUpdate);
    return () => window.removeEventListener("cms-content-updated", handleCMSUpdate);
  }, [refresh]);

  const {
    register,
    handleSubmit,
    setValue,
    setError,
    control,
    watch,
    reset,
    formState: { errors, isSubmitting, isSubmitted },
  } = useForm<PartiesFormData>({
    resolver: (values, context, options) => schema ? zodResolver(schema)(values, context, options) : { values: {}, errors: {} },
    defaultValues: {
      children: [{ childName: "", dateOfBirth: undefined, specialNeeds: "" }],
      occasion: "birthday", childrenCount: "", adultsBilled: "", extras: [], eventTiming: "day",
      consent: undefined,
    },
  });

  const {
    fields: childrenFields,
    append: appendChild,
    remove: removeChild,
  } = useFieldArray({
    control,
    name: "children",
  });

  const eventDate = watch("eventDate");
  const born = watch("children.0.dateOfBirth");
  const selectedPackage = watch("packageType");
  const selectedExtras = watch("extras") || [];
  const ageBand = born && eventDate ? partyAgeBand(dateKey(born), dateKey(eventDate)) : null;
  const packageOptions = pricing ? partyPackagesFor(pricing, ageBand) : [];
  const estimate = pricing ? estimateParty({ venue: watch("location"), package: selectedPackage, childrenCount: watch("childrenCount"), adultsBilled: watch("adultsBilled"), extras: selectedExtras, ageBand }, pricing) : null;
  const { data: takenSlots = [], refetch: refetchSlots } = useQuery({
    queryKey: ["party-taken-slots", watch("location") || ""],
    queryFn: () => partiesLockService.getTakenSlots(watch("location")), enabled: !!watch("location"), staleTime: 30000,
  });
  const fullDays = useMemo(() => [...new Set(takenSlots.filter((s) => s.dayFull).map((s) => s.day))], [takenSlots]);
  const daySlots = eventDate ? takenSlots.filter((s) => s.day === dateKey(eventDate)) : [];
  const timeConflict = daySlots.some((s) => s.dayFull || partySlotsOverlap(s, { start: watch("startTime"), end: watch("endTime") }));
  useEffect(() => {
    if (selectedPackage && ageBand && pricing && !partyPackagesFor(pricing, ageBand).some((p) => p.key === selectedPackage)) {
      setValue("packageType", undefined as unknown as PartiesFormData["packageType"]);
      toast.info("The age band changed. Please choose a suitable package.");
    }
  }, [ageBand, pricing, selectedPackage, setValue]);
  useEffect(() => {
    if (eventDate && fullDays.includes(dateKey(eventDate))) {
      setValue("eventDate", undefined as unknown as Date);
      toast.info("That day is full at this venue. Please choose another date.");
    }
  }, [eventDate, fullDays, setValue]);
  const selectedLocation = watch("location");
  // Shown as soon as a submit is attempted, alongside the other field messages.
  const venueError =
    errors.customLocation?.message ||
    (isSubmitted ? customLocationError(selectedLocation, watch("customLocation")) : null);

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
      if (clientProfile.full_name) {
        setValue("parentName", clientProfile.full_name);
        filled.add("parentName");
      }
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

  const onSubmit = async (data: PartiesFormData) => {
    if (!pricing) return;
    const securityCheck = await performSecurityChecks(data, "parties");
    if (!securityCheck.allowed) return void toast.error(securityCheck.message || "Submission blocked. Please try again later.");
    const unavailable = () => { setError("endTime", { message: "This time is no longer available. Choose another time or date." }); refetchSlots(); };
    try {
      const fresh = await partiesLockService.getTakenSlots(data.location);
      if (fresh.some((s) => s.day === dateKey(data.eventDate) && (s.dayFull || partySlotsOverlap(s, { start: data.startTime, end: data.endTime })))) return unavailable();
      const id = crypto.randomUUID();
      const quoteNumber = generatePartyQuoteNumber();
      const qrCode = JSON.stringify({ type: "party_booking", id, quote: quoteNumber });
      const venue = locationDisplay({ location: data.location, custom_location: normalizeCustomLocation(data.location, data.customLocation) }, "parties");
      const venueLabel = venue.isClientVenue ? venue.label : partyVenue(pricing, data.location)?.label || venue.label;
      const band = partyAgeBand(dateKey(data.children[0].dateOfBirth), dateKey(data.eventDate));
      const quote = estimateParty({ venue: data.location, package: data.packageType, childrenCount: data.childrenCount, adultsBilled: data.adultsBilled, extras: data.extras, ageBand: band }, pricing);
      const { partiesService, PARTY_SLOT_UNAVAILABLE } = await import("@/services/programRegistrationService");
      let saved: Awaited<ReturnType<typeof partiesService.create>>;
      try { saved = await partiesService.create({ ...data, id, venueLabel, quoteNumber, qrCode, estimatedTotal: quote.calculatedTotal }); }
      catch (e) { if ((e as { code?: string })?.code === PARTY_SLOT_UNAVAILABLE) return unavailable(); throw e; }
      const row = { ...saved, created_at: new Date().toISOString() };
      const { supabase } = await import("@/integrations/supabase/client");
      const doc = partyDocument(row, pricing);
      try { await leadsService.createLead({ full_name: data.parentName, email: data.email, phone: data.phone, program_type: "parties", program_name: data.packageType, form_data: { ...data, quoteNumber }, source: "website_registration" }); }
      catch (e) { console.error("Party lead capture failed", e); }
      const sendQuotation = async () => {
        try {
          const { error } = await supabase.functions.invoke("send-confirmation-email", { body: {
            email: data.email, programType: "parties", registrationDetails: {
              registrationId: id, parentName: data.parentName, packageType: data.packageType, packageLabel: partyPackageLabel(pricing.packages.find((p) => p.key === data.packageType) || pricing.packages[0], band),
              children: row.children, childrenCount: data.childrenCount, adultsBilled: data.adultsBilled,
              occasion: data.occasion, location: venueLabel, clientVenue: venue.isClientVenue ? venueLabel : undefined,
              eventDate: dateKey(data.eventDate), startTime: data.startTime, endTime: data.endTime,
              extras: data.extras, estimatedTotal: quote.calculatedTotal, quoted: quote.quoted, quoteNumber, gateFeeNote: quote.entryAtGate ? pricing.gateFeeNote : undefined,
            },
          }});
          if (error) throw error;
          return true;
        } catch (e) { console.error("Party quotation email failed", e); return false; }
      };
      // Keep the saved booking if secondary duplicate-prevention or email work fails.
      try { await recordSubmission(data, "parties"); } catch (e) { console.error("Submission tracking failed", e); }
      const finish = (next: BookingResult) => { setResult(next); reset(); refetchSlots(); };
      const unpaid = async (message?: string) => {
        const sent = await sendQuotation();
        finish({ kind: "enquiry", quoteNumber, row, message: sent ? message : "Your booking is saved, but we could not send the quotation email. Download it below or contact us." });
      };
      if (submitActionRef.current !== "pay" || !quote.payable || saved.legacy) return await unpaid();
      try {
        const { openPaystackCheckout, generatePaystackReference } = await import("@/lib/paystack");
        if (quote.calculatedTotal === null) return await unpaid();
        await openPaystackCheckout({ email: data.email, amountKES: quote.calculatedTotal, reference: generatePaystackReference("AMP"),
          metadata: { registrationId: id, registrationType: "parties", quoteNumber, programName: "Birthday Party" },
          onSuccess: async (reference) => {
            try {
              const { data: verified, error } = await supabase.functions.invoke("parties-payment", { body: { reference, registrationId: id } });
              if (error) {
                const context = (error as { context?: Response }).context;
                const details = context ? await context.text() : error.message;
                throw new Error(details);
              }
              if (!verified?.success || !verified?.paid) throw new Error(verified?.error || "Payment could not be verified");
              if (verified.conflict) return finish({ kind: "conflict", quoteNumber, row, message: verified.message });
              const { qrCodeService } = await import("@/services/qrCodeService");
              const qrCodeDataUrl = await qrCodeService.generateQRCode(qrCode).catch(() => undefined);
              finish({ kind: "paid", quoteNumber, row, qrCodeDataUrl, message: verified.locked === false ? "Payment received. Our team will confirm your venue and time; your slot has not been automatically reserved." : undefined });
            } catch (e) { finish({ kind: "payment-issue", quoteNumber, row, message: `${e instanceof Error ? e.message : "Payment not yet confirmed"}. Payment reference: ${reference}` }); }
          },
          onClose: () => { void unpaid("Payment was not completed. Your booking request is saved, but your time is not reserved."); },
        });
      } catch (e) { console.error("Party checkout failed", e); await unpaid("Online payment could not be started. Your request is saved and your time is not reserved."); }
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save the booking. Please try again."); }
  };
  const downloadQuotation = async () => {
    if (!result || !pricing) return;
    const [{ quotationService }, { invoiceService }] = await Promise.all([import("@/services/quotationService"), import("@/services/invoiceService")]);
    invoiceService.downloadPDF(quotationService.buildPartyInvoiceShape(result.row, pricing), "quotation");
  };

  if (isLoading || !cmsConfig || !pricing) {
    return <RegistrationPageSkeleton />;
  }

  const content = cmsConfig.content;
  const structuredData = { "@context": "https://schema.org", "@graph": [
    { "@type": "Service", name: content.heading, url: PAGE_URL, serviceType: "Children's birthday parties", description: cmsConfig.metaDescription,
      provider: { "@type": "Organization", name: "Amuse", url: "https://amusekenya.co.ke" }, areaServed: { "@type": "City", name: "Nairobi, Kenya" },
      offers: pricing.packages.flatMap((p) => p.rates.map((rate, i) => ({ "@type": "Offer", name: `${p.label}: ${i === 0 ? `up to ${pricing.tierLimits[0]}` : i === 1 ? `${pricing.tierLimits[0] + 1}–${pricing.tierLimits[1]}` : `${pricing.tierLimits[1] + 1}+`} children`, price: rate, priceCurrency: "KES", priceSpecification: { "@type": "UnitPriceSpecification", price: rate, priceCurrency: "KES", unitText: "per child" } }))) },
    ...(content.faqs.length ? [{ "@type": "FAQPage", mainEntity: content.faqs.map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } })) }] : []),
  ] };
  return (
    <div className="bg-background">
      <SEOHead title={cmsConfig.metaTitle} description={cmsConfig.metaDescription} keywords={cmsConfig.keywords} canonical={PAGE_URL} structuredData={structuredData} />
      <div className="container mx-auto px-4 py-8">
        <div className="mb-8">
          <Link
            to="/programs"
            className="inline-flex items-center gap-2 text-primary hover:text-primary/80 font-medium"
          >
            <ArrowLeft size={20} />
            {cmsConfig?.formConfig?.buttons?.back || "Back to Programs"}
          </Link>
        </div>

        {/* Hero Section */}
        <div className="mb-12">
          <div className="flex items-center gap-3 mb-4">
            <div className="bg-primary/10 rounded-full p-3">
              <PartyPopper className="w-8 h-8 text-primary" />
            </div>
            <div>
              <h1 className="text-4xl md:text-5xl font-bold text-primary">{content.heading}</h1>
              <p className="text-lg text-muted-foreground">
                {content.tagline}
              </p>
            </div>
          </div>
          <p className="text-xl text-muted-foreground leading-relaxed max-w-4xl">
            {content.quickAnswer}
          </p>
        </div>

        {/* Two Column Layout */}
        <div className="grid lg:grid-cols-2 gap-12 items-start">
          <PartiesInformation config={cmsConfig} onChooseOption={(i) => setSelectedPartyOption(partyOptions[i])} />

          {/* Right Column - Booking Form */}
          <Card className="p-8 sticky top-8 min-w-0">
            <h3 className="text-2xl font-bold text-primary mb-6">
              {cmsConfig?.formConfig?.formTitle || "Book Your Party"}
            </h3>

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

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
              <div>
                <Label className="text-base font-medium">
                  {formText.occasionOptional}
                </Label>
                <Select value={watch("occasion") || "birthday"} onValueChange={(value) => setValue("occasion", value as PartiesFormData["occasion"])}>
                  <SelectTrigger className="mt-2">
                    <SelectValue
                      placeholder={formText.selectOccasionPlaceholder}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="birthday">Birthday Party</SelectItem>
                    <SelectItem value="anniversary">Anniversary</SelectItem>
                    <SelectItem value="reunion">Family Reunion</SelectItem>
                    <SelectItem value="other">Other Celebration</SelectItem>
                  </SelectContent>
                </Select>
                {errors.occasion && <p className="text-destructive text-sm mt-1">{errors.occasion.message}</p>}
              </div>

              <div>
                <Label htmlFor="parentName" className="text-base font-medium">
                  {formText.organizerName} *
                  {autoFilledFields.has("parentName") && <AutoFilledBadge />}
                </Label>
                <Input
                  id="parentName"
                  {...register("parentName")}
                  className="mt-2"
                  placeholder={formText.enterYourFullNamePlaceholder}
                />
                {errors.parentName && <p className="text-destructive text-sm mt-1">{errors.parentName.message}</p>}
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <Label className="text-base font-medium">{formText.childrenInformation} *</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => appendChild({ childName: "", dateOfBirth: undefined, specialNeeds: "" })}
                  >
                    <Plus className="w-4 h-4 mr-1" />
                    {cmsConfig.formConfig.buttons.addChild || "Add Child"}
                  </Button>
                </div>

                <div className="space-y-4">
                  {childrenFields.map((field, index) => (
                    <div key={field.id} className="border rounded-lg p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="font-medium text-sm">{index === 0 ? formText.birthdayChildHeading : `${formText.childHeading} ${index + 1}`}</h4>
                        {childrenFields.length > 1 && (
                          <Button type="button" variant="destructive" size="sm" onClick={() => removeChild(index)}>
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        )}
                      </div>

                      <div>
                        <Label className="text-sm">{formText.childName}</Label>
                        <Input
                          {...register(`children.${index}.childName`)}
                          className="mt-1"
                          placeholder={formText.enterChildSFullNamePlaceholder}
                        />
                        {errors.children?.[index]?.childName && (
                          <p className="text-destructive text-sm mt-1">{errors.children[index]?.childName?.message}</p>
                        )}
                      </div>

                      <Controller
                        name={`children.${index}.dateOfBirth`}
                        control={control}
                        render={({ field }) => (
                          <DatePickerField
                            label={formText.dateOfBirthLabel}
                            placeholder={formText.selectDateOfBirthPlaceholder}
                            value={field.value}
                            onChange={field.onChange}
                            error={errors.children?.[index]?.dateOfBirth?.message}
                            required
                          />
                        )}
                      />

                      <div>
                        <Label className="text-sm">{formText.medicalOrAllergyNotesOptional}</Label>
                        <Input
                          {...register(`children.${index}.specialNeeds`)}
                          className="mt-1"
                          placeholder={formText.allergiesMedicalConditionsEtcPlaceholder}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                {errors.children && typeof errors.children.message === "string" && (
                  <p className="text-destructive text-sm mt-1">{errors.children.message}</p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div><Label htmlFor="childrenCount">{formText.numberOfChildren} *</Label><Input id="childrenCount" type="number" min={1} {...register("childrenCount")} className="mt-2" />{errors.childrenCount && <p className="text-sm text-destructive">{errors.childrenCount.message}</p>}</div>
                <div><Label htmlFor="adultsBilled">{formText.adultsToAddToTheBillOptional}</Label><Input id="adultsBilled" type="number" min={0} {...register("adultsBilled")} className="mt-2" />{errors.adultsBilled && <p className="text-sm text-destructive">{errors.adultsBilled.message}</p>}</div>
              </div>
              <div>
                <Label>{formText.package} *</Label>
                <Select value={selectedPackage || ""} onValueChange={(v) => setValue("packageType", v as PartiesFormData["packageType"], { shouldValidate: true })}>
                  <SelectTrigger aria-label={formText.packageLabel} className="mt-2"><SelectValue placeholder={formText.selectPackagePlaceholder} /></SelectTrigger>
                  <SelectContent>{packageOptions.map((p) => <SelectItem key={p.key} value={p.key}>{partyPackageLabel(p, ageBand)}</SelectItem>)}</SelectContent>
                </Select>
                <p className="text-sm text-muted-foreground mt-1">{ageBand === "toddler" ? "2 and under" : ageBand === "teen" ? "16+ years" : ageBand === "child" ? "3–15 years" : "Birthday child's age on the party date"}</p>
                {errors.packageType && <p className="text-sm text-destructive">{errors.packageType.message}</p>}
              </div>

              <div>
                <Label className="text-base font-medium">{formText.eventTiming} *</Label>
                <Select value={watch("eventTiming") || "day"} onValueChange={(value) => setValue("eventTiming", value as PartiesFormData["eventTiming"], { shouldValidate: true })}>
                  <SelectTrigger className="mt-2">
                    <SelectValue placeholder={formText.selectEventTimingPlaceholder} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="day">During the Day</SelectItem>
                    <SelectItem value="night">During the Night</SelectItem>
                    <SelectItem value="both">Both Day and Night</SelectItem>
                  </SelectContent>
                </Select>
                {errors.eventTiming && <p className="text-destructive text-sm mt-1">{errors.eventTiming.message}</p>}
              </div>

              <Controller
                name="eventDate"
                control={control}
                render={({ field }) => (
                  <DatePickerField
                    label={formText.eventDateLabel}
                    placeholder={formText.selectEventDatePlaceholder}
                    value={field.value}
                    onChange={field.onChange}
                    error={errors.eventDate?.message}
                    disabledDates={fullDays.map(parseLocalDate)} minDate={parseLocalDate(dateKey(new Date()))}
                    required
                  />
                )}
              />

              {daySlots.length > 0 && <p className="text-sm text-muted-foreground">Unavailable times: {daySlots.map((s) => `${s.start}–${s.end}`).join(", ")}</p>}
              {timeConflict && <p role="alert" className="text-sm text-destructive">This time is already booked. Choose another time or date.</p>}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="startTime" className="text-base font-medium">
                    {formText.startTime} *
                  </Label>
                  <Input id="startTime" type="time" {...register("startTime")} className="mt-2" />
                  {errors.startTime && <p className="text-destructive text-sm mt-1">{errors.startTime.message}</p>}
                </div>

                <div>
                  <Label htmlFor="endTime" className="text-base font-medium">
                    {formText.endTime} *
                  </Label>
                  <Input id="endTime" type="time" {...register("endTime")} className="mt-2" />
                  {errors.endTime && <p className="text-destructive text-sm mt-1">{errors.endTime.message}</p>}
                </div>
              </div>

              <div>
                <Label className="text-base font-medium">{formText.location} *</Label>
                <Select
                  value={selectedLocation ?? ""}
                  onValueChange={(value) => setValue("location", value as PartiesFormData["location"], { shouldValidate: true })}
                >
                  <SelectTrigger className="mt-2" aria-label={formText.locationLabel}>
                    <SelectValue placeholder={formText.selectLocationPlaceholder} />
                  </SelectTrigger>
                  <SelectContent>
                    {pricing.venues.map((v) => <SelectItem key={v.key} value={v.key}>{v.label}</SelectItem>)}
                  </SelectContent>
                </Select>
                {errors.location && <p className="text-destructive text-sm mt-1">{errors.location.message}</p>}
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
                  {venueError && <p className="text-destructive text-sm mt-1">{venueError}</p>}
                </div>
              )}

              <div>
                <Label className="text-base font-medium">{formText.extras}</Label>
                <div className="mt-3 space-y-3">{pricing.extras.map((extra) => (
                  <div key={extra.key} className="flex items-center gap-3">
                    <Checkbox id={`extra-${extra.key}`} checked={selectedExtras.includes(extra.key)}
                      disabled={(extra.needsArchery && selectedLocation !== "ngong") || (extra.needsSound && partyVenue(pricing, selectedLocation)?.soundSystemAllowed === false)}
                      onCheckedChange={(v) => setValue("extras", v === true ? [...new Set([...selectedExtras, extra.key])] : selectedExtras.filter((e) => e !== extra.key), { shouldValidate: true })} />
                    <Label htmlFor={`extra-${extra.key}`}>{extra.label} — {extra.price === null ? "on request" : `${formatKes(extra.price)} per ${extra.per}`}{extra.needsArchery ? " (Ngong only)" : ""}{extra.needsSound && partyVenue(pricing, selectedLocation)?.soundSystemAllowed === false ? " (not allowed at this venue)" : ""}</Label>
                  </div>
                ))}</div>
                {errors.extras && <p className="text-sm text-destructive">{errors.extras.message}</p>}
              </div>
              <div className="border rounded-lg p-4 bg-primary/5" aria-label={formText.partyEstimateLabel}>
                <h4 className="font-semibold mb-2">{formText.priceEstimate}</h4>
                {estimate?.calculatedTotal !== null && estimate?.calculatedTotal !== undefined ? <>
                  <p className="text-xl font-bold text-primary">{formatKes(estimate.calculatedTotal)} <span className="text-sm font-normal text-muted-foreground">(about US${partyUsd(estimate.calculatedTotal, pricing)})</span></p>
                  <p className="text-sm">{estimate.children} children × {formatKes(estimate.ratePerChild || 0)} per child</p>
                  {estimate.lines.slice(1).map((l) => <p key={l.description} className="text-sm">{l.description}: {formatKes(l.line_total)}</p>)}
                </> : <p className="text-sm text-muted-foreground">Choose a package and number of children.</p>}
                {!!estimate?.quoted.length && <p className="text-sm mt-2"><strong>Quoted separately:</strong> {estimate.quoted.join(", ")}</p>}
                {estimate?.parkEntryIncluded && <p className="text-sm mt-2">Forest entry for the children is included in this package.</p>}
                {estimate?.entryAtGate && <p className="text-sm mt-2 font-medium" role="note">{pricing.gateFeeNote}</p>}
                <p className="text-xs text-muted-foreground mt-2">US$ guide at KES {pricing.usdRate} = US$1.</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="email" className="text-base font-medium">
                    {formText.email} *{autoFilledFields.has("email") && <AutoFilledBadge />}
                  </Label>
                  <Input id="email" type="email" {...register("email")} className="mt-2" placeholder={formText.yourEmailComPlaceholder} />
                  {errors.email && <p className="text-destructive text-sm mt-1">{errors.email.message}</p>}
                </div>
                <div>
                  <Label htmlFor="phone" className="text-base font-medium">
                    {formText.phone} *{autoFilledFields.has("phone") && <AutoFilledBadge />}
                  </Label>
                  <Input id="phone" {...register("phone")} className="mt-2" placeholder={formText.phonePlaceholder} />
                  {errors.phone && <p className="text-destructive text-sm mt-1">{errors.phone.message}</p>}
                </div>
              </div>

              <Controller
                name="participationConsent"
                control={control}
                render={({ field }) => (
                  <ParticipationConsentDialog
                    checked={field.value === true}
                    onCheckedChange={(v) => field.onChange(v ? true : undefined)}
                    error={errors.participationConsent?.message}
                    variant="child"
                    eventName="Party"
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
                  I agree to the terms and conditions and consent to my child's participation in the party activities. *
                </Label>
              </div>
              {errors.consent && <p className="text-destructive text-sm">{errors.consent.message}</p>}

              <div className="flex flex-wrap gap-4 pt-4">
                <RefundPolicyDialog variant="parties" terms={content.cancellation} />
              </div>

              <div className="space-y-3">
                {estimate?.payable && <Button type="submit" className="w-full" disabled={isSubmitting || timeConflict} onClick={() => { submitActionRef.current = "pay"; }}>{cmsConfig.formConfig.buttons.payInFull || "Pay in full"}</Button>}
                <Button type="submit" variant="outline" className="w-full" disabled={isSubmitting || timeConflict} onClick={() => { submitActionRef.current = "book"; }}>{isSubmitting ? "Submitting..." : cmsConfig.formConfig.buttons.submit || "Book only"}</Button>
                <p className="text-xs text-muted-foreground">{estimate?.quoted.length ? "Book only: our team will quote the remaining items before payment." : "Pay in full to reserve your time. Book only sends a quotation without reserving the slot."}{estimate?.payable && estimate.entryAtGate ? ` ${pricing.gateFeeNote}` : ""}</p>
              </div>
            </form>
          </Card>
        </div>
      </div>

      <Dialog open={!!result} onOpenChange={(open) => { if (!open) setResult(null); }}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto"><DialogHeader>
          <DialogTitle>{result?.kind === "paid" ? "Booking confirmed" : result?.kind === "conflict" ? "Payment received: time needs attention" : result?.kind === "payment-issue" ? "Payment not yet confirmed" : "Booking request received"}</DialogTitle>
          <DialogDescription>{result?.message || (result?.kind === "paid" ? "Payment confirmed. Your confirmation and QR code are on their way by email." : "Your booking request is saved. Your quotation is on its way by email; your time is not reserved.")}</DialogDescription>
        </DialogHeader>
          <p className="text-sm">Booking number: {result?.quoteNumber}</p>
          {result?.qrCodeDataUrl && <img src={result.qrCodeDataUrl} alt="Booking QR code" width={180} height={180} className="mx-auto" />}
          {result?.kind === "enquiry" && <Button variant="outline" onClick={() => { void downloadQuotation().catch(() => toast.error("Could not download the quotation")); }}><Download className="w-4 h-4 mr-2" /> Download quotation (PDF)</Button>}
          <Button onClick={() => setResult(null)}>Close</Button>
        </DialogContent>
      </Dialog>

      {/* Party Option Detail Dialog */}
      <Dialog open={!!selectedPartyOption} onOpenChange={() => setSelectedPartyOption(null)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center gap-3 mb-2">
              <div className="bg-primary/10 rounded-full p-3 text-primary">{selectedPartyOption?.icon}</div>
              <DialogTitle className="text-2xl">{selectedPartyOption?.title}</DialogTitle>
            </div>
            <DialogDescription className="text-base text-foreground">
              {selectedPartyOption?.fullDescription}
            </DialogDescription>
          </DialogHeader>

          <div className="mt-4 space-y-4">
            <div>
              <h4 className="font-semibold mb-3">What's Included:</h4>
              <ul className="space-y-2">
                {selectedPartyOption?.features.map((feature, index) => (
                  <li key={index} className="flex items-start gap-2 text-muted-foreground">
                    <CheckCircle className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                    {feature}
                  </li>
                ))}
              </ul>
            </div>

            {selectedPartyOption?.note && (
              <div className="bg-accent/50 rounded-lg p-4">
                <p className="text-sm text-muted-foreground italic">
                  <strong>Note:</strong> {selectedPartyOption.note}
                </p>
              </div>
            )}

            <div className="bg-primary/5 rounded-lg p-4">
              <p className="text-sm font-medium text-primary">{selectedPartyOption?.idealFor}</p>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default PartiesProgram;
