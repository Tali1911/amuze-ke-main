import { ProgramFormTextEditor } from "./ProgramFormTextEditor";
import React, { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { cmsService } from '@/services/cmsService';
import {
  defaultWeekendTamashaConfig, loadWeekendTamashaConfig, WEEKEND_TAMASHA_CMS_KEY, WeekendTamashaConfig,
} from '@/hooks/useWeekendTamashaConfig';
import { mergeTamashaOptions, tamashaLocationLabel, tamashaOptionAllowsAdult } from '@/utils/weekendTamasha';
import MediaUploader from './MediaUploader';

interface WeekendTamashaEditorProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: () => void;
}

interface FieldSpec { key: string; label: string; multiline?: boolean }

/** Add, edit and remove rows of a simple list (facts, steps, themes, FAQs). */
const RowListEditor = ({ title, hint, rows, fields, onChange }: {
  title: string;
  hint?: string;
  rows: Array<Record<string, string>>;
  fields: FieldSpec[];
  onChange: (rows: Array<Record<string, string>>) => void;
}) => (
  <Card>
    <CardHeader className="flex flex-row items-center justify-between gap-2">
      <div>
        <CardTitle className="text-lg">{title}</CardTitle>
        {hint && <p className="text-sm text-muted-foreground mt-1">{hint}</p>}
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rows, Object.fromEntries(fields.map((field) => [field.key, '']))])}>
        <Plus className="h-4 w-4 mr-1" /> Add
      </Button>
    </CardHeader>
    <CardContent className="space-y-3">
      {rows.length === 0 && <p className="text-sm text-muted-foreground">Nothing added yet.</p>}
      {rows.map((row, index) => (
        <div key={index} className="flex gap-2 items-start p-3 border rounded-lg">
          <div className="flex-1 grid gap-2 sm:grid-cols-2">
            {fields.map((field) => (
              <div key={field.key} className={field.multiline ? 'sm:col-span-2' : undefined}>
                <Label className="text-xs">{field.label}</Label>
                {field.multiline ? (
                  <Textarea value={row[field.key] || ''} rows={2} onChange={(event) => onChange(rows.map((item, i) => i === index ? { ...item, [field.key]: event.target.value } : item))} />
                ) : (
                  <Input value={row[field.key] || ''} onChange={(event) => onChange(rows.map((item, i) => i === index ? { ...item, [field.key]: event.target.value } : item))} />
                )}
              </div>
            ))}
          </div>
          <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" aria-label={`Remove ${title} row ${index + 1}`} onClick={() => onChange(rows.filter((_, i) => i !== index))}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ))}
    </CardContent>
  </Card>
);

const linesToText = (lines: string[]) => lines.join('\n');
const textToLines = (text: string) => text.split('\n').map((line) => line.trim()).filter(Boolean);

export const WeekendTamashaEditor: React.FC<WeekendTamashaEditorProps> = ({ isOpen, onClose, onSave }) => {
  const [config, setConfig] = useState<WeekendTamashaConfig>(defaultWeekendTamashaConfig);
  const [isSaving, setIsSaving] = useState(false);
  const [isFetching, setIsFetching] = useState(true);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setIsFetching(true);
    loadWeekendTamashaConfig()
      .then((loaded) => { if (!cancelled) setConfig(loaded); })
      .catch(() => { if (!cancelled) setConfig(defaultWeekendTamashaConfig); })
      .finally(() => { if (!cancelled) setIsFetching(false); });
    return () => { cancelled = true; };
  }, [isOpen]);

  const set = (patch: Partial<WeekendTamashaConfig>) => setConfig((previous) => ({ ...previous, ...patch }));

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (config.options.some((option) => !Number.isFinite(Number(option.price)) || Number(option.price) < 0)) {
      toast.error('Prices must be 0 or more.');
      return;
    }
    if (config.options.some((option) => option.adultPrice !== undefined && (!Number.isFinite(Number(option.adultPrice)) || Number(option.adultPrice) < 0))) {
      toast.error('Adult prices must be 0 or more, or left blank.');
      return;
    }
    setIsSaving(true);
    try {
      const pageConfig = { ...config, options: mergeTamashaOptions(config.options) };
      const saved = await cmsService.updateExperiencePageConfig(WEEKEND_TAMASHA_CMS_KEY, { pageConfig });
      if (!saved) throw new Error('Save was not accepted');
      window.dispatchEvent(new CustomEvent('cms-content-updated'));
      toast.success('Weekend Tamasha page updated');
      onSave();
      onClose();
    } catch (error) {
      console.error('Error saving Weekend Tamasha page:', error);
      toast.error('Failed to save the Weekend Tamasha page. Your changes were not saved.');
    } finally {
      setIsSaving(false);
    }
  };

  if (isFetching) {
    return (
      <Dialog open={isOpen} onOpenChange={onClose}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Weekend Tamasha Page</DialogTitle>
            <DialogDescription>Loading…</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit Weekend Tamasha Page</DialogTitle>
          <DialogDescription>
            Update this weekend's theme, the themes for the year, prices and page text. Changes go live as soon as you save.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-6">
          <Tabs defaultValue="weekend" className="w-full">
            <TabsList className="flex flex-wrap h-auto w-full justify-start gap-1">
              <TabsTrigger value="weekend">This Weekend</TabsTrigger>
              <TabsTrigger value="themes">Year Themes</TabsTrigger>
              <TabsTrigger value="prices">Prices</TabsTrigger>
              <TabsTrigger value="content">Page Text</TabsTrigger>
              <TabsTrigger value="faq">FAQ</TabsTrigger>
              <TabsTrigger value="form">Booking Form</TabsTrigger>
              <TabsTrigger value="seo">SEO</TabsTrigger>
            </TabsList>

            <TabsContent value="weekend" className="space-y-4 pt-4">
              <Card>
                <CardHeader><CardTitle className="text-lg">This Weekend's Theme</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <Label htmlFor="wt-theme">Theme</Label>
                    <Input id="wt-theme" value={config.thisWeekend.theme} onChange={(event) => set({ thisWeekend: { ...config.thisWeekend, theme: event.target.value } })} />
                  </div>
                  <div>
                    <Label htmlFor="wt-theme-description">Short description</Label>
                    <Textarea id="wt-theme-description" rows={3} value={config.thisWeekend.description} onChange={(event) => set({ thisWeekend: { ...config.thisWeekend, description: event.target.value } })} />
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="themes" className="space-y-4 pt-4">
              <Card>
                <CardHeader><CardTitle className="text-lg">Introduction</CardTitle></CardHeader>
                <CardContent>
                  <Label htmlFor="wt-year-intro">Text shown above the list of themes</Label>
                  <Textarea id="wt-year-intro" rows={2} value={config.yearThemesIntro} onChange={(event) => set({ yearThemesIntro: event.target.value })} />
                </CardContent>
              </Card>
              <RowListEditor
                title="Themes for the Year"
                rows={config.yearThemes as unknown as Array<Record<string, string>>}
                fields={[{ key: 'period', label: 'Month or period' }, { key: 'theme', label: 'Theme' }, { key: 'description', label: 'Description', multiline: true }]}
                onChange={(rows) => set({ yearThemes: rows as unknown as WeekendTamashaConfig['yearThemes'] })}
              />
            </TabsContent>

            <TabsContent value="prices" className="space-y-4 pt-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Prices ({config.currency})</CardTitle>
                  <p className="text-sm text-muted-foreground">
                    New prices apply to new bookings only; existing bookings keep the price they were booked at.
                    A price of 0 shows the activity as "Pay on the day" and it cannot be booked online.
                    An adult can join a child on archery, painting and trampoline only; leave the adult price blank to charge the child price.
                  </p>
                </CardHeader>
                <CardContent className="space-y-3">
                  {config.options.map((option, index) => (
                    <div key={option.id} className="grid gap-2 sm:grid-cols-[1fr_1fr_140px] items-end p-3 border rounded-lg">
                      <div>
                        <Label htmlFor={`wt-option-label-${option.id}`} className="text-xs">Activity</Label>
                        <Input id={`wt-option-label-${option.id}`} value={option.label} onChange={(event) => set({ options: config.options.map((item, i) => i === index ? { ...item, label: event.target.value } : item) })} />
                        <p className="text-xs text-muted-foreground mt-1">{option.locations.map(tamashaLocationLabel).join(' · ')}</p>
                      </div>
                      <div>
                        <Label htmlFor={`wt-option-detail-${option.id}`} className="text-xs">What the price covers</Label>
                        <Input id={`wt-option-detail-${option.id}`} value={option.detail} onChange={(event) => set({ options: config.options.map((item, i) => i === index ? { ...item, detail: event.target.value } : item) })} />
                      </div>
                      <div>
                        <Label htmlFor={`wt-option-price-${option.id}`} className="text-xs">Price</Label>
                        <Input
                          id={`wt-option-price-${option.id}`}
                          type="number"
                          min={0}
                          step={50}
                          value={Number.isFinite(option.price) ? option.price : ''}
                          onChange={(event) => set({ options: config.options.map((item, i) => i === index ? { ...item, price: event.target.value === '' ? NaN : Number(event.target.value) } : item) })}
                        />
                      </div>
                      {tamashaOptionAllowsAdult(option) && (
                        <div className="sm:col-start-3">
                          <Label htmlFor={`wt-option-adult-price-${option.id}`} className="text-xs">Adult price</Label>
                          <Input
                            id={`wt-option-adult-price-${option.id}`}
                            type="number"
                            min={0}
                            step={50}
                            placeholder="Same as child"
                            value={typeof option.adultPrice === 'number' && Number.isFinite(option.adultPrice) && option.adultPrice > 0 ? option.adultPrice : ''}
                            onChange={(event) => set({ options: config.options.map((item, i) => i === index ? { ...item, adultPrice: event.target.value === '' ? undefined : Number(event.target.value) } : item) })}
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-lg">Paying on the Day</CardTitle></CardHeader>
                <CardContent>
                  <Label htmlFor="wt-pay-on-day">M-Pesa till details shown on the booking form</Label>
                  <Textarea id="wt-pay-on-day" rows={3} value={config.payOnDay} onChange={(event) => set({ payOnDay: event.target.value })} />
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="content" className="space-y-4 pt-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Page Header</CardTitle>
                  <p className="text-sm text-muted-foreground">
                    Type {'{tamashaPrice}'}, {'{bikePrice}'} or {'{lowestStationPrice}'} anywhere in the page text to show the current price automatically.
                  </p>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <Label htmlFor="wt-title">Page Title</Label>
                    <Input id="wt-title" value={config.title} onChange={(event) => set({ title: event.target.value })} />
                  </div>
                  <div>
                    <Label htmlFor="wt-subtitle">Subtitle</Label>
                    <Input id="wt-subtitle" value={config.subtitle} onChange={(event) => set({ subtitle: event.target.value })} />
                  </div>
                  <div>
                    <Label htmlFor="wt-quick-answer">Quick answer (used for search engines, not shown on the page)</Label>
                    <Textarea id="wt-quick-answer" rows={4} value={config.quickAnswer} onChange={(event) => set({ quickAnswer: event.target.value })} />
                  </div>
                  <div>
                    <Label htmlFor="wt-description">Description</Label>
                    <Textarea id="wt-description" rows={3} value={config.description} onChange={(event) => set({ description: event.target.value })} />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader><CardTitle className="text-lg">Featured Image/Video</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  <MediaUploader
                    mediaType={config.mediaType}
                    mediaUrl={config.featuredImage}
                    onMediaTypeChange={(type) => set({ mediaType: type })}
                    onMediaUrlChange={(url) => set({ featuredImage: url })}
                  />
                  <div>
                    <Label htmlFor="wt-image-alt">Image description (for search engines and screen readers)</Label>
                    <Input id="wt-image-alt" value={config.imageAlt} onChange={(event) => set({ imageAlt: event.target.value })} />
                  </div>
                </CardContent>
              </Card>

              <RowListEditor
                title="More Photos"
                hint="Paste the web address of each photo. A photo only shows on the page once it has an address."
                rows={config.gallery}
                fields={[{ key: 'url', label: 'Photo address (URL)' }, { key: 'alt', label: 'Photo description' }]}
                onChange={(rows) => set({ gallery: rows as WeekendTamashaConfig['gallery'] })}
              />
              <RowListEditor
                title="Quick Facts"
                rows={config.quickFacts}
                fields={[{ key: 'label', label: 'Label' }, { key: 'value', label: 'Value' }]}
                onChange={(rows) => set({ quickFacts: rows as WeekendTamashaConfig['quickFacts'] })}
              />
              <RowListEditor
                title="How the 3-Hour Tamasha Works"
                rows={config.howItWorks as unknown as Array<Record<string, string>>}
                fields={[{ key: 'title', label: 'Step' }, { key: 'description', label: 'Description', multiline: true }]}
                onChange={(rows) => set({ howItWorks: rows as unknown as WeekendTamashaConfig['howItWorks'] })}
              />
              <RowListEditor
                title="Locations"
                hint="Page text only. Which venue offers which activity is fixed in the booking form."
                rows={config.venues as unknown as Array<Record<string, string>>}
                fields={[{ key: 'title', label: 'Venue' }, { key: 'description', label: 'Description', multiline: true }]}
                onChange={(rows) => set({ venues: rows as unknown as WeekendTamashaConfig['venues'] })}
              />
              <Card>
                <CardHeader><CardTitle className="text-lg">Plan Your Visit &amp; Good to Know</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <Label htmlFor="wt-plan">Plan your visit (one point per line)</Label>
                    <Textarea id="wt-plan" rows={5} defaultValue={linesToText(config.planYourVisit)} onBlur={(event) => set({ planYourVisit: textToLines(event.target.value) })} />
                  </div>
                  <div>
                    <Label htmlFor="wt-good">Good to know (one point per line)</Label>
                    <Textarea id="wt-good" rows={6} defaultValue={linesToText(config.goodToKnow)} onBlur={(event) => set({ goodToKnow: textToLines(event.target.value) })} />
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="faq" className="space-y-4 pt-4">
              <RowListEditor
                title="Frequently Asked Questions"
                rows={config.faqs as unknown as Array<Record<string, string>>}
                fields={[{ key: 'question', label: 'Question', multiline: true }, { key: 'answer', label: 'Answer', multiline: true }]}
                onChange={(rows) => set({ faqs: rows as unknown as WeekendTamashaConfig['faqs'] })}
              />
            </TabsContent>

            <TabsContent value="form" className="space-y-4 pt-4">
            <ProgramFormTextEditor
              value={config.formConfig.text}
              onChange={(text) => setConfig({ ...config, formConfig: { ...config.formConfig, text } })}
            />
              <RowListEditor
                title="Age Ranges"
                rows={config.ageOptions}
                fields={[{ key: 'value', label: 'Saved value (e.g. 4-6)' }, { key: 'label', label: 'Shown as' }]}
                onChange={(rows) => set({ ageOptions: rows as WeekendTamashaConfig['ageOptions'] })}
              />
              <Card>
                <CardHeader><CardTitle className="text-lg">Opening Hours</CardTitle></CardHeader>
                <CardContent className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="wt-opens">Opens</Label>
                    <Input id="wt-opens" type="time" value={config.openingHours.opens} onChange={(event) => set({ openingHours: { ...config.openingHours, opens: event.target.value } })} />
                  </div>
                  <div>
                    <Label htmlFor="wt-closes">Closes</Label>
                    <Input id="wt-closes" type="time" value={config.openingHours.closes} onChange={(event) => set({ openingHours: { ...config.openingHours, closes: event.target.value } })} />
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-lg">Buttons &amp; Messages</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  {(Object.keys(config.buttons) as Array<keyof WeekendTamashaConfig['buttons']>).map((key) => (
                    <div key={key}>
                      <Label htmlFor={`wt-button-${key}`} className="capitalize">{key.replace(/([A-Z])/g, ' $1').trim()} button</Label>
                      <Input id={`wt-button-${key}`} value={config.buttons[key]} onChange={(event) => set({ buttons: { ...config.buttons, [key]: event.target.value } })} />
                    </div>
                  ))}
                  {(Object.keys(config.messages) as Array<keyof WeekendTamashaConfig['messages']>).map((key) => (
                    <div key={key}>
                      <Label htmlFor={`wt-message-${key}`} className="capitalize">{key.replace(/([A-Z])/g, ' $1').trim()}</Label>
                      <Textarea id={`wt-message-${key}`} rows={2} value={config.messages[key]} onChange={(event) => set({ messages: { ...config.messages, [key]: event.target.value } })} />
                    </div>
                  ))}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="seo" className="space-y-4 pt-4">
              <Card>
                <CardHeader><CardTitle className="text-lg">SEO Settings</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <Label htmlFor="wt-meta-title">Meta Title</Label>
                    <Input id="wt-meta-title" value={config.metaTitle} onChange={(event) => set({ metaTitle: event.target.value })} />
                    <p className="text-sm text-muted-foreground mt-1">{config.metaTitle.length} characters (aim for 60 or fewer)</p>
                  </div>
                  <div>
                    <Label htmlFor="wt-meta-description">Meta Description</Label>
                    <Textarea id="wt-meta-description" rows={3} value={config.metaDescription} onChange={(event) => set({ metaDescription: event.target.value })} />
                    <p className="text-sm text-muted-foreground mt-1">{config.metaDescription.length} characters (aim for 160 or fewer)</p>
                  </div>
                  <div>
                    <Label htmlFor="wt-og-title">Social sharing title</Label>
                    <Input id="wt-og-title" value={config.ogTitle} onChange={(event) => set({ ogTitle: event.target.value })} />
                  </div>
                  <div>
                    <Label htmlFor="wt-keywords">Keywords (comma separated)</Label>
                    <Textarea id="wt-keywords" rows={3} value={config.keywords} onChange={(event) => set({ keywords: event.target.value })} />
                  </div>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>

          <div className="flex justify-end gap-2 pt-4 border-t">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={isSaving}>{isSaving ? 'Saving...' : 'Save Changes'}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
