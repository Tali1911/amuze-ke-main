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
import MediaUploader from './MediaUploader';
import {
  HOMESCHOOLING_DEFAULT_CONFIG,
  mergeHomeschoolingConfig,
  HomeschoolingPackage,
  HomeschoolingPageConfig,
  HomeschoolingSegment,
} from '@/hooks/useHomeschoolingPageConfig';

type HomeschoolingConfig = HomeschoolingPageConfig;

interface HomeschoolingPageEditorProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: () => Promise<void>;
  /** Tab to open on, e.g. "form" when opened from the Forms list. */
  initialTab?: string;
}

const defaultConfig = HOMESCHOOLING_DEFAULT_CONFIG;

const linesToText = (lines: string[] = []) => lines.join('\n');
const textToLines = (text: string) => text.split('\n').map((line) => line.trim()).filter(Boolean);

export const HomeschoolingPageEditor: React.FC<HomeschoolingPageEditorProps> = ({
  isOpen,
  onClose,
  onSave,
  initialTab = 'content'
}) => {
  const [config, setConfig] = useState<HomeschoolingConfig>(defaultConfig);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (isOpen) loadConfig();
  }, [isOpen]);

  const loadConfig = async () => {
    setIsLoading(true);
    try {
      const content = await cmsService.getContentBySlug('homeschooling-page', 'experience_page');
      setConfig(mergeHomeschoolingConfig(content?.metadata?.pageConfig));
    } catch (error) {
      console.error('Error loading config:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await cmsService.updateExperiencePageConfig('homeschooling', { pageConfig: config });
      toast.success('Homeschooling page saved successfully');
      await onSave();
      onClose();
    } catch (error) {
      console.error('Error saving:', error);
      toast.error('Failed to save');
    } finally {
      setIsSaving(false);
    }
  };

  const updatePackage = (index: number, field: keyof HomeschoolingPackage, value: any) => {
    setConfig(prev => ({
      ...prev,
      packages: prev.packages.map((p, i) => i === index ? { ...p, [field]: value } : p)
    }));
  };

  const addPackage = () => {
    setConfig(prev => ({
      ...prev,
      packages: [...prev.packages, {
        id: `package-${Date.now()}`,
        name: 'New Package',
        frequency: '1 session/week',
        price: 'KES 0/session',
        pricePerSession: 0,
        hours: 'Half Day · 9:00 AM – 1:00 PM',
        days: [3, 5],
        dayChoice: 'single',
        sessionType: 'half',
        description: 'Package description',
        features: ['Feature 1']
      }]
    }));
  };

  const updateSegment = (index: number, patch: Partial<HomeschoolingSegment>) => {
    setConfig(prev => ({
      ...prev,
      segments: prev.segments.map((segment, i) => i === index ? { ...segment, ...patch } : segment)
    }));
  };

  const updateSignature = (patch: Partial<HomeschoolingSegment>) => {
    setConfig(prev => ({ ...prev, signatureActivity: { ...prev.signatureActivity, ...patch } }));
  };

  const removePackage = (index: number) => {
    setConfig(prev => ({ ...prev, packages: prev.packages.filter((_, i) => i !== index) }));
  };

  const addActivity = () => {
    setConfig(prev => ({ ...prev, activities: [...prev.activities, ''] }));
  };

  const updateActivity = (index: number, value: string) => {
    setConfig(prev => ({
      ...prev,
      activities: prev.activities.map((a, i) => i === index ? value : a)
    }));
  };

  const removeActivity = (index: number) => {
    setConfig(prev => ({ ...prev, activities: prev.activities.filter((_, i) => i !== index) }));
  };

  const addIncludedItem = () => {
    setConfig(prev => ({ ...prev, whatsIncluded: [...prev.whatsIncluded, ''] }));
  };

  const updateIncludedItem = (index: number, value: string) => {
    setConfig(prev => ({
      ...prev,
      whatsIncluded: prev.whatsIncluded.map((item, i) => i === index ? value : item)
    }));
  };

  const removeIncludedItem = (index: number) => {
    setConfig(prev => ({ ...prev, whatsIncluded: prev.whatsIncluded.filter((_, i) => i !== index) }));
  };

  if (isLoading) {
    return (
      <Dialog open={isOpen} onOpenChange={onClose}>
        <DialogContent><div className="py-8 text-center">Loading...</div></DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit Homeschooling Page</DialogTitle>
          <DialogDescription>Manage content for the Homeschooling registration page</DialogDescription>
        </DialogHeader>

        <Tabs defaultValue={initialTab} className="w-full">
          <TabsList className="grid w-full grid-cols-5">
            <TabsTrigger value="content">Page Content</TabsTrigger>
            <TabsTrigger value="packages">Packages</TabsTrigger>
            <TabsTrigger value="segments">Segments</TabsTrigger>
            <TabsTrigger value="form">Form Config</TabsTrigger>
            <TabsTrigger value="seo">SEO</TabsTrigger>
          </TabsList>

          <TabsContent value="content" className="space-y-4 pt-4">
            <Card>
              <CardHeader><CardTitle className="text-lg">Page Content</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label>Page Title</Label>
                  <Input value={config.title} onChange={e => setConfig({ ...config, title: e.target.value })} />
                </div>
                <div>
                  <Label>Subtitle</Label>
                  <Input value={config.subtitle} onChange={e => setConfig({ ...config, subtitle: e.target.value })} />
                </div>
                <div>
                  <Label>Description</Label>
                  <Textarea value={config.description} onChange={e => setConfig({ ...config, description: e.target.value })} rows={4} />
                </div>
                <MediaUploader
                  mediaType="photo"
                  mediaUrl={config.featuredImage}
                  onMediaTypeChange={() => {}}
                  onMediaUrlChange={(url) => setConfig({ ...config, featuredImage: url })}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-lg">Activities</CardTitle>
                <Button variant="outline" size="sm" onClick={addActivity}>
                  <Plus className="h-4 w-4 mr-1" /> Add
                </Button>
              </CardHeader>
              <CardContent className="space-y-2">
                {config.activities.map((activity, index) => (
                  <div key={index} className="flex gap-2">
                    <Input value={activity} onChange={e => updateActivity(index, e.target.value)} />
                    <Button variant="ghost" size="sm" onClick={() => removeActivity(index)}>
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-lg">What's Included</CardTitle>
                <Button variant="outline" size="sm" onClick={addIncludedItem}>
                  <Plus className="h-4 w-4 mr-1" /> Add
                </Button>
              </CardHeader>
              <CardContent className="space-y-2">
                {config.whatsIncluded.map((item, index) => (
                  <div key={index} className="flex gap-2">
                    <Input value={item} onChange={e => updateIncludedItem(index, e.target.value)} />
                    <Button variant="ghost" size="sm" onClick={() => removeIncludedItem(index)}>
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="packages" className="space-y-4 pt-4">
            <div className="flex justify-between items-center">
              <h3 className="font-medium">Packages</h3>
              <Button variant="outline" size="sm" onClick={addPackage}>
                <Plus className="h-4 w-4 mr-1" /> Add Package
              </Button>
            </div>
            
            {config.packages.map((pkg, index) => (
              <Card key={pkg.id}>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-base">{pkg.name}</CardTitle>
                  <Button variant="ghost" size="sm" onClick={() => removePackage(index)}>
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>Name</Label>
                      <Input value={pkg.name} onChange={e => updatePackage(index, 'name', e.target.value)} />
                    </div>
                    <div>
                      <Label>Price</Label>
                      <Input value={pkg.price} onChange={e => updatePackage(index, 'price', e.target.value)} />
                    </div>
                    <div>
                      <Label>Frequency</Label>
                      <Input value={pkg.frequency} onChange={e => updatePackage(index, 'frequency', e.target.value)} />
                    </div>
                    <div>
                      <Label>Hours</Label>
                      <Input value={pkg.hours || ''} onChange={e => updatePackage(index, 'hours', e.target.value)} />
                    </div>
                    <div>
                      <Label>Price per session (KES, number)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={pkg.pricePerSession ?? 0}
                        onChange={e => updatePackage(index, 'pricePerSession', Number(e.target.value) || 0)}
                      />
                    </div>
                    <div>
                      <Label>Session length</Label>
                      <Input
                        value={pkg.sessionType || 'half'}
                        onChange={e => updatePackage(index, 'sessionType', e.target.value === 'full' ? 'full' : 'half')}
                        placeholder="half or full"
                      />
                    </div>
                    <div>
                      <Label>Day choice</Label>
                      <Input
                        value={pkg.dayChoice || 'single'}
                        onChange={e => updatePackage(index, 'dayChoice', e.target.value === 'all' ? 'all' : 'single')}
                        placeholder="single or all"
                      />
                    </div>
                  </div>
                  <div>
                    <Label>Description</Label>
                    <Textarea value={pkg.description} onChange={e => updatePackage(index, 'description', e.target.value)} rows={2} />
                  </div>
                  <div>
                    <Label>Features (comma separated)</Label>
                    <Input
                      value={pkg.features.join(', ')}
                      onChange={e => updatePackage(index, 'features', e.target.value.split(', '))}
                    />
                  </div>
                </CardContent>
              </Card>
            ))}
          </TabsContent>

          <TabsContent value="segments" className="space-y-4 pt-4">
            <div className="flex justify-between items-center">
              <h3 className="font-medium">The Five Learning Segments</h3>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setConfig(prev => ({ ...prev, segments: [...prev.segments, { title: 'New segment', blurb: '', examples: [] }] }))}
              >
                <Plus className="h-4 w-4 mr-1" /> Add Segment
              </Button>
            </div>

            {config.segments.map((segment, index) => (
              <Card key={index}>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-base">{segment.title || `Segment ${index + 1}`}</CardTitle>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove segment ${index + 1}`}
                    onClick={() => setConfig(prev => ({ ...prev, segments: prev.segments.filter((_, i) => i !== index) }))}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div>
                    <Label htmlFor={`segment-title-${index}`}>Title</Label>
                    <Input id={`segment-title-${index}`} value={segment.title} onChange={e => updateSegment(index, { title: e.target.value })} />
                  </div>
                  <div>
                    <Label htmlFor={`segment-blurb-${index}`}>Description</Label>
                    <Textarea id={`segment-blurb-${index}`} value={segment.blurb} onChange={e => updateSegment(index, { blurb: e.target.value })} rows={3} />
                  </div>
                  <div>
                    <Label htmlFor={`segment-examples-${index}`}>Examples (one per line)</Label>
                    <Textarea
                      id={`segment-examples-${index}`}
                      defaultValue={linesToText(segment.examples)}
                      onBlur={e => updateSegment(index, { examples: textToLines(e.target.value) })}
                      rows={4}
                    />
                  </div>
                </CardContent>
              </Card>
            ))}

            <Card>
              <CardHeader><CardTitle className="text-lg">Signature Activity</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <div>
                  <Label htmlFor="signature-title">Title</Label>
                  <Input id="signature-title" value={config.signatureActivity.title} onChange={e => updateSignature({ title: e.target.value })} />
                </div>
                <div>
                  <Label htmlFor="signature-blurb">Description</Label>
                  <Textarea id="signature-blurb" value={config.signatureActivity.blurb} onChange={e => updateSignature({ blurb: e.target.value })} rows={3} />
                </div>
                <div>
                  <Label htmlFor="signature-examples">Examples (one per line)</Label>
                  <Textarea
                    id="signature-examples"
                    defaultValue={linesToText(config.signatureActivity.examples)}
                    onBlur={e => updateSignature({ examples: textToLines(e.target.value) })}
                    rows={3}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-lg">Commitment Note</CardTitle></CardHeader>
              <CardContent>
                <Label htmlFor="commitment-note">Shown under the two packages</Label>
                <Textarea
                  id="commitment-note"
                  value={config.commitmentNote}
                  onChange={e => setConfig({ ...config, commitmentNote: e.target.value })}
                  rows={4}
                />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="form" className="space-y-4 pt-4">
            <ProgramFormTextEditor
              value={config.formConfig.text}
              onChange={(text) => setConfig({ ...config, formConfig: { ...config.formConfig, text } })}
            />
            <Card>
              <CardHeader><CardTitle className="text-lg">Form Field Labels</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                {Object.entries(config.formConfig.fields).map(([key, field]) => (
                  <div key={key} className="grid grid-cols-2 gap-3 p-3 border rounded">
                    <div>
                      <Label>{key} - Label</Label>
                      <Input
                        value={field.label}
                        onChange={e => setConfig({
                          ...config,
                          formConfig: {
                            ...config.formConfig,
                            fields: { ...config.formConfig.fields, [key]: { ...field, label: e.target.value } }
                          }
                        })}
                      />
                    </div>
                    <div>
                      <Label>Placeholder</Label>
                      <Input
                        value={field.placeholder || ''}
                        onChange={e => setConfig({
                          ...config,
                          formConfig: {
                            ...config.formConfig,
                            fields: { ...config.formConfig.fields, [key]: { ...field, placeholder: e.target.value } }
                          }
                        })}
                      />
                    </div>
                    {field.helpText !== undefined && (
                      <div className="col-span-2">
                        <Label>Help text</Label>
                        <Input
                          value={field.helpText}
                          onChange={e => setConfig({
                            ...config,
                            formConfig: {
                              ...config.formConfig,
                              fields: { ...config.formConfig.fields, [key]: { ...field, helpText: e.target.value } }
                            }
                          })}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
            
            <Card>
              <CardHeader><CardTitle className="text-lg">Buttons & Messages</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                {Object.entries(config.formConfig.buttons).map(([key, value]) => (
                  <div key={key}>
                    <Label className="capitalize">{key} Button</Label>
                    <Input
                      value={value}
                      onChange={e => setConfig({
                        ...config,
                        formConfig: { ...config.formConfig, buttons: { ...config.formConfig.buttons, [key]: e.target.value } }
                      })}
                    />
                  </div>
                ))}
                {Object.entries(config.formConfig.messages).map(([key, value]) => (
                  <div key={key}>
                    <Label className="capitalize">{key.replace(/([A-Z])/g, ' $1')}</Label>
                    <Textarea
                      value={value}
                      onChange={e => setConfig({
                        ...config,
                        formConfig: { ...config.formConfig, messages: { ...config.formConfig.messages, [key]: e.target.value } }
                      })}
                      rows={2}
                    />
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
                  <Label>Meta Title</Label>
                  <Input value={config.metaTitle} onChange={e => setConfig({ ...config, metaTitle: e.target.value })} maxLength={60} />
                  <p className="text-sm text-muted-foreground mt-1">{config.metaTitle.length}/60</p>
                </div>
                <div>
                  <Label>Meta Description</Label>
                  <Textarea value={config.metaDescription} onChange={e => setConfig({ ...config, metaDescription: e.target.value })} maxLength={160} rows={3} />
                  <p className="text-sm text-muted-foreground mt-1">{config.metaDescription.length}/160</p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        <div className="flex justify-end gap-3 pt-4 border-t">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSave} disabled={isSaving}>{isSaving ? 'Saving...' : 'Save Changes'}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
