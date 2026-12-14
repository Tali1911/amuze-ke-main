import { ProgramFormTextEditor } from "./ProgramFormTextEditor";
import React, { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { cmsService } from "@/services/cmsService";
import MediaUploader from "./MediaUploader";
import PartiesDateManager from "./PartiesDateManager";
import { LinesEditor, RowsEditor, TextField } from "./TeamBuildingEditor";
import {
  PartiesContent,
  PartiesPageConfig,
  PartyOption,
  defaultPartiesConfig,
  mergePartiesConfig,
} from "@/hooks/usePartiesPageConfig";
import { PartyExtraRate, PartyPackageRate, PartyVenueRate, normalizePartiesPricing, partyAgeBandLabel, partyAgeRuleErrors } from "@/utils/partiesPricing";

interface PartiesPageEditorProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: () => Promise<void> | void;
  /** Tab to open on, e.g. "form" when opened from the Forms list. */
  initialTab?: string;
}

const VENUE_SWITCHES: Array<{ key: keyof PartyVenueRate; label: string }> = [
  { key: "lockOnPayment", label: "Lock the time when paid" },
  { key: "quoteOnly", label: "Always quoted (no Pay in full)" },
  { key: "archeryAllowed", label: "Archery available" },
  { key: "soundSystemAllowed", label: "Sound systems allowed" },
];

const TIER_NAMES = ["Small group", "Medium group", "Large group"];

export const PartiesPageEditor: React.FC<PartiesPageEditorProps> = ({ isOpen, onClose, onSave, initialTab = "content" }) => {
  const [config, setConfig] = useState<PartiesPageConfig>(defaultPartiesConfig);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    (async () => {
      setIsLoading(true);
      try {
        const saved = await cmsService.getContentBySlug("parties-page", "experience_page");
        if (!cancelled) setConfig(mergePartiesConfig(saved?.metadata?.pageConfig));
      } catch (error) {
        console.error("Error loading parties config:", error);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const handleSave = async () => {
    const ageErrors = partyAgeRuleErrors(config.pricing.ageRules);
    if (ageErrors.length) {
      toast.error(ageErrors[0]);
      return;
    }
    setIsSaving(true);
    try {
      const lines = (list: string[]) => list.map((l) => l.trim()).filter(Boolean);
      const c = config.content;
      const pageConfig = {
        ...config,
        content: {
          ...c,
          included: lines(c.included),
          parentsBring: lines(c.parentsBring),
          hostRules: lines(c.hostRules),
          howToBook: lines(c.howToBook),
          cancellation: lines(c.cancellation),
        },
        partyOptions: config.partyOptions.map((o) => ({ ...o, features: lines(o.features) })),
        pricing: normalizePartiesPricing(config.pricing),
      };
      await cmsService.updateExperiencePageConfig("parties", { pageConfig });
      window.dispatchEvent(new CustomEvent("cms-content-updated"));
      toast.success("Parties page saved successfully");
      await onSave();
      onClose();
    } catch (error) {
      console.error("Error saving parties config:", error);
      toast.error("Failed to save changes");
    } finally {
      setIsSaving(false);
    }
  };

  const content = config.content;
  const pricing = config.pricing;
  const setContent = <K extends keyof PartiesContent>(key: K, value: PartiesContent[K]) =>
    setConfig((c) => ({ ...c, content: { ...c.content, [key]: value } }));
  const setPricing = (patch: Record<string, unknown>) =>
    setConfig((c) => ({ ...c, pricing: { ...c.pricing, ...patch } as PartiesPageConfig["pricing"] }));
  const setPackage = (index: number, patch: Partial<Record<keyof PartyPackageRate, unknown>>) =>
    setPricing({ packages: pricing.packages.map((p, i) => (i === index ? { ...p, ...patch } : p)) });
  const setExtra = (index: number, patch: Partial<Record<keyof PartyExtraRate, unknown>>) =>
    setPricing({ extras: pricing.extras.map((e, i) => (i === index ? { ...e, ...patch } : e)) });
  const setVenue = (index: number, patch: Partial<Record<keyof PartyVenueRate, unknown>>) =>
    setPricing({ venues: pricing.venues.map((v, i) => (i === index ? { ...v, ...patch } : v)) });
  const setOption = (index: number, patch: Partial<PartyOption>) =>
    setConfig((c) => ({ ...c, partyOptions: c.partyOptions.map((o, i) => (i === index ? { ...o, ...patch } : o)) }));
  const setFormText = (group: "buttons" | "messages", key: string, value: string) =>
    setConfig((c) => ({ ...c, formConfig: { ...c.formConfig, [group]: { ...c.formConfig[group], [key]: value } } }));
  const tierHeading = (i: number) =>
    i === 0
      ? `${TIER_NAMES[0]} (up to ${pricing.tierLimits[0]} children)`
      : i === 1
        ? `${TIER_NAMES[1]} (up to ${pricing.tierLimits[1]})`
        : `${TIER_NAMES[2]} (more than ${pricing.tierLimits[1]})`;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit Birthday Parties Page</DialogTitle>
          <DialogDescription>Page wording, packages and prices, extras, venues, form text, SEO and locked party times</DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex items-center justify-center py-8">Loading...</div>
        ) : (
          <Tabs defaultValue={initialTab} className="space-y-4">
            <TabsList className="flex flex-wrap h-auto justify-start gap-1">
              <TabsTrigger value="content">Page</TabsTrigger>
              <TabsTrigger value="packages">Packages & Prices</TabsTrigger>
              <TabsTrigger value="venues">Extras & Venues</TabsTrigger>
              <TabsTrigger value="sections">Sections</TabsTrigger>
              <TabsTrigger value="cards">Party Cards</TabsTrigger>
              <TabsTrigger value="faq">Questions</TabsTrigger>
              <TabsTrigger value="form">Form</TabsTrigger>
              <TabsTrigger value="seo">SEO</TabsTrigger>
              <TabsTrigger value="dates">Locked Times</TabsTrigger>
            </TabsList>

            <TabsContent value="content" className="space-y-4">
              <TextField label="Main heading" value={content.heading} onChange={(v) => setContent("heading", v)} />
              <TextField label="Line under the heading" value={content.tagline} onChange={(v) => setContent("tagline", v)} />
              <TextField label="Quick answer (shown under the heading)" value={content.quickAnswer} onChange={(v) => setContent("quickAnswer", v)} rows={5} />
              <div className="space-y-2">
                <Label>Featured Media</Label>
                <MediaUploader
                  mediaUrl={config.featuredMediaUrl}
                  mediaType={config.mediaType}
                  onMediaTypeChange={(type) => setConfig({ ...config, mediaType: type })}
                  onMediaUrlChange={(url) => setConfig({ ...config, featuredMediaUrl: url })}
                  storagePath="parties"
                />
              </div>
              <TextField label="Picture description (alt text)" value={content.imageAlt} onChange={(v) => setContent("imageAlt", v)} />
              <RowsEditor
                title="Quick facts"
                rows={content.quickFacts}
                fields={[{ key: "question", label: "Question" }, { key: "answer", label: "Answer", long: true }]}
                onChange={(rows) => setContent("quickFacts", rows)}
              />
            </TabsContent>

            <TabsContent value="packages" className="space-y-4">
              <p className="text-sm text-muted-foreground">
                These prices drive the estimate on the form, the amount charged for "Pay in full" and the prices table on the page.
              </p>
              <RowsEditor
                title="Choose by age"
                rows={content.ageBands}
                fields={[{ key: "title", label: "Age band" }, { key: "text", label: "What we suggest", long: true }]}
                onChange={(rows) => setContent("ageBands", rows)}
                fixed
              />
              <Card>
                <CardHeader><CardTitle className="text-base">Age eligibility</CardTitle></CardHeader>
                <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="party-toddler-max-age" className="text-xs">Oldest Little Explorers age</Label>
                    <Input
                      id="party-toddler-max-age"
                      type="number"
                      min={1}
                      step={1}
                      value={pricing.ageRules.toddlerMaxAge}
                      onChange={(e) => setPricing({ ageRules: { ...pricing.ageRules, toddlerMaxAge: e.target.value } })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="party-teen-min-age" className="text-xs">First teen / Adventure age</Label>
                    <Input
                      id="party-teen-min-age"
                      type="number"
                      min={3}
                      max={18}
                      step={1}
                      value={pricing.ageRules.teenMinAge}
                      onChange={(e) => setPricing({ ageRules: { ...pricing.ageRules, teenMinAge: e.target.value } })}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground sm:col-span-2">
                    {partyAgeBandLabel("toddler", pricing.ageRules)}: Little Explorers only · {partyAgeBandLabel("child", pricing.ageRules)}: other packages · {partyAgeBandLabel("teen", pricing.ageRules)}: Adventure names
                  </p>
                </CardContent>
              </Card>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Small group: up to this many children</Label>
                  <Input type="number" min={1} value={pricing.tierLimits[0]} onChange={(e) => setPricing({ tierLimits: [e.target.value, pricing.tierLimits[1]] })} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Medium group: up to this many children</Label>
                  <Input type="number" min={2} value={pricing.tierLimits[1]} onChange={(e) => setPricing({ tierLimits: [pricing.tierLimits[0], e.target.value] })} />
                </div>
              </div>
              {pricing.packages.map((pkg, index) => (
                <div key={pkg.key} className="border rounded-lg p-3 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">Package name</Label>
                      <Input value={pkg.label} onChange={(e) => setPackage(index, { label: e.target.value })} />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Name for ages {pricing.ageRules.teenMinAge}+</Label>
                      <Input value={pkg.teenLabel} onChange={(e) => setPackage(index, { teenLabel: e.target.value })} />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <Label className="text-xs">Short description</Label>
                      <Input value={pkg.description} onChange={(e) => setPackage(index, { description: e.target.value })} />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {pkg.rates.map((rate, tier) => (
                      <div key={tier} className="space-y-1">
                        <Label className="text-xs">{tierHeading(tier)}: KES per child</Label>
                        <Input
                          type="number"
                          min={1}
                          aria-label={`${pkg.label} ${TIER_NAMES[tier]} price per child`}
                          value={rate}
                          onChange={(e) => setPackage(index, { rates: pkg.rates.map((r, i) => (i === tier ? e.target.value : r)) })}
                        />
                      </div>
                    ))}
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={pkg.parkEntryIncluded} onCheckedChange={(v) => setPackage(index, { parkEntryIncluded: v === true })} />
                    Forest entry included (Karura and Ngong)
                  </label>
                  {pkg.toddlerOnly && <p className="text-xs text-muted-foreground">Offered only when the birthday child is {pricing.ageRules.toddlerMaxAge} or under.</p>}
                </div>
              ))}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Forest entry per adult (KES)</Label>
                  <Input
                    type="number"
                    min={0}
                    aria-label="Forest entry per adult"
                    value={pricing.adultEntryRate ?? ""}
                    onChange={(e) => setPricing({ adultEntryRate: e.target.value === "" ? null : e.target.value })}
                  />
                  <p className="text-xs text-muted-foreground">While empty, adults are recorded but not charged online; the gate-fee note below is shown instead.</p>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">US$ guide: KES to one US dollar</Label>
                  <Input type="number" min={1} value={pricing.usdRate} onChange={(e) => setPricing({ usdRate: e.target.value })} />
                </div>
              </div>
              <TextField label="Gate-fee note (shown when the amount leaves out forest gate fees)" value={pricing.gateFeeNote} onChange={(v) => setPricing({ gateFeeNote: v })} rows={2} />
              <TextField label="Note under the prices table" value={content.packagesNote} onChange={(v) => setContent("packagesNote", v)} rows={2} />
            </TabsContent>

            <TabsContent value="venues" className="space-y-4">
              <h3 className="text-lg font-semibold">Extras</h3>
              <p className="text-sm text-muted-foreground">Leave the price empty for an extra that is "on request" and quoted by the team.</p>
              {pricing.extras.map((extra, index) => (
                <div key={extra.key} className="border rounded-lg p-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Extra</Label>
                    <Input value={extra.label} onChange={(e) => setExtra(index, { label: e.target.value })} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Price (KES)</Label>
                    <Input
                      type="number"
                      min={0}
                      aria-label={`${extra.label} price`}
                      value={extra.price ?? ""}
                      onChange={(e) => setExtra(index, { price: e.target.value === "" ? null : e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Charged</Label>
                    <Select value={extra.per} onValueChange={(v) => setExtra(index, { per: v })}>
                      <SelectTrigger aria-label={`${extra.label} charged per`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="child">Per child</SelectItem>
                        <SelectItem value="party">Once per party</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              ))}
              <TextField label="Note under the extras table" value={content.extrasNote} onChange={(v) => setContent("extrasNote", v)} />

              <h3 className="text-lg font-semibold pt-2">Venues</h3>
              {pricing.venues.map((venue, index) => (
                <div key={venue.key} className="border rounded-lg p-3 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">Venue name</Label>
                      <Input value={venue.label} onChange={(e) => setVenue(index, { label: e.target.value })} />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Most parties per day (0 = no limit)</Label>
                      <Input
                        type="number"
                        min={0}
                        aria-label={`${venue.label} most parties per day`}
                        value={venue.maxPerDay}
                        onChange={(e) => setVenue(index, { maxPerDay: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">What is quoted here</Label>
                      <Input value={venue.quoteReason} onChange={(e) => setVenue(index, { quoteReason: e.target.value })} />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-x-6 gap-y-2">
                    {VENUE_SWITCHES.map((s) => (
                      <label key={s.key} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={venue[s.key] === true}
                          disabled={venue.key === "overnight" && s.key === "quoteOnly"}
                          onCheckedChange={(v) => setVenue(index, { [s.key]: v === true })}
                        />
                        {s.label}
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </TabsContent>

            <TabsContent value="sections" className="space-y-4">
              <LinesEditor label="What's included" value={content.included} onChange={(v) => setContent("included", v)} />
              <LinesEditor label="What parents bring (hidden on the page while empty)" value={content.parentsBring} onChange={(v) => setContent("parentsBring", v)} />
              <TextField label="Where we host: introduction" value={content.hostIntro} onChange={(v) => setContent("hostIntro", v)} rows={2} />
              <LinesEditor label="Venue rules" value={content.hostRules} onChange={(v) => setContent("hostRules", v)} />
              <LinesEditor label="How to book: steps" value={content.howToBook} onChange={(v) => setContent("howToBook", v)} />
              <TextField label="Payment note" value={content.paymentNote} onChange={(v) => setContent("paymentNote", v)} rows={2} />
              <LinesEditor label="Cancellation terms (also shown in the refund policy on the form)" value={content.cancellation} onChange={(v) => setContent("cancellation", v)} />
            </TabsContent>

            <TabsContent value="cards" className="space-y-4">
              {config.partyOptions.map((option, index) => (
                <div key={option.id} className="border rounded-lg p-3 space-y-3">
                  <TextField label="Card title" value={option.title} onChange={(v) => setOption(index, { title: v })} />
                  <TextField label="Short description" value={option.shortDescription} onChange={(v) => setOption(index, { shortDescription: v })} rows={2} />
                  <TextField label="Full description" value={option.fullDescription} onChange={(v) => setOption(index, { fullDescription: v })} rows={3} />
                  <LinesEditor label="What's included" value={option.features} onChange={(v) => setOption(index, { features: v })} />
                  <TextField label="Ideal for" value={option.idealFor} onChange={(v) => setOption(index, { idealFor: v })} />
                  <TextField label="Note" value={option.note || ""} onChange={(v) => setOption(index, { note: v })} rows={2} />
                </div>
              ))}
            </TabsContent>

            <TabsContent value="faq" className="space-y-4">
              <RowsEditor
                title="Questions parents ask"
                rows={content.faqs}
                fields={[{ key: "question", label: "Question" }, { key: "answer", label: "Answer", long: true }]}
                onChange={(rows) => setContent("faqs", rows)}
              />
            </TabsContent>

            <TabsContent value="form" className="space-y-4">
            <ProgramFormTextEditor
              value={config.formConfig.text}
              onChange={(text) => setConfig({ ...config, formConfig: { ...config.formConfig, text } })}
            />
              <TextField label="Form title" value={config.formConfig.formTitle} onChange={(v) => setConfig({ ...config, formConfig: { ...config.formConfig, formTitle: v } })} />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <TextField label="Pay in full button" value={config.formConfig.buttons.payInFull || ""} onChange={(v) => setFormText("buttons", "payInFull", v)} />
                <TextField label="Book only button" value={config.formConfig.buttons.submit || ""} onChange={(v) => setFormText("buttons", "submit", v)} />
                <TextField label="Back link" value={config.formConfig.buttons.back || ""} onChange={(v) => setFormText("buttons", "back", v)} />
              </div>
              <TextField label="Message after Book only" value={config.formConfig.messages.successMessage || ""} onChange={(v) => setFormText("messages", "successMessage", v)} rows={2} />
              <TextField label="Message after payment" value={config.formConfig.messages.paidMessage || ""} onChange={(v) => setFormText("messages", "paidMessage", v)} rows={2} />
              <TextField label="Error message" value={config.formConfig.messages.errorMessage || ""} onChange={(v) => setFormText("messages", "errorMessage", v)} rows={2} />
            </TabsContent>

            <TabsContent value="seo" className="space-y-4">
              <div className="space-y-2">
                <Label>Meta Title</Label>
                <Input value={config.metaTitle} onChange={(e) => setConfig({ ...config, metaTitle: e.target.value })} maxLength={60} />
                <p className="text-sm text-muted-foreground">{config.metaTitle.length}/60</p>
              </div>
              <TextField label="Meta Description" value={config.metaDescription} onChange={(v) => setConfig({ ...config, metaDescription: v.slice(0, 160) })} rows={3} />
              <p className="text-sm text-muted-foreground">{config.metaDescription.length}/160</p>
              <TextField label="Keywords (comma separated)" value={config.keywords} onChange={(v) => setConfig({ ...config, keywords: v })} rows={3} />
            </TabsContent>

            <TabsContent value="dates">
              <PartiesDateManager pricing={normalizePartiesPricing(config.pricing)} />
            </TabsContent>
          </Tabs>
        )}

        <div className="flex justify-end gap-3 pt-4 border-t">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={isSaving || isLoading}>
            {isSaving ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
