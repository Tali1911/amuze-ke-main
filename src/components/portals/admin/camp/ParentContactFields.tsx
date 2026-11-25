import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ParentDetails } from '@/utils/parentCorrection';

export function ParentContactFields({ value, onChange, disabled, prefix }: {
  value: ParentDetails; onChange: (value: ParentDetails) => void; disabled: boolean; prefix: string;
}) {
  return <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
    {([
      ['parent_name', 'Parent / Guardian Name', 'text'],
      ['email', 'Email', 'email'],
      ['phone', 'Phone', 'tel'],
    ] as const).map(([key, label, type]) => <div key={key}>
      <Label htmlFor={`${prefix}-${key}`}>{label}</Label>
      <Input id={`${prefix}-${key}`} type={type} value={value[key]} required disabled={disabled}
        onChange={event => onChange({ ...value, [key]: event.target.value })} />
    </div>)}
  </div>;
}