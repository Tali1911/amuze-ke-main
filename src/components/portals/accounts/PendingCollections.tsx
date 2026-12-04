import React, { useState, useEffect, useMemo } from 'react';
import { useDragScroll } from '@/hooks/useDragScroll';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Search, FileText, CheckCircle, RefreshCw, Send, DollarSign, Mail, Receipt, Download, FileDown, AlertTriangle, Pencil } from 'lucide-react';
import { accountsActionService, AccountsActionItem } from '@/services/accountsActionService';
import { campRegistrationService } from '@/services/campRegistrationService';
import { financialService } from '@/services/financialService';
import { invoiceService } from '@/services/invoiceService';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { useSupabaseAuth } from '@/hooks/useSupabaseAuth';
import { formatDistanceToNow } from 'date-fns';
import { downloadPendingInvoicePDF, downloadFamilyInvoicePDF, exportPendingCollectionsCSV } from '@/utils/pendingCollectionsExport';
import { displayLocation } from '@/lib/locationDisplay';
import { EXTRA_ACTIVITY_TYPE, formatExtraActivityCollectionLabel } from '@/utils/extraActivities';
import { useFamilyLedger } from '@/hooks/useFamilyLedger';
import { collectionBalances, collectionContact, familyKey, CollectionBalance } from '@/utils/familyCredit';
import { loadClientLedger } from '@/services/clientStatementService';
import { collectionActionKey, collectionActionReview, CollectionAction } from '@/utils/collectionActionReview';
import { ParentDetailsEditor } from '@/components/portals/admin/camp/ParentDetailsEditor';
import { CampRegistration } from '@/types/campRegistration';
import { DialogDescription } from '@/components/ui/dialog';

export const PendingCollections: React.FC = () => {
  const { user } = useSupabaseAuth();
  const ledger = useFamilyLedger();
  const balances = useMemo(() => ledger.data && !ledger.isError
    ? collectionBalances(ledger.data.source, ledger.data.statements) : new Map<string, CollectionBalance>(), [ledger.data, ledger.isError]);
  const balanceFor = (item: AccountsActionItem) => balances.get(item.id);
  const getParentKey = (item: AccountsActionItem) => collectionActionKey(item, Boolean(balanceFor(item)?.verified) && !ledger.isError && !ledger.isFetching && !ledger.isPending, familyKey(collectionContact(item, ledger.data?.source)));
  const netDue = (item: AccountsActionItem) => (!ledger.isFetching && !ledger.isPending ? balanceFor(item)?.outstanding : undefined) ?? Math.max(0, item.amount_due - item.amount_paid);
  const canCollect = (familyItems: AccountsActionItem[]) => !ledger.isFetching && !ledger.isError
    && familyItems.length > 0 && familyItems.every(item => balanceFor(item)?.verified);
  const [items, setItems] = useState<AccountsActionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('pending');
  const [searchTerm, setSearchTerm] = useState('');
  const [actionDialog, setActionDialog] = useState<'invoice' | 'payment' | null>(null);
  const [notes, setNotes] = useState('');
  const [review, setReview] = useState<{ item: AccountsActionItem; action: CollectionAction; reason: ReturnType<typeof collectionActionReview> } | null>(null);
  const [approvedContacts, setApprovedContacts] = useState('');
  const [editingParent, setEditingParent] = useState<CampRegistration | null>(null);
  const [openingParent, setOpeningParent] = useState(false);
  const [processing, setProcessing] = useState(false);
  const contactSnapshot = (rows: AccountsActionItem[]) => JSON.stringify(rows.map(row => [row.id, row.parent_name, row.email, row.phone, netDue(row)]));
  const [sendingDigest, setSendingDigest] = useState(false);
  // For family-level actions we store the parent key instead of a single item
  const [selectedParentKey, setSelectedParentKey] = useState<string | null>(null);
  // Payment amount input for partial payment support
  const [paymentAmount, setPaymentAmount] = useState<string>('');
  // Date range filter (filters by attendance/check-in date = created_at)
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const tableScroll = useDragScroll();

  const handleSendTestDigest = async () => {
    try {
      setSendingDigest(true);
      const { data, error } = await supabase.functions.invoke('daily-pending-digest');
      if (error) throw error;
      if (data?.success === false) {
        toast.error(`Failed: ${data.error || 'Unknown error'}`);
        return;
      }
      if (data?.pendingCount === 0) {
        toast.info('No pending collections to report');
      } else {
        toast.success(`Digest sent! ${data?.pendingCount || 0} items`);
      }
    } catch (error: any) {
      console.error('Error sending digest:', error);
      toast.error(`Failed to send digest: ${error.message || 'Unknown error'}`);
    } finally {
      setSendingDigest(false);
    }
  };

  const loadItems = async () => {
    try {
      setLoading(true);
      const data = await accountsActionService.getActionItems({
        status: statusFilter !== 'all' ? statusFilter : undefined
      });
      setItems(data);
      void ledger.refetch();
    } catch (error) {
      console.error('Error loading action items:', error);
      toast.error('Failed to load pending items');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadItems(); }, [statusFilter]);

  useEffect(() => {
    const channel = supabase
      .channel('accounts-action-items-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'accounts_action_items' }, () => loadItems())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [statusFilter]);

  // ── Aggregate by parent ──────────────────────────────────────────────
  const parentAggregates = useMemo(() => {
    const map = new Map<string, {
      totalDue: number;
      totalPaid: number;
      items: AccountsActionItem[];
      parentName: string;
      email: string;
      phone: string;
    }>();
    items.filter(i => i.status === 'pending').forEach(item => {
      const key = getParentKey(item);
      const existing = map.get(key) || {
        totalDue: 0, totalPaid: 0, items: [],
        parentName: item.parent_name,
        email: item.email || '',
        phone: item.phone || '',
      };
      existing.totalDue += item.amount_due;
      existing.totalPaid += item.amount_paid;
      existing.items.push(item);
      map.set(key, existing);
    });
    return map;
  }, [items, ledger.data, ledger.isError, ledger.isFetching, ledger.isPending]);

  // Get family items for the selected parent
  const selectedFamilyItems = useMemo(() => {
    if (!selectedParentKey) return [];
    return parentAggregates.get(selectedParentKey)?.items || [];
  }, [selectedParentKey, parentAggregates]);

  const selectedFamilyBalance = useMemo(() => {
    return selectedFamilyItems.reduce((sum, i) => sum + netDue(i), 0);
  }, [selectedFamilyItems, balances, ledger.isFetching, ledger.isPending]);

  // Track which parent keys are the "first row" so we only show buttons once
  const isFirstRowForParent = useMemo(() => {
    const seen = new Set<string>();
    const map = new Map<string, boolean>();
    items.forEach(item => {
      const key = getParentKey(item);
      map.set(item.id, !seen.has(key));
      seen.add(key);
    });
    return map;
  }, [items, ledger.data, ledger.isError, ledger.isFetching, ledger.isPending]);

  // Check if any items for a parent already have invoices sent
  const parentHasInvoiceSent = (parentKey: string) => {
    const agg = parentAggregates.get(parentKey);
    return agg?.items.some(i => i.invoice_sent) || false;
  };

  // ── Send Family Invoice ──────────────────────────────────────────────
  const handleSendFamilyInvoice = async () => {
    if (!selectedParentKey || !user?.id) return;
    const family = parentAggregates.get(selectedParentKey);
    if (!family || family.items.length === 0) return;

    const decision = collectionActionReview('invoice', balancesReady, family.items.map(balanceFor));
    if (decision !== 'ready' && !(decision === 'contact-review' && approvedContacts === contactSnapshot(family.items))) {
      requestAction(family.items[0], 'invoice'); return;
    }
    if (family.items.some(item => (balanceFor(item)?.covered || 0) > 0)) {
      toast.info('Use the client statement for this credit-adjusted balance; existing invoices are kept unchanged.');
      return;
    }
    if (processing) return;
    setProcessing(true);
    try {
      const fresh = await loadClientLedger();
      const freshBalances = collectionBalances(fresh.source, fresh.statements);
      if (family.items.some(item => {
        const currentItem = fresh.source.actionItems.find(row => row.id === item.id);
        const currentBalance = freshBalances.get(item.id);
        return !currentItem || currentItem.status !== 'pending'
          || currentItem.parent_name !== item.parent_name || currentItem.email !== item.email || currentItem.phone !== item.phone
          || currentBalance?.verified !== balanceFor(item)?.verified || currentBalance?.outstanding !== netDue(item);
      })) {
        await loadItems();
        toast.info('The contacts or balance changed. Review the updated record before sending.');
        closeDialog();
        return;
      }
      // Build children array for consolidated invoice
      const children = family.items.map(item => ({
        childName: item.child_name,
        price: netDue(item),
      }));

      const totalAmount = children.reduce((sum, c) => sum + c.price, 0);
      // Use first item's registration id as the primary reference
      const primaryItem = family.items[0];

      const invoice = await invoiceService.createFromRegistration({
        id: primaryItem.registration_id,
        type: (primaryItem.registration_type as any) || 'camp',
        parentName: family.parentName,
        email: family.email,
        programName: primaryItem.camp_type || 'Camp Program',
        totalAmount,
        children,
      }, user.id);

      // Send one email
      if (family.email) {
        const emailResult = await invoiceService.sendInvoiceEmail(invoice);
        if (!emailResult.success) {
          console.error('Failed to send invoice email:', emailResult.error);
          toast.warning(`Invoice created but email failed: ${emailResult.error}`);
        }
      }

      // Update ALL action items for this parent with the invoice reference
      for (const item of family.items) {
        await accountsActionService.updateActionItem(item.id, {
          invoice_id: invoice.id,
          invoice_sent: true,
          invoice_sent_at: new Date().toISOString(),
          notes: notes || `Invoice ${invoice.invoice_number} sent (family)`,
        });
      }

      toast.success(`Family invoice ${invoice.invoice_number} sent to ${family.parentName} (${family.items.length} children)`);
      closeDialog();
      loadItems();
    } catch (error) {
      console.error('Error creating/sending family invoice:', error);
      toast.error('Failed to create family invoice');
    } finally { setProcessing(false); }
  };

  // ── Record Payment (with partial support) ────────────────────────────
  const handleRecordPayment = async () => {
    if (!selectedParentKey || !user?.id) return;
    const family = parentAggregates.get(selectedParentKey);
    if (!family || family.items.length === 0) return;

    const enteredAmount = parseFloat(paymentAmount) || 0;
    if (!canCollect(family.items)) { toast.error('Wait for verified family balances before recording payment.'); return; }
    const familyBalance = family.items.reduce((sum, item) => sum + netDue(item), 0);
    if (enteredAmount <= 0) {
      toast.error('Please enter a valid payment amount');
      return;
    }
    if (enteredAmount > familyBalance) {
      toast.error(`Payment cannot exceed the outstanding KES ${familyBalance.toLocaleString()}`);
      return;
    }

    const activityItems = family.items.filter(item => item.registration_type === EXTRA_ACTIVITY_TYPE);
    const campItems = family.items.filter(item => item.registration_type !== EXTRA_ACTIVITY_TYPE);
    if (activityItems.some(item => !item.invoice_id)) {
      toast.error('An activity is missing its invoice link. Reload collections before recording payment.');
      return;
    }

    if (processing) return;
    setProcessing(true);
    try {
      // Revalidate before accepting money; projected coverage is never a new receipt.
      const fresh = await loadClientLedger();
      const freshBalances = collectionBalances(fresh.source, fresh.statements);
      if (family.items.some(item => {
        const current = freshBalances.get(item.id);
        return !current?.verified || current.outstanding !== netDue(item);
      })) {
        await ledger.refetch();
        toast.info('The family balance changed. Review the updated amount before recording payment.');
        return;
      }
      const paymentRef = `ACCOUNTS-${Date.now()}`;
      let remaining = enteredAmount;

      // Activity receipts belong to their own invoices and must never mark the camp booking paid.
      for (const [index, item] of activityItems.entries()) {
        const itemBalance = netDue(item);
        if (remaining <= 0 || itemBalance <= 0) continue;
        const allocated = Math.min(remaining, itemBalance);
        const newAmountPaid = item.amount_paid + allocated;
        const isItemFullyPaid = newAmountPaid >= item.amount_due;
        remaining -= allocated;

        await financialService.createPayment({
          invoice_id: item.invoice_id,
          registration_id: item.registration_id || null,
          registration_type: EXTRA_ACTIVITY_TYPE,
          source: 'pending_collections',
          customer_name: family.parentName,
          program_name: item.camp_type || 'Extra activity',
          amount: allocated,
          payment_method: 'mpesa',
          payment_reference: `${paymentRef}-ACT-${index + 1}`,
          payment_date: new Date().toISOString().split('T')[0],
          status: 'completed',
          notes: notes || `Activity payment for ${formatExtraActivityCollectionLabel(item.child_name, item.camp_type)}`,
          created_by: user.id,
        });
        await accountsActionService.updateActionItem(item.id, {
          amount_paid: newAmountPaid,
          notes: notes || `Activity payment: KES ${allocated.toLocaleString()} applied`,
          ...(isItemFullyPaid ? {
            status: 'completed' as const,
            completed_at: new Date().toISOString(),
            completed_by: user.id,
          } : {}),
        });
        if (item.invoice_id) await financialService.updateInvoice(item.invoice_id, { status: isItemFullyPaid ? 'paid' : 'sent' });
      }

      // Preserve the established camp-family allocation for the non-activity portion.
      const campItemsWithBalance = campItems.filter(item => netDue(item) > 0);
      const campBalance = campItemsWithBalance.reduce((sum, item) => sum + netDue(item), 0);
      const campPaymentAmount = Math.min(remaining, campBalance);
      const isCampFullPayment = campPaymentAmount >= campBalance && campBalance > 0;
      let campRemaining = campPaymentAmount;

      for (const item of campItemsWithBalance) {
        const itemBalance = netDue(item);
        const allocated = isCampFullPayment ? itemBalance : Math.min(campRemaining, itemBalance);
        if (allocated <= 0) continue;
        campRemaining -= allocated;
        const newAmountPaid = item.amount_paid + allocated;
        const isItemFullyPaid = newAmountPaid >= item.amount_due;

        if (item.registration_id) {
          await campRegistrationService.updatePaymentStatus(
            item.registration_id,
            isItemFullyPaid ? 'paid' : 'partial',
            isItemFullyPaid ? 'mpesa' : undefined,
            paymentRef
          );
        }
        if (item.invoice_id && isItemFullyPaid) {
          await financialService.updateInvoice(item.invoice_id, { status: 'paid' });
        }
        await accountsActionService.updateActionItem(item.id, {
          amount_paid: newAmountPaid,
          notes: notes || `Payment: KES ${allocated.toLocaleString()} applied`,
          ...(isItemFullyPaid ? {
            status: 'completed' as const,
            completed_at: new Date().toISOString(),
            completed_by: user.id,
          } : {}),
        });
      }

      if (campPaymentAmount > 0 && campItemsWithBalance[0]?.registration_id) {
        const primary = campItemsWithBalance[0];
        await financialService.createPayment({
          registration_id: primary.registration_id,
          registration_type: 'camp',
          invoice_id: primary.invoice_id || null,
          source: 'pending_collections',
          customer_name: family.parentName,
          program_name: primary.camp_type || 'Camp',
          amount: campPaymentAmount,
          payment_method: 'mpesa',
          payment_reference: paymentRef,
          payment_date: new Date().toISOString().split('T')[0],
          status: 'completed',
          notes: notes || `${isCampFullPayment ? 'Full' : 'Partial'} camp payment from Pending Collections`,
          created_by: user.id,
        });
      }

      const remainingBalance = familyBalance - enteredAmount;
      toast.success(remainingBalance <= 0
        ? `Full payment of KES ${enteredAmount.toLocaleString()} recorded for ${family.parentName}`
        : `Partial payment of KES ${enteredAmount.toLocaleString()} recorded for ${family.parentName}. Remaining: KES ${remainingBalance.toLocaleString()}`);
      closeDialog();
      loadItems();
    } catch (error) {
      console.error('Error recording payment:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to record payment');
    } finally { setProcessing(false); }
  };

  const handleMarkComplete = async (item: AccountsActionItem) => {
    if (!user?.id) return;
    try {
      await accountsActionService.markCompleted(item.id, user.id, 'Marked complete');
      toast.success('Item marked as complete');
      loadItems();
    } catch (error) {
      console.error('Error:', error);
      toast.error('Failed to update');
    }
  };

  const closeDialog = () => {
    setActionDialog(null);
    setSelectedParentKey(null);
    setNotes('');
    setPaymentAmount('');
    setApprovedContacts('');
  };

  const openFamilyAction = (item: AccountsActionItem, action: 'invoice' | 'payment') => {
    const key = getParentKey(item);
    setSelectedParentKey(key);
    setActionDialog(action);
    if (action === 'payment') {
      const agg = parentAggregates.get(key);
      setPaymentAmount(agg ? agg.items.reduce((sum, row) => sum + netDue(row), 0).toString() : netDue(item).toString());
    }
  };

  const executeAction = async (item: AccountsActionItem, action: CollectionAction, reviewed = false) => {
    const rows = action === 'pdf' ? [item] : parentAggregates.get(getParentKey(item))?.items || [item];
    if (action === 'pdf') {
      downloadPendingInvoicePDF({ ...item, amount_due: item.amount_paid + netDue(item) });
      toast.success('Personal invoice PDF downloaded');
    } else if (action === 'family-pdf') {
      await downloadFamilyInvoicePDF(rows.map(row => ({ ...row, amount_due: row.amount_paid + netDue(row) })));
      toast.success('Family invoice PDF downloaded');
    } else {
      setApprovedContacts(reviewed ? contactSnapshot(rows) : '');
      openFamilyAction(item, action);
    }
  };

  const requestAction = (item: AccountsActionItem, action: CollectionAction) => {
    const rows = action === 'pdf' ? [item] : parentAggregates.get(getParentKey(item))?.items || [item];
    const reason = collectionActionReview(action, balancesReady, rows.map(balanceFor));
    if (reason === 'ready') { void executeAction(item, action); return; }
    setReview({ item, action, reason });
  };

  const editReviewParent = async () => {
    if (!review?.item.registration_id) return;
    setOpeningParent(true);
    try {
      const registration = await campRegistrationService.getRegistrationById(review.item.registration_id);
      if (!registration) throw new Error('Registration not found');
      setEditingParent(registration);
      setReview(null);
      closeDialog();
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not open parent details'); }
    finally { setOpeningParent(false); }
  };

  const filteredItems = items.filter(item => {
    // Date range filter (created_at ≈ check-in/attendance date)
    if (dateFrom) {
      const from = new Date(dateFrom); from.setHours(0, 0, 0, 0);
      if (new Date(item.created_at) < from) return false;
    }
    if (dateTo) {
      const to = new Date(dateTo); to.setHours(23, 59, 59, 999);
      if (new Date(item.created_at) > to) return false;
    }
    if (!searchTerm) return true;
    const search = searchTerm.toLowerCase();
    return (
      item.child_name.toLowerCase().includes(search) ||
      item.parent_name.toLowerCase().includes(search) ||
      item.email?.toLowerCase().includes(search) ||
      item.phone?.includes(search) ||
      item.camp_type?.toLowerCase().includes(search) ||
      item.invoice_number?.toLowerCase().includes(search)
    );
  });

  const hasActiveFilters = !!(dateFrom || dateTo || searchTerm || statusFilter !== 'all');
  const statsSource = hasActiveFilters ? filteredItems : items;
  const totalPending = statsSource.filter(i => i.status === 'pending').reduce((sum, i) => sum + netDue(i), 0);
  const balancesReady = !ledger.isError && !ledger.isPending && !ledger.isFetching;
  const todayStr = new Date().toISOString().slice(0, 10);
  const completedTodayCount = hasActiveFilters
    ? statsSource.filter(i => i.status === 'completed').length
    : items.filter(i => i.status === 'completed' && (i.completed_at || '').slice(0, 10) === todayStr).length;
  const completedLabel = hasActiveFilters ? 'Completed (filtered)' : 'Completed Today';

  return (
    <div className="min-w-0 max-w-full space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <CardTitle className="text-lg flex items-center gap-2">
              <FileText className="h-5 w-5" />
              Pending Collections
            </CardTitle>
            <div className="flex gap-2 flex-wrap">
              <Button
                variant="outline"
                size="sm"
                disabled={!balancesReady}
                onClick={() => {
                  if (filteredItems.length === 0) {
                    toast.info('No rows to export');
                    return;
                  }
                  const stamp = new Date().toISOString().slice(0, 10);
                  exportPendingCollectionsCSV(filteredItems.map(item => ({ ...item, amount_due: item.amount_paid + netDue(item) })), `pending-collections-${stamp}.csv`);
                  toast.success(`Exported ${filteredItems.length} rows to CSV`);
                }}
              >
                <FileDown className="h-4 w-4 mr-1" />
                Export CSV
              </Button>
              <Button variant="outline" size="sm" onClick={handleSendTestDigest} disabled={sendingDigest}>
                <Mail className="h-4 w-4 mr-1" />
                {sendingDigest ? 'Sending...' : 'Send Digest'}
              </Button>
              <Button variant="outline" size="sm" onClick={loadItems}>
                <RefreshCw className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col sm:flex-row gap-3 mb-4">
            <div className="flex-1 flex gap-2">
              <Input
                placeholder="Search by name, email, or phone..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="flex-1"
              />
              <Button variant="outline">
                <Search className="h-4 w-4" />
              </Button>
            </div>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full sm:w-[150px]">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="in_progress">In Progress</SelectItem>
                <SelectItem value="completed">Completed</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Date range filter — by attendance/check-in date */}
          <div className="flex flex-col sm:flex-row gap-2 mb-4 items-start sm:items-end">
            <div className="flex-1 w-full sm:w-auto">
              <Label className="text-xs text-muted-foreground">Attended from</Label>
              <Input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                max={dateTo || undefined}
              />
            </div>
            <div className="flex-1 w-full sm:w-auto">
              <Label className="text-xs text-muted-foreground">Attended to</Label>
              <Input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                min={dateFrom || undefined}
              />
            </div>
            <div className="flex gap-2 flex-wrap">
              <Button variant="outline" size="sm" onClick={() => {
                const t = new Date().toISOString().slice(0, 10);
                setDateFrom(t); setDateTo(t);
              }}>Today</Button>
              <Button variant="outline" size="sm" onClick={() => {
                const now = new Date();
                const start = new Date(now); start.setDate(now.getDate() - now.getDay());
                setDateFrom(start.toISOString().slice(0, 10));
                setDateTo(now.toISOString().slice(0, 10));
              }}>This Week</Button>
              <Button variant="outline" size="sm" onClick={() => {
                const now = new Date();
                const start = new Date(now.getFullYear(), now.getMonth(), 1);
                setDateFrom(start.toISOString().slice(0, 10));
                setDateTo(now.toISOString().slice(0, 10));
              }}>This Month</Button>
              {(dateFrom || dateTo) && (
                <Button variant="ghost" size="sm" onClick={() => { setDateFrom(''); setDateTo(''); }}>
                  Clear
                </Button>
              )}
            </div>
          </div>

          {ledger.isError && <p role="alert" className="text-sm text-destructive mb-3">Family balances unavailable. Refresh before collecting payment.</p>}
          {/* Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
            <Card className="p-3 bg-orange-50 dark:bg-orange-950/20">
              <div className="text-xl font-bold text-orange-600">
                {statsSource.filter(i => i.status === 'pending').length}
              </div>
              <div className="text-xs text-muted-foreground">Pending Items{hasActiveFilters ? ' (filtered)' : ''}</div>
            </Card>
            <Card className="p-3 bg-blue-50 dark:bg-blue-950/20">
              <div className="text-xl font-bold text-blue-600">
                {balancesReady ? `KES ${totalPending.toLocaleString()}` : ledger.isError ? 'Unavailable' : 'Updating…'}
              </div>
              <div className="text-xs text-muted-foreground">Total Outstanding{hasActiveFilters ? ' (filtered)' : ''}</div>
            </Card>
            <Card className="p-3 bg-green-50 dark:bg-green-950/20 col-span-2 sm:col-span-1">
              <div className="text-xl font-bold text-green-600">
                {completedTodayCount}
              </div>
              <div className="text-xs text-muted-foreground">{completedLabel}</div>
            </Card>
          </div>
        </CardContent>
      </Card>

      {/* Items table */}
      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="text-center py-8 text-muted-foreground">Loading...</div>
          ) : filteredItems.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              {statusFilter === 'pending' ? 'No pending collections!' : 'No items found'}
            </div>
          ) : (
              <Table
                containerRef={tableScroll.ref}
                containerProps={tableScroll.handlers}
                containerClassName="max-h-[60vh] overflow-x-scroll overflow-y-auto overscroll-contain touch-pan-y cursor-grab active:cursor-grabbing [scrollbar-gutter:stable_both-edges] sm:max-h-[65vh] lg:max-h-[70vh]"
                className="min-w-[64rem]"
              >
                <TableHeader>
                  <TableRow>
                    <TableHead>Child</TableHead>
                    <TableHead className="hidden sm:table-cell">Parent</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="hidden md:table-cell">Added</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredItems.map((item) => {
                    const parentKey = getParentKey(item);
                    const isFirst = isFirstRowForParent.get(item.id) || false;
                    const agg = parentAggregates.get(parentKey);
                    const familyChildCount = agg?.items.length || 1;
                    const familyBalance = agg ? agg.items.reduce((sum, row) => sum + netDue(row), 0) : 0;
                    const familyPaid = agg?.totalPaid || 0;

                    return (
                      <TableRow key={item.id}>
                        <TableCell>
                          <div className="font-medium">
                            {item.registration_type === EXTRA_ACTIVITY_TYPE
                              ? formatExtraActivityCollectionLabel(item.child_name, item.camp_type)
                              : item.child_name}
                          </div>
                          {item.registration_type !== EXTRA_ACTIVITY_TYPE && (
                            <div className="text-xs text-muted-foreground">{item.camp_type}</div>
                          )}
                          {(item as any).location && (item as any).location !== 'Kurura Gate F' && (
                            <div className="text-xs text-muted-foreground">{displayLocation((item as any).location)}</div>
                          )}
                        </TableCell>
                        <TableCell className="hidden sm:table-cell">{item.parent_name}</TableCell>
                        <TableCell>
                          <div className="text-sm">{item.phone}</div>
                          <div className="text-xs text-muted-foreground">{item.email}</div>
                        </TableCell>
                        <TableCell>
                          <div className="font-medium">KES {netDue(item).toLocaleString()}</div>
                          {item.status === 'pending' && balanceFor(item)?.verified && (balanceFor(item)?.covered || 0) > 0 && (
                            <Badge variant="secondary" className="text-xs mt-1">{netDue(item) === 0 ? 'Covered by family funds' : 'Family funds applied'} · KES {balanceFor(item)?.covered.toLocaleString()}</Badge>
                          )}
                          {item.status === 'pending' && !balanceFor(item)?.verified && (
                            <div className="text-xs text-muted-foreground">{ledger.isFetching ? 'Checking family balance…' : 'Family balance needs review'}</div>
                          )}
                          {(balanceFor(item)?.availableCredit || 0) > 0 && isFirst && (
                            <div className="text-xs text-primary">Remaining family credit: KES {balanceFor(item)?.availableCredit.toLocaleString()}</div>
                          )}
                          {item.invoice_number && (
                            <div className="text-xs text-muted-foreground mt-1">Invoice {item.invoice_number}</div>
                          )}
                          {item.amount_paid > 0 && (
                            <Badge variant="outline" className="text-xs mt-1 bg-amber-50 text-amber-700 border-amber-200">
                              Partial — KES {item.amount_paid.toLocaleString()} paid
                            </Badge>
                          )}
                          {item.status === 'pending' && familyChildCount > 1 && isFirst && (
                            <div className="text-xs font-medium text-red-600 mt-1">
                              Family total: KES {familyBalance.toLocaleString()} ({familyChildCount} children)
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-1">
                            <Badge
                              variant={
                                item.status === 'completed' ? 'default' :
                                item.status === 'in_progress' ? 'secondary' :
                                'outline'
                              }
                              className="text-xs w-fit"
                            >
                              {item.status}
                            </Badge>
                            {item.invoice_sent && (
                              <Badge variant="outline" className="text-xs w-fit bg-blue-50 text-blue-700 border-blue-200">
                                <Receipt className="h-3 w-3 mr-1" />
                                Invoice Sent
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="hidden md:table-cell text-xs text-muted-foreground">
                          {formatDistanceToNow(new Date(item.created_at), { addSuffix: true })}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex gap-1 justify-end flex-wrap">
                            {/* Per-row personal invoice PDF */}
                            <Button
                              size="sm"
                              variant="ghost"
                              title="Download personal invoice PDF for this child"
                              onClick={() => requestAction(item, 'pdf')}
                            >
                              <Download className="h-3 w-3 sm:mr-1" />
                              <span className="hidden sm:inline">PDF</span>
                            </Button>
                            {/* Family invoice PDF — only on first row per parent when 2+ children */}
                            {isFirst && familyChildCount > 1 && (
                              <Button
                                size="sm"
                                variant="ghost"
                                title={`Download consolidated family invoice (${familyChildCount} children)`}
                                onClick={() => requestAction(item, 'family-pdf')}
                              >
                                <Download className="h-3 w-3 sm:mr-1" />
                                <span className="hidden sm:inline">Family PDF</span>
                              </Button>
                            )}
                            {item.status === 'pending' && (
                              <>
                                {/* Family Invoice button — only on first row per parent, only if no invoice sent yet */}
                                {isFirst && !parentHasInvoiceSent(parentKey) && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    title="Review and send invoice"
                                    onClick={() => requestAction(item, 'invoice')}
                                  >
                                    <Send className="h-3 w-3 mr-1" />
                                    <span className="hidden sm:inline">
                                      {familyChildCount > 1 ? 'Family Invoice' : 'Invoice'}
                                    </span>
                                  </Button>
                                )}
                                {/* Family Payment button — only on first row per parent */}
                                {isFirst && (
                                  <Button
                                    size="sm"
                                    aria-label={familyBalance <= 0 && canCollect(agg?.items || [item]) ? 'Covered by Credit' : 'Record Payment'}
                                    title={familyBalance <= 0 && canCollect(agg?.items || [item]) ? 'Covered by family prepayment — no collection needed' : 'Review and record payment'}
                                    onClick={() => requestAction(item, 'payment')}
                                  >
                                    <DollarSign className="h-3 w-3 mr-1" />
                                    <span className="hidden sm:inline">
                                      {familyBalance <= 0 && canCollect(agg?.items || [item]) ? 'Covered by Credit' : familyPaid > 0 ? `Partial — KES ${familyPaid.toLocaleString()}` : 'Record Payment'}
                                    </span>
                                  </Button>
                                )}
                              </>
                            )}
                            {item.status === 'in_progress' && (
                              <Button size="sm" variant="outline" onClick={() => handleMarkComplete(item)}>
                                <CheckCircle className="h-3 w-3 mr-1" />
                                Complete
                              </Button>
                            )}
                            {item.status === 'completed' && (
                              <span className="text-xs text-muted-foreground self-center">Done</span>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!review} onOpenChange={open => { if (!open) setReview(null); }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><AlertTriangle className="h-5 w-5 text-primary shrink-0" />
              {review?.reason === 'covered' ? 'Covered by family funds' : 'Review before proceeding'}
            </DialogTitle>
            <DialogDescription>
              {review?.reason === 'contact-review'
                ? 'The contacts may be company placeholders, shared by unrelated families, or incomplete. Confirm the recipient and children before downloading or sending.'
                : review?.reason === 'covered'
                  ? 'Verified family funds cover this balance. No payment should be collected and no new invoice is needed.'
                  : review?.reason === 'credit-adjusted'
                    ? 'Family funds have reduced this balance. Send the client statement instead of creating a duplicate invoice for the original charge.'
                    : 'The family balance could not be verified. Correct the parent details or refresh the balance before collecting payment or sending a new invoice.'}
            </DialogDescription>
          </DialogHeader>
          {review && <div className="space-y-2 text-sm min-w-0">
            <p className="font-medium break-words">{review.item.parent_name} — {review.item.child_name}</p>
            <p className="break-all">Email: {review.item.email || 'Not provided'}</p>
            <p>Phone: {review.item.phone || 'Not provided'}</p>
            <p>Booking: {review.item.registration_id || review.item.invoice_number || 'Standalone activity'}</p>
            <p className="font-medium">{balancesReady && balanceFor(review.item)?.verified ? 'Verified balance' : 'Unverified amount (prepayment not applied)'}: KES {netDue(review.item).toLocaleString()}</p>
            {review.reason === 'contact-review' && <p className="text-muted-foreground">Only this booking is included when family ownership is unverified. Downloading does not send an email; proceeding to an invoice opens the recipient review before sending.</p>}
            {review.reason === 'verification-required' && <p className="text-muted-foreground">Payment verification cannot be overridden because existing prepayment may already cover the charge.</p>}
          </div>}
          <DialogFooter className="flex-wrap gap-2">
            <Button variant="outline" onClick={() => setReview(null)}>Cancel</Button>
            {review?.item.registration_id && <Button variant="outline" disabled={openingParent} onClick={editReviewParent}><Pencil className="h-4 w-4 mr-2" />{openingParent ? 'Opening…' : 'Update Parent Details'}</Button>}
            {review?.reason === 'verification-required' && <Button onClick={() => { setReview(null); void loadItems(); }}>Refresh Balance</Button>}
            {review?.reason === 'contact-review' && <Button onClick={() => {
              if (!review) return;
              const current = items.find(row => row.id === review.item.id);
              const action = review.action;
              setReview(null);
              if (!current) { toast.info('This record changed. Refresh and review it again.'); return; }
              const rows = action === 'pdf' ? [current] : parentAggregates.get(getParentKey(current))?.items || [current];
              const reason = collectionActionReview(action, balancesReady, rows.map(balanceFor));
              if (reason !== 'ready' && reason !== 'contact-review') { requestAction(current, action); return; }
              void executeAction(current, action, true);
            }}>{review.action === 'invoice' ? 'Review Invoice Anyway' : 'Download Anyway'}</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editingParent} onOpenChange={open => { if (!open) setEditingParent(null); }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Parent Details</DialogTitle><DialogDescription>Correct the parent contacts and linked accounts records.</DialogDescription></DialogHeader>
          {editingParent && <ParentDetailsEditor registration={editingParent} disabled={false} onUpdated={updated => {
            setEditingParent(updated);
            setApprovedContacts('');
            void loadItems();
          }} />}
        </DialogContent>
      </Dialog>

      {/* Family Action Dialog */}
      <Dialog open={!!actionDialog} onOpenChange={open => { if (!open && !processing) closeDialog(); }}>
        <DialogContent className="max-h-[85vh] flex flex-col overflow-x-auto">
          <DialogHeader>
            <DialogTitle>
              {actionDialog === 'invoice' ? 'Send Family Invoice' : 'Record Family Payment'}
            </DialogTitle>
          </DialogHeader>
          {selectedParentKey && selectedFamilyItems.length > 0 && (
            <div className="space-y-4 flex-1 overflow-y-auto pr-1">
              <div className="bg-muted/50 rounded-lg p-3 space-y-1">
                <div className="font-medium">{selectedFamilyItems[0].parent_name}</div>
                <div className="text-sm text-muted-foreground">{selectedFamilyItems[0].email}</div>
                <div className="text-sm text-muted-foreground">{selectedFamilyItems[0].phone}</div>
              </div>

              {approvedContacts && <p role="alert" className="text-sm text-destructive">Contacts and prepayment are unverified. Confirm this recipient and every child below before sending. The amount shown is not a verified family balance.</p>}
              {/* Children breakdown */}
              <div className="space-y-2">
                <Label className="text-sm font-medium">Children</Label>
                {selectedFamilyItems.map(item => (
                  <div key={item.id} className="flex justify-between items-center bg-muted/30 rounded px-3 py-2 text-sm">
                    <div>
                      <span className="font-medium">
                        {item.registration_type === EXTRA_ACTIVITY_TYPE
                          ? formatExtraActivityCollectionLabel(item.child_name, item.camp_type)
                          : item.child_name}
                      </span>
                      <span className="text-muted-foreground ml-2">
                        ({item.registration_type === EXTRA_ACTIVITY_TYPE ? item.invoice_number || 'Activity invoice' : item.camp_type})
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="font-medium">KES {netDue(item).toLocaleString()}</span>
                      {(balanceFor(item)?.covered || 0) > 0 && <div className="text-xs text-primary">KES {balanceFor(item)?.covered.toLocaleString()} covered by family funds</div>}
                      {item.amount_paid > 0 && (
                        <div className="text-xs text-amber-600">KES {item.amount_paid.toLocaleString()} already paid</div>
                      )}
                    </div>
                  </div>
                ))}
                <div className="flex justify-between items-center font-bold pt-2 border-t">
                  <span>Total Due</span>
                  <span>KES {selectedFamilyBalance.toLocaleString()}</span>
                </div>
              </div>

              {/* Payment amount input (only for payment dialog) */}
              {actionDialog === 'payment' && (
                <div>
                  <Label>Payment Amount (KES)</Label>
                  <Input
                    type="number"
                    value={paymentAmount}
                    onChange={(e) => setPaymentAmount(e.target.value)}
                    placeholder="Enter amount received"
                    min={0}
                    max={selectedFamilyBalance}
                  />
                  {parseFloat(paymentAmount) > 0 && parseFloat(paymentAmount) < selectedFamilyBalance && (
                    <p className="text-xs text-amber-600 mt-1">
                      Partial payment — KES {(selectedFamilyBalance - parseFloat(paymentAmount)).toLocaleString()} will remain outstanding
                    </p>
                  )}
                </div>
              )}

              <div>
                <Label>Notes</Label>
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={actionDialog === 'invoice' ? 'Invoice reference or notes...' : 'Payment method, reference...'}
                  rows={3}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={processing} onClick={closeDialog}>Cancel</Button>
            <Button disabled={processing} onClick={actionDialog === 'invoice' ? handleSendFamilyInvoice : handleRecordPayment}>
              {actionDialog === 'invoice'
                ? `Send Invoice (${selectedFamilyItems.length} ${selectedFamilyItems.length === 1 ? 'child' : 'children'})`
                : 'Record Payment'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
