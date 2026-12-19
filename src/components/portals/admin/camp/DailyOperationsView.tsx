import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Search, CheckCircle, XCircle, Clock, QrCode, UserPlus, DollarSign, RefreshCw, CameraOff } from 'lucide-react';
import { campRegistrationService } from '@/services/campRegistrationService';
import { attendanceService } from '@/services/attendanceService';
import { mergeAttendanceRead } from '@/utils/attendanceReadMerge';
import { accountsActionService } from '@/services/accountsActionService';
import { qrCodeService } from '@/services/qrCodeService';
import { supabase } from '@/integrations/supabase/client';
import { CampRegistration } from '@/types/campRegistration';
import { toast } from 'sonner';
import { useSupabaseAuth } from '@/hooks/useSupabaseAuth';
import { QRScannerDialog } from '@/components/attendance/QRScannerDialog';
import { QRCheckInPaymentDialog, type QRCheckInResult } from '@/components/attendance/QRCheckInPaymentDialog';
import { QuickGroundRegistration } from './QuickGroundRegistration';
import { promptForPaymentMethod } from '@/utils/promptPaymentMethod';
import { useCheckInCooldown } from '@/hooks/useCheckInCooldown';
import { useRegistrationLoadProgress } from '@/hooks/useRegistrationLoadProgress';
import { RegistrationLoadStatus } from './RegistrationLoadStatus';
import { AllergyCell, MediaConsentCell, isPhotoOptedOut } from './HealthConsentCells';
import { ExtraActivitiesDialog, ExtraActivityTarget } from '../../shared/ExtraActivitiesDialog';
import { useFamilyLedger } from '@/hooks/useFamilyLedger';
import { filterLoadedRegistrations } from '@/utils/registrationSearch';
import { verifiedFamilyStatement } from '@/utils/familyCredit';
import { RECENT_BOOKING_MONTHS, localDay, recentBookingsStart } from '@/utils/registrationWindow';

const CAMP_TYPES = [
  { value: 'all', label: 'All Camps' },
  { value: 'easter', label: 'Easter' },
  { value: 'summer', label: 'Summer' },
  { value: 'end-year', label: 'End Year' },
  { value: 'little-forest', label: 'Little Forest' },
  { value: 'homeschooling', label: 'Homeschool' },
  { value: 'weekend-tamasha', label: 'Weekend Tamasha' },
  { value: 'mid-term-feb-march', label: 'Mid-Term Feb/March' },
  { value: 'mid-term-may-june', label: 'Mid-Term May/June' },
  { value: 'mid-term-october', label: 'Mid-Term October' },
];

export const DailyOperationsView: React.FC = () => {
  const { user } = useSupabaseAuth();
  // The booking list comes first: family credit starts once rows are on screen and
  // then relies on check-ins, payments and live changes, with a slow safety refresh.
  const [listShown, setListShown] = useState(false);
  const ledger = useFamilyLedger(1500, { enabled: listShown, refetchInterval: 300_000 });
  const [includeOlder, setIncludeOlder] = useState(false);
  // Today's attendance must be known before a child can be checked in (no double check-ins).
  const [attendanceReady, setAttendanceReady] = useState(false);
  // Bookings brought in by an all-records search or a QR scan stay listed across refreshes.
  const extraRows = useRef(new Map<string, CampRegistration>());
  const busyRows = useRef(new Set<string>());
  const attendanceWrites = useRef(new Map<string, number>());
  const searchSequence = useRef(0);
  const [searchTerm, setSearchTerm] = useState('');
  const [campTypeFilter, setCampTypeFilter] = useState<string>('all');
  const [mediaFilter, setMediaFilter] = useState<'all' | 'optout' | 'consent'>('all');
  const [registrations, setRegistrations] = useState<CampRegistration[]>([]);
  const [loading, setLoading] = useState(false);
  const { progress, begin } = useRegistrationLoadProgress();
  const [attendanceStatus, setAttendanceStatus] = useState<Record<string, any>>({});
  const [scannerOpen, setScannerOpen] = useState(false);
  const [qrResult, setQRResult] = useState<QRCheckInResult | null>(null);
  const [activityTarget, setActivityTarget] = useState<ExtraActivityTarget | null>(null);
  const [groundRegOpen, setGroundRegOpen] = useState(false);
  const [confirmCheckoutOpen, setConfirmCheckoutOpen] = useState(false);
  const [recentCheckIns, setRecentCheckIns] = useCheckInCooldown(4000);
  const [confirmReady, setConfirmReady] = useState(false);
  const CHECKIN_COOLDOWN_MS = 4000;
  const CONFIRM_DELAY_MS = 100;
  const [pendingCheckout, setPendingCheckout] = useState<{ attendanceId: string; childName: string; registrationId: string } | null>(null);

  /** Today's attendance, earliest check-in per child; optionally only for some bookings. */
  const loadTodaysAttendance = async (registrationIds?: string[]) => {
    const today = localDay();
    const byKey: Record<string, any> = {};
    const groups = registrationIds
      ? Array.from({ length: Math.ceil(registrationIds.length / 100) }, (_, i) => registrationIds.slice(i * 100, i * 100 + 100))
      : [undefined];
    for (const ids of groups) {
      for (let from = 0; ; from += 1000) {
        let query = supabase
          .from('camp_attendance')
          .select('*')
          .eq('attendance_date', today);
        if (ids) query = query.in('registration_id', ids);
        const { data, error } = await query
          .order('check_in_time', { ascending: true })
          .range(from, from + 999);
        if (error) throw error;
        for (const row of data || []) {
          const k = `${row.registration_id}-${row.child_name}`;
          if (!byKey[k]) byKey[k] = row; // earliest check-in wins, matching previous behaviour
        }
        if (!data || data.length < 1000) break;
      }
    }
    return byKey;
  };

  const loadTodaysRegistrations = async () => {
    const request = begin();
    const withExtras = (rows: CampRegistration[]) => {
      const active = rows.filter(r => r.status === 'active');
      const ids = new Set(active.map(r => r.id));
      return [...active, ...Array.from(extraRows.current.values()).filter(r => !ids.has(r.id))];
    };
    try {
      const filters: any = {};
      if (campTypeFilter !== 'all') filters.campType = campTypeFilter;
      if (!includeOlder) filters.startDate = recentBookingsStart(localDay());

      // Attendance is one small request for today, so it runs alongside the list.
      const versionsAtRead = new Map(attendanceWrites.current);
      const attendance = loadTodaysAttendance().then(byKey => {
        if (!request.isCurrent()) return byKey;
        // Saves still in progress keep their own row state.
        setAttendanceStatus(prev => mergeAttendanceRead(byKey, prev, versionsAtRead, attendanceWrites.current));
        setAttendanceReady(true);
        return byKey;
      });
      attendance.catch(() => undefined);

      // Rows from the last complete load show at once; the refresh replaces them.
      const shown = campRegistrationService.getLoadedRegistrations(filters);
      if (shown?.length) {
        setRegistrations(withExtras(shown));
        setListShown(true);
        setLoading(false);
      } else {
        setLoading(true);
      }

      const allRegs = await campRegistrationService.getAllRegistrations(filters, {
        onBatch: (soFar) => {
          if (!request.isCurrent()) return;
          request.update(soFar.length);
          if (shown?.length) return;
          setRegistrations(withExtras(soFar));
          setListShown(true);
          setLoading(false);
        },
      });
      if (!request.isCurrent()) return;
      setRegistrations(withExtras(allRegs));
      setListShown(true);
      await attendance;
      if (!request.isCurrent()) return;
      request.complete(allRegs.length);
    } catch (error) {
      if (!request.isCurrent()) return;
      request.fail();
      console.error('Error loading registrations:', error);
      toast.error('Failed to load registrations');
    } finally {
      if (request.isCurrent()) setLoading(false);
    }
  };

  useEffect(() => {
    loadTodaysRegistrations();
  }, [campTypeFilter, includeOlder]);

  useEffect(() => {
    if (!confirmCheckoutOpen) {
      setConfirmReady(false);
      return;
    }

    setConfirmReady(false);
    const timer = window.setTimeout(() => setConfirmReady(true), CONFIRM_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [confirmCheckoutOpen]);

  // Real-time subscription to sync payment status changes from Accounts Portal
  useEffect(() => {
    const channel = supabase
      .channel('camp-registrations-payment-sync')
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'camp_registrations'
        },
        (payload) => {
          // Update local state when payment status changes
          const updated = payload.new as any;
          setRegistrations(prev => prev.map(r => 
            r.id === updated.id ? { ...r, payment_status: updated.payment_status } : r
          ));
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const queueUnpaidCollection = (reg: CampRegistration, childName: string) => {
    if (reg.payment_status === 'paid') return;
    void accountsActionService.createUnpaidCheckInItem(
      reg.id!, childName, reg.parent_name, reg.email, reg.phone, reg.total_amount, 0, reg.camp_type
    ).then(() => {
      toast.info(`Invoice request sent to accounts for ${childName}`);
    }).catch(actionError => {
      console.error('Failed to create pending collection item:', actionError);
      toast.warning(`${childName} checked in, but pending collection item could not be created. Please notify accounts manually.`);
    }).finally(ledger.refreshSoon);
  };

  const handleCheckIn = async (reg: CampRegistration, childName: string) => {
    if (!user?.id) {
      toast.error('You must be logged in');
      return;
    }
    const key = `${reg.id}-${childName}`;
    if (busyRows.current.has(key)) return;
    busyRows.current.add(key);
    attendanceWrites.current.set(key, (attendanceWrites.current.get(key) || 0) + 1);
    const previous = attendanceStatus[key];
    try {
      setAttendanceStatus(prev => ({
        ...prev,
        [key]: { id: 'temp', check_in_time: new Date().toISOString(), check_out_time: null }
      }));
      const attendance = await attendanceService.checkIn(reg.id!, childName, user.id);
      setAttendanceStatus(prev => ({ ...prev, [key]: attendance }));
      setRecentCheckIns(prev => ({ ...prev, [key]: Date.now() }));
      toast.success(`${childName} checked in`);
      ledger.refreshSoon();
      queueUnpaidCollection(reg, childName);
    } catch (error) {
      console.error('Error checking in:', error);
      toast.error('Check-in failed');
      setAttendanceStatus(prev => ({ ...prev, [key]: previous }));
    } finally {
      attendanceWrites.current.set(key, (attendanceWrites.current.get(key) || 0) + 1);
      busyRows.current.delete(key);
    }
  };

  const handleCheckOut = async () => {
    if (!pendingCheckout) return;
    const { attendanceId, childName, registrationId } = pendingCheckout;
    const key = `${registrationId}-${childName}`;
    if (busyRows.current.has(key) || attendanceId === 'temp') return;
    busyRows.current.add(key);
    attendanceWrites.current.set(key, (attendanceWrites.current.get(key) || 0) + 1);
    const previous = attendanceStatus[key];
    try {
      setAttendanceStatus(prev => ({
        ...prev, [key]: { ...prev[key], check_out_time: new Date().toISOString() }
      }));
      const attendance = await attendanceService.checkOut(attendanceId);
      setAttendanceStatus(prev => ({ ...prev, [key]: attendance }));
      toast.success(`${childName} checked out`);
      ledger.refreshSoon();
    } catch (error) {
      console.error('Error checking out:', error);
      toast.error('Check-out failed');
      setAttendanceStatus(prev => ({ ...prev, [key]: previous }));
    } finally {
      attendanceWrites.current.set(key, (attendanceWrites.current.get(key) || 0) + 1);
      busyRows.current.delete(key);
      setPendingCheckout(null);
      setConfirmCheckoutOpen(false);
    }
  };

  const promptCheckOut = (attendanceId: string, childName: string, registrationId: string) => {
    setPendingCheckout({ attendanceId, childName, registrationId });
    setConfirmCheckoutOpen(true);
  };

  const handleQuickPaymentUpdate = async (regId: string, newStatus: 'paid' | 'partial' | 'unpaid') => {
    let method: 'mpesa' | 'card' | 'cash_ground' | 'bank_transfer' | undefined;
    if (newStatus === 'paid') {
      const picked = promptForPaymentMethod();
      if (!picked) return; // cancelled or invalid
      method = picked;
    }

    try {
      await campRegistrationService.updatePaymentStatus(regId, newStatus, method);
      
      // If marked as paid, auto-complete any pending accounts action items
      if (newStatus === 'paid' && user?.id) {
        const completedCount = await accountsActionService.markCompletedByRegistration(
          regId, 
          user.id, 
          'Payment confirmed by admin'
        );
        if (completedCount > 0) {
          toast.success(`Payment updated & ${completedCount} accounts item(s) resolved`);
        } else {
          toast.success('Payment status updated');
        }
      } else {
        toast.success('Payment status updated');
      }
      
      // Update local state
      setRegistrations(prev => prev.map(r => 
        r.id === regId ? { ...r, payment_status: newStatus, ...(method ? { payment_method: method } : {}) } : r
      ));
      ledger.refreshSoon();
    } catch (error) {
      console.error('Error updating payment:', error);
      toast.error('Failed to update payment');
    }
  };

  const handleSearch = async () => {
    if (!searchTerm.trim()) return;
    const sequence = ++searchSequence.current;
    try {
      const results = (await campRegistrationService.searchRegistrations(searchTerm)).filter(r => r.status === 'active');
      // Older bookings are not in the loaded list, so read their status for today before showing them.
      const loadedIds = new Set(registrations.map(reg => reg.id));
      const added = results.filter(reg => reg.id && !loadedIds.has(reg.id));
      const addedStatus = added.length ? await loadTodaysAttendance(added.map(reg => reg.id!)) : {};
      if (sequence !== searchSequence.current) return;
      added.forEach(reg => extraRows.current.set(reg.id!, reg));
      setAttendanceStatus(prev => ({ ...addedStatus, ...prev }));
      // Keep the loaded list so clearing/changing text never starts another download.
      setRegistrations(prev => Array.from(new Map([...prev, ...results]
        .map(reg => [reg.id, reg])).values()));
    } catch (error) {
      if (sequence === searchSequence.current) toast.error('Search failed');
    }
  };

  const handleQRScan = async (qrCodeData: string) => {
    if (!user?.id) {
      toast.error('You must be logged in');
      return;
    }

    try {
      const parsed = qrCodeService.parseQRCodeData(qrCodeData);
      if (!parsed || parsed.type !== 'camp_registration') {
        toast.error('Invalid QR code');
        return;
      }

      const registration = await campRegistrationService.getRegistrationByQRCode(qrCodeData);
      if (!registration) {
        toast.error('Registration not found');
        return;
      }

      let checkedInCount = 0;
      for (const child of registration.children) {
        const key = `${registration.id}-${child.childName}`;
        if (busyRows.current.has(key)) continue;
        busyRows.current.add(key);
    attendanceWrites.current.set(key, (attendanceWrites.current.get(key) || 0) + 1);
        try {
          const hasCheckedIn = attendanceReady && registrations.some(reg => reg.id === registration.id)
            ? attendanceStatus[key]
            : await attendanceService.hasCheckedInToday(registration.id!, child.childName);
          if (!hasCheckedIn) {
            const attendance = await attendanceService.checkIn(registration.id!, child.childName, user.id);
            setAttendanceStatus(prev => ({ ...prev, [key]: attendance }));
            setRecentCheckIns(prev => ({ ...prev, [key]: Date.now() }));
            ledger.refreshSoon();
            queueUnpaidCollection(registration, child.childName);
            checkedInCount++;
          } else {
            setAttendanceStatus(prev => ({ ...prev, [key]: hasCheckedIn }));
          }
        } finally {
          attendanceWrites.current.set(key, (attendanceWrites.current.get(key) || 0) + 1);
      busyRows.current.delete(key);
        }
      }
      if (registration.id && !registrations.some(reg => reg.id === registration.id)) extraRows.current.set(registration.id, registration);
      setRegistrations(prev => prev.some(reg => reg.id === registration.id) ? prev : [...prev, registration]);
      setScannerOpen(false);
      setQRResult({ registration, message: checkedInCount > 0
        ? `Checked in ${checkedInCount} child(ren) from ${registration.registration_number}`
        : 'All children already checked in' });
      if (checkedInCount > 0) {
        toast.success(`Checked in ${checkedInCount} child(ren) from ${registration.registration_number}`);
      } else {
        toast.info('All children already checked in');
      }
    } catch (error) {
      console.error('QR scan error:', error);
      toast.error('Failed to process QR code');
      setScannerOpen(false);
    }
  };

  const handleGroundRegistrationComplete = () => {
    setGroundRegOpen(false);
    loadTodaysRegistrations();
  };

  const getPaymentBadgeVariant = (status: string) => {
    switch (status) {
      case 'paid': return 'default';
      case 'partial': return 'secondary';
      default: return 'destructive';
    }
  };

  // Flatten registrations to rows per child
  const childRows = useMemo(() => registrations.flatMap(reg =>
    reg.children.map(child => ({
      reg,
      child,
      key: `${reg.id}-${child.childName}`,
      attendance: attendanceStatus[`${reg.id}-${child.childName}`]
    }))
  ), [registrations, attendanceStatus]);

  const matchingIds = useMemo(() => new Set(filterLoadedRegistrations(registrations, searchTerm).map(reg => reg.id)), [registrations, searchTerm]);
  const familyStatements = useMemo(() => new Map(registrations.map(reg => [reg.id,
    ledger.data && !ledger.isError
      ? verifiedFamilyStatement({ ...reg, id: reg.id || '' }, ledger.data.source, ledger.data.statements)
      : undefined])), [registrations, ledger.data, ledger.isError]);

  // Media consent filter — stats above always use the full childRows list
  const visibleChildRows = childRows.filter(row => {
    if (!matchingIds.has(row.reg.id)) return false;
    if (mediaFilter === 'optout') return isPhotoOptedOut(row.reg.consent_given);
    if (mediaFilter === 'consent') return row.reg.consent_given === true;
    return true;
  });

  return (
    <div className="space-y-4">
      <RegistrationLoadStatus
        progress={progress}
        recentMonths={includeOlder ? undefined : RECENT_BOOKING_MONTHS}
        onLoadOlder={() => setIncludeOlder(true)}
      />
      {/* Header with actions */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <CardTitle className="text-lg">
              Daily Operations - {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}
            </CardTitle>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={loadTodaysRegistrations}>
                <RefreshCw className="h-4 w-4" />
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setScannerOpen(true)}>
                <QrCode className="h-4 w-4 mr-2" />
                Scan QR
              </Button>
              <Sheet open={groundRegOpen} onOpenChange={setGroundRegOpen}>
                <SheetTrigger asChild>
                  <Button size="sm">
                    <UserPlus className="h-4 w-4 mr-2" />
                    Quick Walk-in
                  </Button>
                </SheetTrigger>
                <SheetContent side="right" className="w-full sm:max-w-xl overflow-y-auto">
                  <SheetHeader>
                    <SheetTitle>Quick Walk-in Registration</SheetTitle>
                  </SheetHeader>
                  <QuickGroundRegistration onComplete={handleGroundRegistrationComplete} />
                </SheetContent>
              </Sheet>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1 flex gap-2">
              <Input
                aria-label="Search by name, registration #, or phone..."
                placeholder="Search by name, registration #, or phone..."
                value={searchTerm}
                onChange={(e) => { ++searchSequence.current; setSearchTerm(e.target.value); }}
                onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                className="flex-1"
              />
              <Button variant="outline" onClick={handleSearch} aria-label="Search all registrations">
                <Search className="h-4 w-4" />
              </Button>
            </div>
            <Select value={campTypeFilter} onValueChange={setCampTypeFilter}>
              <SelectTrigger className="w-full sm:w-[180px]">
                <SelectValue placeholder="Camp Type" />
              </SelectTrigger>
              <SelectContent>
                {CAMP_TYPES.map(camp => (
                  <SelectItem key={camp.value} value={camp.value}>{camp.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={mediaFilter} onValueChange={(v) => setMediaFilter(v as 'all' | 'optout' | 'consent')}>
              <SelectTrigger className="w-full sm:w-[180px]">
                <SelectValue placeholder="Media Consent" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Media Consents</SelectItem>
                <SelectItem value="optout">No Photos (Opted Out)</SelectItem>
                <SelectItem value="consent">Photo Consent Given</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Stats summary */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <Card className="p-3">
          <div className="text-2xl font-bold">{childRows.length}</div>
          <div className="text-xs text-muted-foreground">Total Children</div>
        </Card>
        <Card className="p-3">
          <div className="text-2xl font-bold text-green-600">
            {childRows.filter(r => r.attendance && !r.attendance.check_out_time).length}
          </div>
          <div className="text-xs text-muted-foreground">Present Now</div>
        </Card>
        <Card className="p-3">
          <div className="text-2xl font-bold text-blue-600">
            {childRows.filter(r => r.reg.payment_status === 'paid').length}
          </div>
          <div className="text-xs text-muted-foreground">Paid</div>
        </Card>
        <Card className="p-3">
          <div className="text-2xl font-bold text-orange-600">
            {childRows.filter(r => r.reg.payment_status !== 'paid').length}
          </div>
          <div className="text-xs text-muted-foreground">Unpaid/Partial</div>
        </Card>
        <Card className="p-3">
          <div className="flex items-center gap-2">
            <CameraOff className="h-4 w-4 text-destructive flex-shrink-0" />
            <div className="text-2xl font-bold text-destructive">
              {childRows.filter(r => isPhotoOptedOut(r.reg.consent_given)).length}
            </div>
          </div>
          <div className="text-xs text-muted-foreground">No Photos (opted out)</div>
        </Card>
      </div>

      {/* Main table */}
      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="text-center py-8 text-muted-foreground">Loading...</div>
          ) : childRows.length === 0 || matchingIds.size === 0 ? (
            <div className="text-center py-8 text-muted-foreground">No registrations found</div>
          ) : visibleChildRows.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">No children match the media consent filter</div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[100px]">Reg #</TableHead>
                    <TableHead>Child</TableHead>
                    <TableHead>Allergies</TableHead>
                    <TableHead>Media Consent</TableHead>
                    <TableHead className="hidden sm:table-cell">Parent</TableHead>
                    <TableHead className="hidden md:table-cell">Camp</TableHead>
                    <TableHead>Payment</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleChildRows.map(({ reg, child, key, attendance }) => {
                    const familyStatement = familyStatements.get(reg.id);
                    const availableCredit = Math.max(0, -(familyStatement?.balanceDue || 0));
                    const checkedIn = !!attendance;
                    const checkedOut = attendance?.check_out_time;
                    const lastCheckInAt = recentCheckIns[key] || 0;
                    const cooldownRemaining = Math.max(0, CHECKIN_COOLDOWN_MS - (Date.now() - lastCheckInAt));
                    const checkoutLocked = attendance?.id === 'temp' || cooldownRemaining > 0;

                    return (
                      <TableRow key={key} className={!checkedIn ? 'bg-muted/30' : ''}>
                        <TableCell className="font-mono text-xs">{reg.registration_number}</TableCell>
                        <TableCell>
                          <div className="font-medium">{child.childName}</div>
                          <div className="text-xs text-muted-foreground">{child.ageRange}</div>
                        </TableCell>
                        <TableCell><AllergyCell child={child} /></TableCell>
                        <TableCell><MediaConsentCell consent={reg.consent_given} /></TableCell>
                        <TableCell className="hidden sm:table-cell">
                          <div>{reg.parent_name}</div>
                          <div className="text-xs text-muted-foreground">{reg.phone}</div>
                        </TableCell>
                        <TableCell className="hidden md:table-cell">
                          <Badge variant="outline" className="text-xs">
                            {reg.camp_type}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Select
                            value={reg.payment_status}
                            onValueChange={(value) => handleQuickPaymentUpdate(reg.id!, value as any)}
                          >
                            <SelectTrigger className="h-7 w-[90px]">
                              <Badge variant={getPaymentBadgeVariant(reg.payment_status)} className="text-xs">
                                {reg.payment_status}
                              </Badge>
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="paid">Paid</SelectItem>
                              <SelectItem value="partial">Partial</SelectItem>
                              <SelectItem value="unpaid">Unpaid</SelectItem>
                            </SelectContent>
                          </Select>
                          <div className="mt-1">
                            {ledger.isFetching || ledger.isPending ? (
                              <span className="text-xs text-muted-foreground">Checking family credit…</span>
                            ) : !familyStatement ? (
                              <span className="text-xs text-muted-foreground">Family credit unavailable</span>
                            ) : availableCredit > 0 ? (
                              <Badge variant="secondary" className="text-xs whitespace-normal">Family prepaid · KES {availableCredit.toLocaleString()}</Badge>
                            ) : <span className="text-xs text-muted-foreground">No available family credit</span>}
                          </div>
                        </TableCell>
                        <TableCell>
                          {checkedOut ? (
                            <Badge variant="secondary" className="flex items-center gap-1 w-fit text-xs">
                              <CheckCircle className="h-3 w-3" /> Out
                            </Badge>
                          ) : checkedIn ? (
                            <Badge variant="default" className="flex items-center gap-1 w-fit text-xs">
                              <Clock className="h-3 w-3" /> In
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="flex items-center gap-1 w-fit text-xs">
                              <XCircle className="h-3 w-3" /> -
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            title="Add an extra activity (billed even without camp check-in)"
                            onClick={() => setActivityTarget({ kind: 'registration', registration: reg, childName: child.childName })}
                          >
                            + Activity
                          </Button>
                          {!checkedIn ? (
                            <Button
                              size="sm"
                              disabled={!attendanceReady}
                              title={attendanceReady ? undefined : "Checking today's attendance…"}
                              onClick={() => handleCheckIn(reg, child.childName)}
                            >
                              Check In
                            </Button>
                          ) : !checkedOut ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={checkoutLocked}
                              title={checkoutLocked ? `Just checked in — wait ${Math.ceil(cooldownRemaining / 1000)}s before checkout` : undefined}
                              onClick={() => promptCheckOut(attendance.id, child.childName, reg.id!)}
                            >
                              {checkoutLocked ? `Wait ${Math.ceil(cooldownRemaining / 1000)}s` : 'Check Out'}
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">Done</span>
                          )}
                          </div>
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

      <ExtraActivitiesDialog target={activityTarget} onClose={() => setActivityTarget(null)} />
      {qrResult && <QRCheckInPaymentDialog result={qrResult} onClose={() => setQRResult(null)} />}

      <QRScannerDialog
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanSuccess={handleQRScan}
      />

      <AlertDialog
        open={confirmCheckoutOpen}
        onOpenChange={(open) => {
          setConfirmCheckoutOpen(open);
          if (!open) setPendingCheckout(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm Check-Out</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to check out <strong>{pendingCheckout?.childName}</strong>? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel autoFocus>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={!confirmReady} onClick={handleCheckOut}>
              {confirmReady ? 'Check Out' : 'Please wait…'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
