import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Plus, Trash2 } from 'lucide-react';
import type { PackingConfig, PackingVenueDays } from '../../../../../supabase/functions/send-confirmation-email/packingList';

const CAMP_WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface PackingEmailFieldsProps {
  value: PackingConfig;
  onChange: (value: PackingConfig) => void;
}

/** One item per line. Keeps the typed text locally so blank lines survive while typing. */
const LinesField: React.FC<{ label: string; items: string[]; rows?: number; onChange: (items: string[]) => void }> = ({ label, items, rows = 3, onChange }) => {
  const [text, setText] = useState(items.join('\n'));
  const itemsKey = items.join('\n');
  useEffect(() => {
    setText((current) => (current.split('\n').map((s) => s.trim()).filter(Boolean).join('\n') === itemsKey ? current : itemsKey));
  }, [itemsKey]);

  return (
    <div>
      <Label>{label}</Label>
      <Textarea
        value={text}
        rows={rows}
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value.split('\n').map((s) => s.trim()).filter(Boolean));
        }}
      />
    </div>
  );
};

const WeekdayPicker: React.FC<{ label: string; idPrefix: string; days: string[]; onChange: (days: string[]) => void }> = ({ label, idPrefix, days, onChange }) => (
  <div>
    <Label>{label}</Label>
    <div className="flex flex-wrap gap-4 pt-2">
      {CAMP_WEEKDAYS.map((day) => (
        <div key={day} className="flex items-center gap-2">
          <Checkbox
            id={`${idPrefix}-${day}`}
            checked={days.includes(day)}
            onCheckedChange={(checked) =>
              onChange(CAMP_WEEKDAYS.filter((d) => (d === day ? checked === true : days.includes(d))))
            }
          />
          <Label htmlFor={`${idPrefix}-${day}`} className="font-normal">{day}</Label>
        </div>
      ))}
    </div>
  </div>
);

export const PackingEmailFields: React.FC<PackingEmailFieldsProps> = ({ value, onChange }) => {
  const set = (patch: Partial<PackingConfig>) => onChange({ ...value, ...patch });
  const setVenueDays = (key: 'bikeDays' | 'horseDays', venue: keyof PackingVenueDays, days: string[]) =>
    set({ [key]: { ...value[key], [venue]: days } } as Partial<PackingConfig>);

  return (
    <div className="border rounded-lg p-4 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h4 className="font-medium text-primary">Packing List Email</h4>
          <p className="text-sm text-muted-foreground">
            A second email sent right after the booking confirmation. Each child gets the list for their age group, venue and booked days. It is not sent for walk-ins on the same day.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Switch id="packing-enabled" checked={value.enabled} onCheckedChange={(checked) => set({ enabled: checked })} />
          <Label htmlFor="packing-enabled">{value.enabled ? 'On' : 'Off'}</Label>
        </div>
      </div>

      <div>
        <Label htmlFor="packing-subject">Email subject</Label>
        <Input id="packing-subject" value={value.subject} onChange={(e) => set({ subject: e.target.value })} />
      </div>
      <div>
        <Label htmlFor="packing-intro">Opening line</Label>
        <Textarea id="packing-intro" value={value.intro} rows={2} onChange={(e) => set({ intro: e.target.value })} />
      </div>

      <LinesField label="Everyday items (one per line)" items={value.everydayItems} rows={6} onChange={(everydayItems) => set({ everydayItems })} />
      <LinesField label="Extra items when a full day is booked (one per line)" items={value.fullDayItems} rows={2} onChange={(fullDayItems) => set({ fullDayItems })} />
      <div>
        <Label htmlFor="packing-medical">Medical reminder (shown only when the form has a medical note)</Label>
        <Input id="packing-medical" value={value.medicalReminder} onChange={(e) => set({ medicalReminder: e.target.value })} />
      </div>

      <div className="space-y-3">
        <h5 className="font-medium">Age groups</h5>
        {value.ageBands.map((band, index) => {
          const setBand = (patch: Partial<typeof band>) =>
            set({ ageBands: value.ageBands.map((b, i) => (i === index ? { ...b, ...patch } : b)) });
          return (
            <div key={band.ageRange} className="border rounded-lg p-3 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label>Age group name</Label>
                  <Input value={band.label} onChange={(e) => setBand({ label: e.target.value })} />
                </div>
                <div>
                  <Label>Karura group</Label>
                  <Input value={band.karuraGroup} onChange={(e) => setBand({ karuraGroup: e.target.value })} />
                </div>
                <div>
                  <Label>Ngong group</Label>
                  <Input value={band.ngongGroup} onChange={(e) => setBand({ ngongGroup: e.target.value })} />
                </div>
              </div>
              <LinesField label="Items for this age group (one per line)" items={band.items} onChange={(items) => setBand({ items })} />
              <LinesField label="Bike day items (one per line)" items={band.bikeDayItems} rows={2} onChange={(bikeDayItems) => setBand({ bikeDayItems })} />
              <LinesField label="Extra items at Ngong only (one per line)" items={band.ngongItems} rows={2} onChange={(ngongItems) => setBand({ ngongItems })} />
            </div>
          );
        })}
      </div>

      <div className="space-y-3">
        <h5 className="font-medium">Bike days</h5>
        <p className="text-sm text-muted-foreground">Leave a venue empty and the email says "On bike days" without naming dates.</p>
        <WeekdayPicker label="Karura Gate F" idPrefix="bike-karura" days={value.bikeDays.karura} onChange={(days) => setVenueDays('bikeDays', 'karura', days)} />
        <WeekdayPicker label="Ngong Sanctuary" idPrefix="bike-ngong" days={value.bikeDays.ngong} onChange={(days) => setVenueDays('bikeDays', 'ngong', days)} />
      </div>

      <div className="space-y-3">
        <h5 className="font-medium">Horse riding days</h5>
        <WeekdayPicker label="Karura Gate F" idPrefix="horse-karura" days={value.horseDays.karura} onChange={(days) => setVenueDays('horseDays', 'karura', days)} />
        <WeekdayPicker label="Ngong Sanctuary" idPrefix="horse-ngong" days={value.horseDays.ngong} onChange={(days) => setVenueDays('horseDays', 'ngong', days)} />
        <LinesField label="Horse riding day items (one per line)" items={value.horseDayItems} rows={2} onChange={(horseDayItems) => set({ horseDayItems })} />
      </div>

      <div className="space-y-3">
        <h5 className="font-medium">Special days</h5>
        <p className="text-sm text-muted-foreground">Shown only to families booked on that date.</p>
        {value.specialDates.map((entry, index) => (
          <div key={index} className="flex flex-col sm:flex-row gap-2">
            <Input
              type="date"
              aria-label="Special day date"
              className="sm:w-44"
              value={entry.date}
              onChange={(e) => set({ specialDates: value.specialDates.map((d, i) => (i === index ? { ...d, date: e.target.value } : d)) })}
            />
            <Input
              aria-label="What to bring on this day"
              placeholder="What to bring"
              value={entry.item}
              onChange={(e) => set({ specialDates: value.specialDates.map((d, i) => (i === index ? { ...d, item: e.target.value } : d)) })}
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Remove special day"
              className="shrink-0"
              onClick={() => set({ specialDates: value.specialDates.filter((_, i) => i !== index) })}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => set({ specialDates: [...value.specialDates, { date: '', item: '' }] })}>
          <Plus className="h-4 w-4 mr-1" /> Add special day
        </Button>
      </div>

      <LinesField label="Closing reminders (one per line)" items={value.houseRules} rows={3} onChange={(houseRules) => set({ houseRules })} />
    </div>
  );
};
