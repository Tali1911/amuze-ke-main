import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/hooks/use-toast';
import { downloadInventoryDetail } from '@/utils/inventoryReportExport';
import type { Cell, DetailSection, InventoryDetail } from '@/utils/inventoryStatDetails';

const show = (v: Cell) => (typeof v === 'number' ? v.toLocaleString('en-KE', { maximumFractionDigits: 2 }) : v || '—');
export const detailFigure = (d: Pick<InventoryDetail, 'value' | 'money'>) =>
  d.money ? `KES ${Math.round(d.value).toLocaleString('en-KE')}` : d.value.toLocaleString('en-KE');

/** One list of records, exactly as it is downloaded. `action` adds a last column of buttons per row. */
export const DetailTable: React.FC<{ section: DetailSection; action?: (rowIndex: number) => React.ReactNode }> = ({ section, action }) => (
  section.rows.length === 0 ? (
    <p className="py-6 text-center text-sm text-muted-foreground">{section.empty}</p>
  ) : (
    <Table style={{ minWidth: `${section.columns.length * 7 + (action ? 12 : 0)}rem` }} containerClassName="max-w-full overscroll-x-contain"
      containerProps={{ tabIndex: 0, role: 'region', 'aria-label': `${section.title} table` }}>
      <TableHeader>
        <TableRow>
          {section.columns.map(c => <TableHead key={c}>{c}</TableHead>)}
          {action && <TableHead className="text-right">Actions</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {section.rows.map((row, i) => (
          <TableRow key={i}>
            {row.map((v, j) => <TableCell key={j} className={typeof v === 'number' ? 'whitespace-nowrap text-right' : j === 0 ? 'font-medium' : ''}>{show(v)}</TableCell>)}
            {action && <TableCell className="whitespace-nowrap text-right">{action(i)}</TableCell>}
          </TableRow>
        ))}
      </TableBody>
      {section.totalRow && (
        <TableFooter>
          <TableRow>
            {section.totalRow.map((v, j) => <TableCell key={j} className={typeof v === 'number' ? 'whitespace-nowrap text-right font-semibold' : 'font-semibold'}>{v === '' ? '' : show(v)}</TableCell>)}
            {action && <TableCell />}
          </TableRow>
        </TableFooter>
      )}
    </Table>
  )
);

/** Excel and PDF downloads of one detail, holding the same rows and totals as the screen. */
export const DetailDownloads: React.FC<{ detail: InventoryDetail }> = ({ detail }) => {
  const [busy, setBusy] = useState(false);
  const download = (format: 'xlsx' | 'pdf') => {
    setBusy(true);
    void downloadInventoryDetail(detail, format)
      .catch(() => toast({ title: 'The file could not be downloaded. Please try again.', variant: 'destructive' }))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <Button variant="outline" disabled={busy} onClick={() => download('xlsx')}><Download className="mr-2 h-4 w-4" />Download Excel</Button>
      <Button variant="outline" disabled={busy} onClick={() => download('pdf')}><Download className="mr-2 h-4 w-4" />Download PDF</Button>
    </>
  );
};

/** Opens from a figure at the top of the page and lists exactly the records behind it. */
export const InventoryStatDialog: React.FC<{ detail: InventoryDetail | null; onClose: () => void }> = ({ detail, onClose }) => (
  <Dialog open={!!detail} onOpenChange={o => !o && onClose()}>
    <DialogContent className="flex max-h-[92dvh] w-[95vw] max-w-5xl flex-col gap-0 overflow-hidden p-0">
      <DialogHeader className="shrink-0 px-6 pb-4 pt-6 pr-12">
        <DialogTitle>{detail ? `${detail.title}: ${detailFigure(detail)}` : ''}</DialogTitle>
        <DialogDescription>{detail?.description}</DialogDescription>
      </DialogHeader>
      {detail && (
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 pb-4">
          {detail.sections.map(section => (
            <section key={section.title} className="min-w-0 space-y-2">
              <h3 className="text-sm font-semibold">{section.title} ({section.rows.length})</h3>
              <DetailTable section={section} />
            </section>
          ))}
        </div>
      )}
      <DialogFooter className="shrink-0 gap-2 border-t bg-background px-6 py-4">
        {detail && <DetailDownloads detail={detail} />}
        <Button onClick={onClose}>Close</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
);
