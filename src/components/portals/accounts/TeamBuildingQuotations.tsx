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
import { TeamBuildingRow, teamBuildingSummary } from '@/utils/teamBuilding';

/** Team Building enquiries shown to Accounts as quotations: download or email the quotation. */
export const TeamBuildingQuotations: React.FC = () => {
  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ['team-building-enquiries'],
    queryFn: () => quotationService.listTeamBuildingEnquiries(),
  });
  const [sending, setSending] = useState<string | null>(null);

  const download = (row: TeamBuildingRow) => {
    try {
      invoiceService.downloadPDF(quotationService.buildTeamBuildingInvoiceShape(row), 'quotation');
    } catch (e) {
      toast({ title: 'Error', description: (e instanceof Error ? e.message : '') || 'Failed to download quotation.', variant: 'destructive' });
    }
  };

  const send = async (row: TeamBuildingRow) => {
    if (!row.email) {
      toast({ title: 'Error', description: 'No customer email on file.', variant: 'destructive' });
      return;
    }
    setSending(String(row.id));
    try {
      const result = await invoiceService.sendInvoiceEmail(quotationService.buildTeamBuildingInvoiceShape(row), 'quotation');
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
        <CardTitle className="text-lg">Team Building Enquiries & Quotations</CardTitle>
        <CardDescription>
          Team Building bookings that have not been paid. Their dates are not reserved until payment is received.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        {isLoading ? (
          <div className="text-center py-8 text-muted-foreground">Loading...</div>
        ) : error ? (
          <div className="text-center py-8 text-destructive">Team Building enquiries could not be loaded.</div>
        ) : rows.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">No open Team Building enquiries.</div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Quote #</TableHead>
                  <TableHead>Organisation</TableHead>
                  <TableHead>Event Date</TableHead>
                  <TableHead>Venue</TableHead>
                  <TableHead>Group</TableHead>
                  <TableHead>Estimate</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => {
                  const summary = teamBuildingSummary(row);
                  return (
                    <TableRow key={String(row.id)}>
                      <TableCell className="font-medium whitespace-nowrap">{summary.quoteNumber || 'Not issued'}</TableCell>
                      <TableCell>
                        <div>{summary.organisation}</div>
                        <div className="text-xs text-muted-foreground">{String(row.email || '')}</div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{eventDateLabel(row)}</TableCell>
                      <TableCell>{locationDisplay(row, 'team-building').label}</TableCell>
                      <TableCell>{summary.groupSize}</TableCell>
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

export default TeamBuildingQuotations;
