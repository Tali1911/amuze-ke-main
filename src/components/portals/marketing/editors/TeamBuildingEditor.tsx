import { ProgramFormTextEditor } from "./ProgramFormTextEditor";
import React, { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cmsService } from "@/services/cmsService";
import MediaUploader from "./MediaUploader";
import TeamBuildingDateManager from "./TeamBuildingDateManager";
import {
  TeamBuildingContent,
  TeamBuildingPageConfig,
  defaultTeamBuildingConfig,
  mergeTeamBuildingConfig,
} from "@/hooks/useTeamBuildingPageConfig";
import { TeamBuildingVenueRate, normalizeTbPricing } from "@/utils/teamBuildingPricing";

interface TeamBuildingEditorProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: () => void;
  /** Tab to open on, e.g. "form" when opened from the Forms list. */
  initialTab?: string;
}

interface RowField {
  key: string;
  label: string;
  long?: boolean;
}

/** A list of rows with the same few text boxes, used for every repeating section of the page. */
export const RowsEditor = <T extends object>({
  title,
  rows,
  fields,
  onChange,
  fixed = false,
}: {
  title: string;
  rows: T[];
  fields: RowField[];
  onChange: (rows: T[]) => void;
  fixed?: boolean;
}) => (
  <div className="space-y-3">
    <div className="flex justify-between items-center">
      <h3 className="text-lg font-semibold">{title}</h3>
      {!fixed && (
        <Button size="sm" variant="outline" onClick={() => onChange([...rows, Object.fromEntries(fields.map((f) => [f.key, ""])) as T])}>
          <Plus className="h-4 w-4 mr-1" /> Add
        </Button>
      )}
    </div>
    {rows.map((row, index) => (
      <div key={index} className="flex gap-3 items-start border rounded-lg p-3">
        <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {fields.map((field) => (
            <div key={field.key} className={field.long ? "space-y-1 sm:col-span-2" : "space-y-1"}>
              <Label className="text-xs">{field.label}</Label>
              {field.long ? (
                <Textarea
                  rows={2}
                  value={(row as Record<string, string | undefined>)[field.key] ?? ""}
                  onChange={(e) => onChange(rows.map((r, i) => (i === index ? { ...r, [field.key]: e.target.value } : r)))}
                />
              ) : (
                <Input
                  value={(row as Record<string, string | undefined>)[field.key] ?? ""}
                  onChange={(e) => onChange(rows.map((r, i) => (i === index ? { ...r, [field.key]: e.target.value } : r)))}
                />
              )}
            </div>
          ))}
        </div>
        {!fixed && (
          <Button variant="ghost" size="sm" aria-label={`Remove ${title} row ${index + 1}`} onClick={() => onChange(rows.filter((_, i) => i !== index))}>
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        )}
      </div>
    ))}
  </div>
);

export const LinesEditor = ({ label, value, onChange }: { label: string; value: string[]; onChange: (lines: string[]) => void }) => (
  <div className="space-y-2">
    <Label>{label} (one per line)</Label>
    <Textarea rows={Math.max(3, value.length + 1)} value={value.join("\n")} onChange={(e) => onChange(e.target.value.split("\n"))} />
  </div>
);

export const TextField = ({ label, value, onChange, rows }: { label: string; value: string; onChange: (v: string) => void; rows?: number }) => (
  <div className="space-y-2">
    <Label>{label}</Label>
    {rows ? <Textarea rows={rows} value={value} onChange={(e) => onChange(e.target.value)} /> : <Input value={value} onChange={(e) => onChange(e.target.value)} />}
  </div>
);

const VENUE_SWITCHES: Array<{ key: keyof TeamBuildingVenueRate; label: string }> = [
  { key: "overnightAllowed", label: "Overnights allowed" },
  { key: "archeryAllowed", label: "Archery available" },
  { key: "soundSystemAllowed", label: "Sound systems allowed" },
  { key: "quoted", label: "Always quoted" },
  { key: "shortFormatOnly", label: "Team Starter (2–3 hours) only" },
  { key: "lockOnPayment", label: "Lock the date when paid" },
];

export const TeamBuildingEditor: React.FC<TeamBuildingEditorProps> = ({ isOpen, onClose, onSave, initialTab = "content" }) => {
  const [config, setConfig] = useState<TeamBuildingPageConfig>(defaultTeamBuildingConfig);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    (async () => {
      setIsLoading(true);
      try {
        const saved = await cmsService.getContentBySlug("team-building-page", "experience_page");
        if (!cancelled) setConfig(mergeTeamBuildingConfig(saved?.metadata?.pageConfig));
      } catch (error) {
        console.error("Error loading team building config:", error);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const lines = (list: string[]) => list.map((l) => l.trim()).filter(Boolean);
      const pageConfig = {
        ...config,
        content: { ...config.content, included: lines(config.content.included), safety: lines(config.content.safety) },
        pricing: normalizeTbPricing(config.pricing),
      };
      await cmsService.updateExperiencePageConfig("team-building", { pageConfig });
      window.dispatchEvent(new CustomEvent("cms-content-updated"));
      toast.success("Team Building page saved successfully");
      onSave();
      onClose();
    } catch (error) {
      console.error("Error saving team building config:", error);
      toast.error("Failed to save changes");
    } finally {
      setIsSaving(false);
    }
  };

  const content = config.content;
  const setContent = <K extends keyof TeamBuildingContent>(key: K, value: TeamBuildingContent[K]) =>
    setConfig((c) => ({ ...c, content: { ...c.content, [key]: value } }));
  const setVenue = (index: number, patch: Partial<Record<keyof TeamBuildingVenueRate, unknown>>) =>
    setConfig((c) => ({
      ...c,
      pricing: { ...c.pricing, venues: c.pricing.venues.map((v, i) => (i === index ? ({ ...v, ...patch } as TeamBuildingVenueRate) : v)) },
    }));
  const setPackage = (index: number, patch: Record<string, unknown>) =>
    setConfig((c) => ({
      ...c,
      pricing: { ...c.pricing, packages: c.pricing.packages.map((p, i) => (i === index ? ({ ...p, ...patch } as typeof p) : p)) },
    }));
  const setTierLimit = (index: number, value: string) =>
    setConfig((c) => ({
      ...c,
      pricing: { ...c.pricing, tierLimits: c.pricing.tierLimits.map((l, i) => (i === index ? (value as unknown as number) : l)) },
    }));
  const setPricingNumber = (key: "minGroupSize" | "parallelCircuitsAbove" | "overnightNoticeDays", value: string) =>
    setConfig((c) => ({ ...c, pricing: { ...c.pricing, [key]: value as unknown as number } }));
  const setForm = (group: "buttons" | "messages", key: string, value: string) =>
    setConfig((c) => ({ ...c, formConfig: { ...c.formConfig, [group]: { ...c.formConfig[group], [key]: value } } }));

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit Team Building Page</DialogTitle>
          <DialogDescription>Update the page wording, programmes, rates, form wording, search settings and locked dates</DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex items-center justify-center py-8">Loading...</div>
        ) : (
          <Tabs defaultValue={initialTab} className="space-y-4">
            <TabsList className="flex flex-wrap h-auto justify-start gap-1">
              <TabsTrigger value="content">Page</TabsTrigger>
              <TabsTrigger value="programmes">Programmes</TabsTrigger>
              <TabsTrigger value="rates">Venues & Rates</TabsTrigger>
              <TabsTrigger value="sections">Sections</TabsTrigger>
              <TabsTrigger value="faq">Questions</TabsTrigger>
              <TabsTrigger value="form">Form</TabsTrigger>
              <TabsTrigger value="seo">SEO</TabsTrigger>
              <TabsTrigger value="dates">Locked Dates</TabsTrigger>
            </TabsList>

            <TabsContent value="content" className="space-y-4">
              <TextField label="Main heading" value={content.heading} onChange={(v) => setContent("heading", v)} />
              <TextField label="Line under the heading" value={content.tagline} onChange={(v) => setContent("tagline", v)} />
              <TextField label="Quick answer (shown under the heading)" value={content.quickAnswer} onChange={(v) => setContent("quickAnswer", v)} rows={5} />
              <TextField label="Introduction" value={content.intro} onChange={(v) => setContent("intro", v)} rows={4} />
              <div className="space-y-2">
                <Label>Featured Media</Label>
                <MediaUploader
                  mediaUrl={config.featuredMediaUrl}
                  mediaType={config.mediaType}
                  onMediaTypeChange={(type) => setConfig({ ...config, mediaType: type })}
                  onMediaUrlChange={(url) => setConfig({ ...config, featuredMediaUrl: url })}
                  storagePath="team-building"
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

            <TabsContent value="programmes" className="space-y-4">
              <p className="text-sm text-muted-foreground">
                The seven programmes are fixed on the booking form; you can change their names and descriptions here.
              </p>
              <RowsEditor
                title="Seven programmes"
                fixed
                rows={content.programmes}
                fields={[
                  { key: "name", label: "Name" },
                  { key: "bestFor", label: "Best for" },
                  { key: "whatHappens", label: "What happens", long: true },
                ]}
                onChange={(rows) => setContent("programmes", rows)}
              />
            </TabsContent>

            <TabsContent value="rates" className="space-y-4">
              <p className="text-sm text-muted-foreground">
                These rates drive the rates table on the page, the price estimate on the form and the amount charged for "Pay in full".
                Each package has a price per person for small, medium and large groups.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <TextField label="Small group: up to (people)" value={String(config.pricing.tierLimits[0])} onChange={(v) => setTierLimit(0, v)} />
                <TextField label="Medium group: up to (people)" value={String(config.pricing.tierLimits[1])} onChange={(v) => setTierLimit(1, v)} />
              </div>
              {config.pricing.packages.map((pkg, index) => (
                <div key={pkg.key} className="border rounded-lg p-3 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">Package name</Label>
                      <Input value={pkg.label} onChange={(e) => setPackage(index, { label: e.target.value })} />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Activities</Label>
                      <Input value={pkg.activities} onChange={(e) => setPackage(index, { activities: e.target.value })} />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Duration</Label>
                      <Input value={pkg.duration} onChange={(e) => setPackage(index, { duration: e.target.value })} />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {["Small group", "Medium group", "Large group"].map((band, tier) => (
                      <div key={band} className="space-y-1">
                        <Label className="text-xs">{band} (KES per person)</Label>
                        <Input
                          type="number"
                          min={1}
                          aria-label={`${pkg.label} ${band.toLowerCase()} price per person`}
                          value={pkg.rates[tier] ?? ""}
                          onChange={(e) => setPackage(index, { rates: pkg.rates.map((r, i) => (i === tier ? e.target.value : r)) })}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {config.pricing.venues.map((venue, index) => (
                <div key={venue.key} className="border rounded-lg p-3 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">Venue name</Label>
                      <Input value={venue.label} onChange={(e) => setVenue(index, { label: e.target.value })} />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Extra per person (KES, on top of the package)</Label>
                      <Input
                        type="number"
                        min={0}
                        aria-label={`${venue.label} extra per person`}
                        value={venue.extraPerPerson}
                        onChange={(e) => setVenue(index, { extraPerPerson: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Event fee (KES, once per event)</Label>
                      <Input
                        type="number"
                        min={0}
                        aria-label={`${venue.label} event fee`}
                        value={venue.eventFee}
                        onChange={(e) => setVenue(index, { eventFee: e.target.value })}
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-x-6 gap-y-2">
                    {VENUE_SWITCHES.map((item) => (
                      <label key={item.key} className="flex items-center gap-2 text-sm">
                        <Checkbox checked={venue[item.key] === true} onCheckedChange={(v) => setVenue(index, { [item.key]: v === true })} />
                        {item.label}
                      </label>
                    ))}
                  </div>
                </div>
              ))}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <TextField label="Smallest group" value={String(config.pricing.minGroupSize)} onChange={(v) => setPricingNumber("minGroupSize", v)} />
                <TextField label="Parallel circuits above (people)" value={String(config.pricing.parallelCircuitsAbove)} onChange={(v) => setPricingNumber("parallelCircuitsAbove", v)} />
                <TextField label="Overnight notice (days)" value={String(config.pricing.overnightNoticeDays)} onChange={(v) => setPricingNumber("overnightNoticeDays", v)} />
              </div>
              <TextField label="Note under the rates table" value={content.ratesNote} onChange={(v) => setContent("ratesNote", v)} rows={2} />
              <RowsEditor
                title="Extras table"
                rows={content.extras}
                fields={[{ key: "extra", label: "Extra", long: true }, { key: "from", label: "From" }]}
                onChange={(rows) => setContent("extras", rows)}
              />
              <TextField label="Note under the extras table" value={content.extrasNote} onChange={(v) => setContent("extrasNote", v)} rows={2} />
            </TabsContent>

            <TabsContent value="sections" className="space-y-4">
              <RowsEditor
                title="How every programme works"
                rows={content.howItWorksSteps}
                fields={[{ key: "title", label: "Step" }, { key: "text", label: "Description", long: true }]}
                onChange={(rows) => setContent("howItWorksSteps", rows)}
              />
              <TextField label="After the programme" value={content.howItWorksAfter} onChange={(v) => setContent("howItWorksAfter", v)} rows={2} />
              <LinesEditor label="What's included" value={content.included} onChange={(v) => setContent("included", v)} />
              <TextField label="Please bring" value={content.bring} onChange={(v) => setContent("bring", v)} rows={3} />
              <LinesEditor label="Safety points" value={content.safety} onChange={(v) => setContent("safety", v)} />
              <RowsEditor
                title="Accessibility, weather and alcohol"
                rows={content.safetyNotes}
                fields={[{ key: "title", label: "Title" }, { key: "text", label: "Text", long: true }]}
                onChange={(rows) => setContent("safetyNotes", rows)}
              />
              <RowsEditor
                title="Why Choose Us"
                rows={content.whyChooseUs}
                fields={[{ key: "title", label: "Title" }, { key: "text", label: "Text", long: true }]}
                onChange={(rows) => setContent("whyChooseUs", rows)}
              />
              <RowsEditor
                title="Who We Work With"
                rows={content.audiences}
                fields={[{ key: "title", label: "Title" }, { key: "text", label: "Text", long: true }]}
                onChange={(rows) => setContent("audiences", rows)}
              />
              <TextField label="How to book" value={content.howToBook} onChange={(v) => setContent("howToBook", v)} rows={4} />
              <TextField label="Closing line" value={content.cta} onChange={(v) => setContent("cta", v)} />
            </TabsContent>

            <TabsContent value="faq" className="space-y-4">
              <RowsEditor
                title="Questions clients ask"
                rows={content.faqs}
                fields={[{ key: "question", label: "Question", long: true }, { key: "answer", label: "Answer", long: true }]}
                onChange={(rows) => setContent("faqs", rows)}
              />
            </TabsContent>

            <TabsContent value="form" className="space-y-4">
            <ProgramFormTextEditor
              value={config.formConfig.text}
              onChange={(text) => setConfig({ ...config, formConfig: { ...config.formConfig, text } })}
            />
              <TextField
                label="Form title"
                value={config.formConfig.formTitle}
                onChange={(v) => setConfig({ ...config, formConfig: { ...config.formConfig, formTitle: v } })}
              />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <TextField label='"Pay in full" button' value={config.formConfig.buttons.payInFull || ""} onChange={(v) => setForm("buttons", "payInFull", v)} />
                <TextField label='"Book" button' value={config.formConfig.buttons.submit || ""} onChange={(v) => setForm("buttons", "submit", v)} />
                <TextField label="Back link" value={config.formConfig.buttons.back || ""} onChange={(v) => setForm("buttons", "back", v)} />
              </div>
              <TextField label="Message after a booking request" value={config.formConfig.messages.successMessage || ""} onChange={(v) => setForm("messages", "successMessage", v)} />
              <TextField label="Message after a payment" value={config.formConfig.messages.paidMessage || ""} onChange={(v) => setForm("messages", "paidMessage", v)} />
              <TextField label="Message when something goes wrong" value={config.formConfig.messages.errorMessage || ""} onChange={(v) => setForm("messages", "errorMessage", v)} />
            </TabsContent>

            <TabsContent value="seo" className="space-y-4">
              <TextField label="Page title (under 60 characters)" value={config.metaTitle} onChange={(v) => setConfig({ ...config, metaTitle: v })} />
              <p className="text-xs text-muted-foreground">{config.metaTitle.length}/60 characters</p>
              <TextField label="Description (under 155 characters)" value={config.metaDescription} onChange={(v) => setConfig({ ...config, metaDescription: v })} rows={3} />
              <p className="text-xs text-muted-foreground">{config.metaDescription.length}/155 characters</p>
              <TextField label="Keywords (comma separated)" value={config.keywords} onChange={(v) => setConfig({ ...config, keywords: v })} rows={2} />
              <p className="text-sm text-muted-foreground">
                The page address stays /group-activities/team-building. Prices and the questions above are also published for search engines automatically.
              </p>
            </TabsContent>

            <TabsContent value="dates">
              <TeamBuildingDateManager pricing={normalizeTbPricing(config.pricing)} />
            </TabsContent>
          </Tabs>
        )}

        <div className="flex justify-end gap-2 pt-4 border-t">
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

export default TeamBuildingEditor;
