import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Download, Mail } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { quotationService } from '@/services/quotationService';
import { invoiceService } from '@/services/invoiceService';
import { eventDateLabel, locationDisplay } from '@/utils/eventBookingDetails';
import { PartyRow, partySummary } from '@/utils/parties';

/** Party enquiries shown to Accounts as quotations: download or email the quotation. */
export const PartyQuotations: React.FC = () => {
  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ['party-enquiries'],
    queryFn: () => quotationService.listPartyEnquiries(),
  });
  const [sending, setSending] = useState<string | null>(null);

  const download = (row: PartyRow) => {
    try {
      invoiceService.downloadPDF(quotationService.buildPartyInvoiceShape(row), 'quotation');
    } catch (e) {
      toast({ title: 'Error', description: (e instanceof Error ? e.message : '') || 'Failed to download quotation.', variant: 'destructive' });
    }
  };

  const send = async (row: PartyRow) => {
    if (!row.email) {
      toast({ title: 'Error', description: 'No customer email on file.', variant: 'destructive' });
      return;
    }
    setSending(String(row.id));
    try {
      const result = await invoiceService.sendInvoiceEmail(quotationService.buildPartyInvoiceShape(row), 'quotation');
      if (!result.success) throw new Error(result.error);
      toast({ title: 'Quotation Sent', description: `Quote emailed to ${row.email}` });
    } catch (e) {
      toast({ title: 'Error', description: (e instanceof Error ? e.message : '') || 'Failed to send quotation.', variant: 'destructive' });
    } finally {
      setSending(null);
    }
  };

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="text-lg">Birthday Party Enquiries & Quotations</CardTitle>
        <CardDescription>
          Party bookings that have not been paid. Their times are not reserved until payment is received.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        {isLoading ? (
          <div className="text-center py-8 text-muted-foreground">Loading...</div>
        ) : error ? (
          <div className="text-center py-8 text-destructive">Party enquiries could not be loaded.</div>
        ) : rows.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">No open party enquiries.</div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Quote #</TableHead>
                  <TableHead>Parent</TableHead>
                  <TableHead>Event Date</TableHead>
                  <TableHead>Venue</TableHead>
                  <TableHead>Children</TableHead>
                  <TableHead>Estimate</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => {
                  const summary = partySummary(row);
                  return (
                    <TableRow key={String(row.id)}>
                      <TableCell className="font-medium whitespace-nowrap">{summary.quoteNumber || 'Not issued'}</TableCell>
                      <TableCell>
                        <div>{summary.parentName}</div>
                        <div className="text-xs text-muted-foreground">{String(row.email || '')}</div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{eventDateLabel(row)}</TableCell>
                      <TableCell>{locationDisplay(row, 'parties').label}</TableCell>
                      <TableCell>{summary.children}</TableCell>
                      <TableCell className="whitespace-nowrap">{summary.estimate}</TableCell>
                      <TableCell><Badge variant="secondary">{summary.status}</Badge></TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <Button variant="ghost" size="sm" onClick={() => download(row)} title="Download quotation" aria-label="Download quotation">
                          <Download className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => send(row)} disabled={sending === String(row.id)} title="Email quotation" aria-label="Email quotation">
                          <Mail className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export default PartyQuotations;
