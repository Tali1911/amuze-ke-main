import { ProgramFormTextEditor } from "./ProgramFormTextEditor";
import React, { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Plus, Trash2, GripVertical } from 'lucide-react';
import { toast } from 'sonner';
import { cmsService } from '@/services/cmsService';
import { supabase } from '@/integrations/supabase/client';
import MediaUploader from './MediaUploader';
import {
  SCHOOL_ADVENTURES_DEFAULT_CONFIG,
  mergeSchoolAdventuresConfig,
  SchoolAdventuresPageConfig,
  SchoolAdventuresProgram,
} from '@/hooks/useSchoolAdventuresPageConfig';

type SchoolAdventuresConfig = SchoolAdventuresPageConfig;

interface SchoolAdventuresPageEditorProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: () => Promise<void>;
  /** Tab to open on, e.g. "form" when opened from the Forms list. */
  initialTab?: string;
}

const defaultConfig = SCHOOL_ADVENTURES_DEFAULT_CONFIG;

export const SchoolAdventuresPageEditor: React.FC<SchoolAdventuresPageEditorProps> = ({
  isOpen,
  onClose,
  onSave,
  initialTab = 'content'
}) => {
  const [config, setConfig] = useState<SchoolAdventuresConfig>(defaultConfig);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (isOpen) {
      loadConfig();
    }
  }, [isOpen]);

  const loadConfig = async () => {
    setIsLoading(true);
    try {
      const content = await cmsService.getContentBySlug('school-adventures-page', 'experience_page');
      setConfig(mergeSchoolAdventuresConfig(content?.metadata?.pageConfig));
    } catch (error) {
      console.error('Error loading config:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      
      await cmsService.updateExperiencePageConfig('school-adventures', {
        pageConfig: config
      });
      
      toast.success('School Adventures page saved successfully');
      await onSave();
      onClose();
    } catch (error) {
      console.error('Error saving:', error);
      toast.error('Failed to save');
    } finally {
      setIsSaving(false);
    }
  };

  const updateProgram = (index: number, field: keyof SchoolAdventuresProgram, value: any) => {
    setConfig(prev => ({
      ...prev,
      programs: prev.programs.map((p, i) => i === index ? { ...p, [field]: value } : p)
    }));
  };

  const addProgram = () => {
    setConfig(prev => ({
      ...prev,
      programs: [...prev.programs, {
        id: `program-${Date.now()}`,
        title: 'New Program',
        tagline: 'Program tagline',
        icon: 'Star',
        description: 'Program description',
        features: ['Feature 1'],
        examples: ['Example 1']
      }]
    }));
  };

  const removeProgram = (index: number) => {
    setConfig(prev => ({
      ...prev,
      programs: prev.programs.filter((_, i) => i !== index)
    }));
  };

  const updateProgramFeature = (programIndex: number, featureIndex: number, value: string) => {
    setConfig(prev => ({
      ...prev,
      programs: prev.programs.map((p, i) => {
        if (i !== programIndex) return p;
        return {
          ...p,
          features: p.features.map((f, fi) => fi === featureIndex ? value : f)
        };
      })
    }));
  };

  const addProgramFeature = (programIndex: number) => {
    setConfig(prev => ({
      ...prev,
      programs: prev.programs.map((p, i) => {
        if (i !== programIndex) return p;
        return { ...p, features: [...p.features, ''] };
      })
    }));
  };

  const removeProgramFeature = (programIndex: number, featureIndex: number) => {
    setConfig(prev => ({
      ...prev,
      programs: prev.programs.map((p, i) => {
        if (i !== programIndex) return p;
        return { ...p, features: p.features.filter((_, fi) => fi !== featureIndex) };
      })
    }));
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
          <DialogTitle>Edit School Adventures Page</DialogTitle>
          <DialogDescription>Manage all content for the School Adventures registration page</DialogDescription>
        </DialogHeader>

        <Tabs defaultValue={initialTab} className="w-full">
          <TabsList className="grid w-full grid-cols-4">
            <TabsTrigger value="content">Page Content</TabsTrigger>
            <TabsTrigger value="programs">Programs</TabsTrigger>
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
          </TabsContent>

          <TabsContent value="programs" className="space-y-4 pt-4">
            <div className="flex justify-between items-center">
              <h3 className="font-medium">Program Cards</h3>
              <Button variant="outline" size="sm" onClick={addProgram}>
                <Plus className="h-4 w-4 mr-1" /> Add Program
              </Button>
            </div>
            
            {config.programs.map((program, index) => (
              <Card key={program.id}>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <div className="flex items-center gap-2">
                    <GripVertical className="h-4 w-4 text-muted-foreground" />
                    <CardTitle className="text-base">{program.title}</CardTitle>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => removeProgram(index)}>
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>Title</Label>
                      <Input value={program.title} onChange={e => updateProgram(index, 'title', e.target.value)} />
                    </div>
                    <div>
                      <Label>Tagline</Label>
                      <Input value={program.tagline} onChange={e => updateProgram(index, 'tagline', e.target.value)} />
                    </div>
                  </div>
                  <div>
                    <Label>Description</Label>
                    <Textarea value={program.description} onChange={e => updateProgram(index, 'description', e.target.value)} rows={2} />
                  </div>
                  <div>
                    <div className="flex justify-between items-center mb-2">
                      <Label>Features</Label>
                      <Button variant="ghost" size="sm" onClick={() => addProgramFeature(index)}>
                        <Plus className="h-3 w-3 mr-1" /> Add
                      </Button>
                    </div>
                    {program.features.map((feature, fi) => (
                      <div key={fi} className="flex gap-2 mb-2">
                        <Input value={feature} onChange={e => updateProgramFeature(index, fi, e.target.value)} />
                        <Button variant="ghost" size="sm" onClick={() => removeProgramFeature(index, fi)}>
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            ))}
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
                  <Input
                    value={config.metaTitle}
                    onChange={e => setConfig({ ...config, metaTitle: e.target.value })}
                    maxLength={60}
                  />
                  <p className="text-sm text-muted-foreground mt-1">{config.metaTitle.length}/60</p>
                </div>
                <div>
                  <Label>Meta Description</Label>
                  <Textarea
                    value={config.metaDescription}
                    onChange={e => setConfig({ ...config, metaDescription: e.target.value })}
                    maxLength={160}
                    rows={3}
                  />
                  <p className="text-sm text-muted-foreground mt-1">{config.metaDescription.length}/160</p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        <div className="flex justify-end gap-3 pt-4 border-t">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSave} disabled={isSaving}>
            {isSaving ? 'Saving...' : 'Save Changes'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
