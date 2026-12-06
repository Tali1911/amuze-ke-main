import React, { useState, useRef } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/hooks/use-toast';
import { cmsService } from '@/services/cmsService';
import { supabase } from '@/integrations/supabase/client';
import { Upload, FolderOpen } from 'lucide-react';
import MediaLibrary from '../MediaLibrary';
import { auditLogService } from '@/services/auditLogService';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { HOME_INTERNAL_LINKS, EXTERNAL_LINK_VALUE } from '@/lib/homeLinkOptions';
import {
  DEFAULT_CONTACT_BUTTON_TEXT,
  getSlideContactUrl,
  getSlideDestination,
  isSafeLink,
} from '@/lib/homeActivities';

const ACTIVITY_PAGE_VALUE = '__activity__';

/** Which dropdown entry matches a slide's saved (or inferred) destination. */
const getDestinationChoice = (destination: string): string => {
  if (HOME_INTERNAL_LINKS.some((option) => option.value === destination)) return destination;
  if (destination.startsWith('/activity/')) return ACTIVITY_PAGE_VALUE;
  return EXTERNAL_LINK_VALUE;
};

interface HeroSlide {
  id?: string;
  title: string;
  subtitle: string;
  description: string;
  badge: string;
  buttonText: string;
  imageUrl: string;
  order: number;
  secondaryButtonText: string;
  detailPageSlug: string;
  destinationChoice: string;
  customLink: string;
}

interface HeroSlideEditorProps {
  isOpen: boolean;
  onClose: () => void;
  slide?: any; // ContentItem from CMS
  onSave: () => void;
}

export const HeroSlideEditor: React.FC<HeroSlideEditorProps> = ({ isOpen, onClose, slide, onSave }) => {
  const savedLink = isSafeLink(slide?.metadata?.link) ? String(slide.metadata.link).trim() : '';
  const initialDestination = getSlideDestination({
    title: slide?.title,
    link: savedLink,
    detailPageSlug: slide?.metadata?.detailPageSlug,
  });
  const initialChoice = getDestinationChoice(initialDestination);
  const [formData, setFormData] = useState<HeroSlide>({
    title: slide?.title || '',
    subtitle: slide?.metadata?.subtitle || '',
    description: slide?.content || '',
    badge: slide?.metadata?.badge || '',
    buttonText: slide?.metadata?.buttonText || 'Book Now',
    imageUrl: slide?.metadata?.imageUrl || '',
    order: slide?.metadata?.order || 1,
    // Slides saved before destinations existed had wording for a "view programme" button.
    secondaryButtonText: (savedLink && slide?.metadata?.secondaryButtonText) || DEFAULT_CONTACT_BUTTON_TEXT,
    detailPageSlug: slide?.metadata?.detailPageSlug || '',
    destinationChoice: initialChoice,
    customLink: initialChoice === EXTERNAL_LINK_VALUE ? initialDestination : ''
  });
  const [isSaving, setIsSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [showLibrary, setShowLibrary] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Check for HEIC/HEIF files (not web-compatible)
    const fileName = file.name.toLowerCase();
    const isHeic = fileName.endsWith('.heic') || fileName.endsWith('.heif');
    
    if (isHeic) {
      toast({
        title: 'HEIC format not supported',
        description: 'Please convert to JPG or PNG first. HEIC images cannot be displayed on websites.',
        variant: 'destructive'
      });
      return;
    }

    // Validate file type
    if (!file.type.startsWith('image/')) {
      toast({
        title: 'Invalid file type',
        description: 'Please upload an image file',
        variant: 'destructive'
      });
      return;
    }

    // Validate file size (5MB)
    if (file.size > 5 * 1024 * 1024) {
      toast({
        title: 'File too large',
        description: 'Please upload an image smaller than 5MB',
        variant: 'destructive'
      });
      return;
    }

    setIsUploading(true);

    try {
      const fileExt = file.name.split('.').pop();
      const fileName = `${Date.now()}-${Math.random().toString(36).substring(7)}.${fileExt}`;
      const filePath = `images/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('page-media')
        .upload(filePath, file);

      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from('page-media')
        .getPublicUrl(filePath);

      setFormData(current => ({ ...current, imageUrl: publicUrl }));
      
      toast({
        title: 'Image uploaded successfully',
        description: 'Your image has been uploaded'
      });
    } catch (error) {
      console.error('Upload error:', error);
      toast({
        title: 'Failed to upload image',
        description: 'Please try again',
        variant: 'destructive'
      });
    } finally {
      setIsUploading(false);
    }
  };

  const destination =
    formData.destinationChoice === ACTIVITY_PAGE_VALUE
      ? (formData.detailPageSlug.trim() ? `/activity/${formData.detailPageSlug.trim()}` : '')
      : formData.destinationChoice === EXTERNAL_LINK_VALUE
        ? formData.customLink.trim()
        : formData.destinationChoice;
  const destinationIsValid = isSafeLink(destination);
  const contactUrl = getSlideContactUrl({ title: formData.title, link: destination });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!destinationIsValid) {
      toast({
        title: 'Choose where the main button leads',
        description: 'Pick a page, or enter a link starting with / or https://',
        variant: 'destructive'
      });
      return;
    }
    setIsSaving(true);
    const metadata = {
      // Spread first so fields this editor does not manage are kept.
      ...(slide?.metadata || {}),
      subtitle: formData.subtitle,
      badge: formData.badge,
      buttonText: formData.buttonText,
      imageUrl: formData.imageUrl,
      order: formData.order,
      secondaryButtonText: formData.secondaryButtonText.trim() || DEFAULT_CONTACT_BUTTON_TEXT,
      detailPageSlug: formData.detailPageSlug,
      link: destination
    };

    try {
      if (slide?.id) {
        await cmsService.updateContent(slide.id, {
          title: formData.title,
          slug: formData.title.toLowerCase().replace(/\s+/g, '-'),
          content: formData.description,
          metadata
        });
        
        await auditLogService.logContentUpdated('hero_slide', slide.id, formData.title);
        toast({ title: 'Hero slide updated successfully' });
      } else {
        const result = await cmsService.createContent({
          title: formData.title,
          slug: formData.title.toLowerCase().replace(/\s+/g, '-'),
          content: formData.description,
          content_type: 'hero_slide',
          status: 'draft',
          metadata
        });
        
        await auditLogService.logContentCreated('hero_slide', result?.id || 'new', formData.title);
        toast({ title: 'Hero slide created successfully' });
      }
      onSave();
      onClose();
    } catch (error) {
      toast({ title: 'Error saving hero slide', variant: 'destructive' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{slide ? 'Edit Hero Slide' : 'Create Hero Slide'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label htmlFor="title">Title</Label>
            <Input
              id="title"
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              required
            />
          </div>
          <div>
            <Label htmlFor="subtitle">Subtitle</Label>
            <Input
              id="subtitle"
              value={formData.subtitle}
              onChange={(e) => setFormData({ ...formData, subtitle: e.target.value })}
              required
            />
          </div>
          <div>
            <Label htmlFor="description">Description</Label>
            <Textarea
              id="description"
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              rows={3}
            />
          </div>
          <div>
            <Label htmlFor="badge">Badge Text</Label>
            <Input
              id="badge"
              value={formData.badge}
              onChange={(e) => setFormData({ ...formData, badge: e.target.value })}
              placeholder="e.g., Outdoor Adventure"
            />
          </div>
          <div>
            <Label htmlFor="buttonText">Button Text</Label>
            <Input
              id="buttonText"
              value={formData.buttonText}
              onChange={(e) => setFormData({ ...formData, buttonText: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="imageUrl">Image URL</Label>
            <Input
              id="imageUrl"
              value={formData.imageUrl}
              onChange={(e) => setFormData({ ...formData, imageUrl: e.target.value })}
              placeholder="https://..."
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/jpg,image/png,image/gif,image/webp"
              onChange={handleFileUpload}
              className="hidden"
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="w-full mt-2"
            >
              <Upload className="h-4 w-4 mr-2" />
              {isUploading ? 'Uploading...' : 'Upload from Device'}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowLibrary(true)}
              disabled={isUploading}
              className="w-full mt-2"
            >
              <FolderOpen className="h-4 w-4 mr-2" />
              Choose from Media Library
            </Button>
            <p className="text-xs text-muted-foreground mt-1">
              Upload JPG, PNG, GIF, or WebP (max 5MB). HEIC not supported.
              Leave blank to use the built-in picture.
            </p>
          </div>
          
          {/* Button Configuration */}
          <div className="space-y-4 p-4 border rounded-lg bg-muted/50">
            <h3 className="font-semibold">Button Configuration</h3>
            <p className="text-sm text-muted-foreground">
              Primary button (colored) → opens the page or form you choose below<br />
              Secondary button (outlined) → always opens the Contact page
            </p>

            <div>
              <Label htmlFor="buttonText">Primary Button Text</Label>
              <Input
                id="buttonText"
                value={formData.buttonText}
                onChange={(e) => setFormData({ ...formData, buttonText: e.target.value })}
                placeholder="Book Now"
                required
              />
            </div>

            <div>
              <Label htmlFor="destination">Primary Button Leads To</Label>
              <Select
                value={formData.destinationChoice}
                onValueChange={(value) => setFormData({ ...formData, destinationChoice: value })}
              >
                <SelectTrigger id="destination"><SelectValue placeholder="Choose a page" /></SelectTrigger>
                <SelectContent className="max-h-[300px]">
                  {HOME_INTERNAL_LINKS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.group ? `${option.group} · ${option.label}` : option.label}
                    </SelectItem>
                  ))}
                  <SelectItem value={ACTIVITY_PAGE_VALUE}>Activity detail page…</SelectItem>
                  <SelectItem value={EXTERNAL_LINK_VALUE}>Custom link…</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {formData.destinationChoice === ACTIVITY_PAGE_VALUE && (
              <div>
                <Label htmlFor="detailPageSlug">Activity Detail Page Slug</Label>
                <Input
                  id="detailPageSlug"
                  value={formData.detailPageSlug}
                  onChange={(e) => setFormData({ ...formData, detailPageSlug: e.target.value })}
                  placeholder="mountain-biking"
                />
              </div>
            )}

            {formData.destinationChoice === EXTERNAL_LINK_VALUE && (
              <div>
                <Label htmlFor="customLink">Custom Link</Label>
                <Input
                  id="customLink"
                  value={formData.customLink}
                  onChange={(e) => setFormData({ ...formData, customLink: e.target.value })}
                  placeholder="https://example.com or /page"
                />
              </div>
            )}

            <p className="text-xs text-muted-foreground">
              {destinationIsValid
                ? `Primary button will open: ${destination}`
                : 'Enter a link starting with / or https://'}
            </p>

            <div>
              <Label htmlFor="secondaryButtonText">Secondary Button Text</Label>
              <Input
                id="secondaryButtonText"
                value={formData.secondaryButtonText}
                onChange={(e) => setFormData({ ...formData, secondaryButtonText: e.target.value })}
                placeholder={DEFAULT_CONTACT_BUTTON_TEXT}
              />
              <p className="text-xs text-muted-foreground mt-1">
                Secondary button will open: {contactUrl}
              </p>
            </div>
          </div>

          <div>
            <Label htmlFor="order">Display Order</Label>
            <Input
              id="order"
              type="number"
              value={formData.order}
              onChange={(e) => setFormData({ ...formData, order: parseInt(e.target.value) })}
              min="1"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={isSaving}>
              {isSaving ? 'Saving...' : 'Save Hero Slide'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
    <MediaLibrary
      isOpen={isOpen && showLibrary}
      onClose={() => setShowLibrary(false)}
      filterType="image"
      onSelect={(url) => {
        setFormData(current => ({ ...current, imageUrl: url }));
        setShowLibrary(false);
      }}
    />
    </>
  );
};
