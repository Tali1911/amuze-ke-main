import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const ProgramFormTextEditor = ({ value, onChange }: {
  value: Record<string, string>;
  onChange: (value: Record<string, string>) => void;
}) => {
  const id = useId();
  return (
    <Card>
      <CardHeader><CardTitle className="text-lg">Form Headings &amp; Additional Labels</CardTitle></CardHeader>
      <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {Object.entries(value).map(([key, text]) => (
          <div key={key} className="space-y-2">
            <Label htmlFor={`${id}-${key}`} className="capitalize">
              {key.replace(/([A-Z])/g, " $1")}
            </Label>
            <Input id={`${id}-${key}`} value={text} onChange={(event) => onChange({ ...value, [key]: event.target.value })} />
          </div>
        ))}
      </CardContent>
    </Card>
  );
};
