import React from 'react';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { COUNT_STATUS_LABELS, type CountLine, type CountRow, type CountStatus } from '@/utils/inventory';

const VARIANT: Record<CountStatus, 'outline' | 'secondary' | 'destructive' | 'default'> = {
  new: 'default', changed: 'secondary', unchanged: 'outline', held: 'destructive', skipped: 'outline',
};
const num = (v: string): number | null => (v.trim() === '' ? null : Number(v));

/** Editable Quantity / Good / Neutral / Bad rows, shared by the spreadsheet import and the on-screen bulk count. */
export const InventoryCountRows: React.FC<{
  lines: CountLine[];
  onChange: (index: number, patch: Partial<CountRow>) => void;
  editableName?: boolean;
  allowSkip?: boolean;
  hint?: (line: CountLine) => string | undefined;
}> = ({ lines, onChange, editableName, allowSkip, hint }) => (
  <div className="overflow-x-auto rounded-md border">
    <Table className="min-w-[640px]">
      <TableHeader>
        <TableRow>
          <TableHead>Item</TableHead>
          <TableHead className="w-24">Quantity</TableHead>
          <TableHead className="w-16 text-right">Good</TableHead>
          <TableHead className="w-24">Neutral</TableHead>
          <TableHead className="w-24">Bad</TableHead>
          <TableHead>Result</TableHead>
          {allowSkip && <TableHead className="w-14">Skip</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {lines.map((line, i) => {
          const { row } = line;
          const label = row.name || `row ${i + 1}`;
          const good = row.quantity === null ? null : row.quantity - row.neutral - row.bad;
          const note = hint?.(line);
          return (
            <TableRow key={i} className={row.skip ? 'opacity-50' : undefined}>
              <TableCell>
                {editableName ? (
                  <Input aria-label={`Item name, row ${i + 1}`} value={row.name} disabled={row.skip}
                    onChange={e => onChange(i, { name: e.target.value })} />
                ) : <span className="font-medium">{row.name}</span>}
                {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
              </TableCell>
              <TableCell>
                <Input aria-label={`Quantity for ${label}`} type="number" min="0" step="any" disabled={row.skip}
                  value={row.quantity ?? ''} onChange={e => onChange(i, { quantity: num(e.target.value) })} />
              </TableCell>
              <TableCell className="text-right">{good === null || good < 0 ? '—' : good}</TableCell>
              <TableCell>
                <Input aria-label={`Neutral for ${label}`} type="number" min="0" step="any" disabled={row.skip}
                  value={row.neutral || ''} placeholder="0" onChange={e => onChange(i, { neutral: num(e.target.value) ?? 0 })} />
              </TableCell>
              <TableCell>
                <Input aria-label={`Bad for ${label}`} type="number" min="0" step="any" disabled={row.skip}
                  value={row.bad || ''} placeholder="0" onChange={e => onChange(i, { bad: num(e.target.value) ?? 0 })} />
              </TableCell>
              <TableCell>
                <Badge variant={VARIANT[line.status]}>{COUNT_STATUS_LABELS[line.status]}</Badge>
                {line.problem && <p className="mt-1 text-xs text-destructive">{line.problem}</p>}
              </TableCell>
              {allowSkip && (
                <TableCell>
                  <Checkbox aria-label={`Skip ${label}`} checked={!!row.skip} onCheckedChange={v => onChange(i, { skip: v === true })} />
                </TableCell>
              )}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  </div>
);
