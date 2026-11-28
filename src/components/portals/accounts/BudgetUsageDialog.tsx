import React, { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Download, FileText, Paperclip } from 'lucide-react';
import { financialService, Budget, Expense } from '@/services/financialService';
import { budgetUsage, BudgetUsage } from '@/utils/budgetUsage';
import { downloadBudgetUsageCsv, downloadBudgetUsagePdf } from '@/utils/budgetReportExport';
import { parseReceiptUrls, receiptLabel } from '@/utils/receipts';
import { parseLocalDate } from '@/utils/dateUtils';
import { toast } from '@/hooks/use-toast';

interface Props {
  budget: Budget | null;
  onClose: () => void;
}

const kes = (n: number) => `KES ${n.toLocaleString()}`;
const day = (value: string) => {
  try {
    return parseLocalDate(value.slice(0, 10)).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return value;
  }
};

const BudgetUsageDialog: React.FC<Props> = ({ budget, onClose }) => {
  const [usage, setUsage] = useState<BudgetUsage<Budget, Expense> | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    setUsage(null);
    setError(false);
    if (!budget) return;
    let active = true;
    financialService.getApprovedBudgetExpenses(budget.id)
      .then(expenses => { if (active) setUsage(budgetUsage(budget, expenses)); })
      .catch(err => {
        console.error('Error loading budget usage:', err);
        if (active) setError(true);
      });
    return () => { active = false; };
  }, [budget]);

  const run = (download: (u: BudgetUsage) => void) => {
    if (!usage) return;
    try {
      download(usage);
    } catch (err) {
      console.error('Budget report download failed:', err);
      toast({ title: 'Error', description: 'Could not create the report.', variant: 'destructive' });
    }
  };

  return (
    <Dialog open={!!budget} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto mx-4 sm:mx-auto">
        <DialogHeader>
          <DialogTitle>{budget?.name} — Budget Usage</DialogTitle>
          <DialogDescription>
            {budget && `${budget.category}${budget.department ? ` · ${budget.department}` : ''} · ${day(budget.period_start)} to ${day(budget.period_end)} · Approved expenses only`}
          </DialogDescription>
        </DialogHeader>

        {error ? (
          <div className="py-8 text-center text-sm text-destructive">
            Could not load the expenses for this budget. Please close and try again.
          </div>
        ) : !usage ? (
          <div className="py-8 text-center text-sm text-muted-foreground">Loading expenses...</div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">Allocated</div>
                <div className="font-semibold">{kes(usage.allocated)}</div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">Spent</div>
                <div className="font-semibold">{kes(usage.spent)}</div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">{usage.remaining < 0 ? 'Overspent' : 'Remaining'}</div>
                <div className={`font-semibold ${usage.remaining < 0 ? 'text-destructive' : ''}`}>{kes(Math.abs(usage.remaining))}</div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">Used</div>
                <div className="font-semibold">{usage.utilization.toFixed(1)}%</div>
                <Progress value={Math.min(usage.utilization, 100)} className="h-1.5 mt-1" />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2 sm:justify-end">
              <Button variant="outline" size="sm" onClick={() => run(downloadBudgetUsagePdf)}>
                <FileText className="h-4 w-4 mr-2" />
                Download PDF
              </Button>
              <Button variant="outline" size="sm" onClick={() => run(downloadBudgetUsageCsv)}>
                <Download className="h-4 w-4 mr-2" />
                Download CSV
              </Button>
            </div>

            {usage.expenses.length === 0 ? (
              <div className="py-6 text-center text-sm text-muted-foreground border rounded-lg">
                No approved expenses have been recorded against this budget yet.
              </div>
            ) : (
              <div className="border rounded-lg overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead className="hidden sm:table-cell">Vendor</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Receipts</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {usage.expenses.map(expense => {
                      const receipts = parseReceiptUrls(expense.receipt_url);
                      return (
                        <TableRow key={expense.id}>
                          <TableCell className="whitespace-nowrap">{day(expense.expense_date)}</TableCell>
                          <TableCell>
                            <div>{expense.description}</div>
                            <div className="text-xs text-muted-foreground">{expense.category}</div>
                          </TableCell>
                          <TableCell className="hidden sm:table-cell">{expense.vendor || '-'}</TableCell>
                          <TableCell><Badge variant="secondary">{expense.status.toUpperCase()}</Badge></TableCell>
                          <TableCell>
                            {receipts.length === 0 ? '-' : (
                              <div className="flex flex-col gap-1">
                                {receipts.map((url, i) => (
                                  <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                                    <Paperclip className="h-3 w-3" />
                                    <span className="max-w-[120px] truncate">{receiptLabel(url, i)}</span>
                                  </a>
                                ))}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-right whitespace-nowrap">{kes(Number(expense.amount))}</TableCell>
                        </TableRow>
                      );
                    })}
                    <TableRow>
                      <TableCell colSpan={5} className="text-right font-semibold">Total ({usage.expenses.length} approved)</TableCell>
                      <TableCell className="text-right font-semibold whitespace-nowrap">{kes(usage.spent)}</TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default BudgetUsageDialog;
