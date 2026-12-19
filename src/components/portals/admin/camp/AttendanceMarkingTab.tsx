import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { TAMASHA_CAMP_TYPE, tamashaDayLabel } from '@/utils/weekendTamasha';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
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
import { getChildBookedDates, isChildBookedOnDate } from '@/utils/registrationDate';
import { Search, CheckCircle, XCircle, Clock, QrCode, Calendar, Users, CalendarDays, Mail, Download, FileText, CameraOff } from 'lucide-react';
import { campRegistrationService } from '@/services/campRegistrationService';
import { attendanceService } from '@/services/attendanceService';
import { mergeAttendanceRead } from '@/utils/attendanceReadMerge';
import { qrCodeService } from '@/services/qrCodeService';
import { CampRegistration, CampChild } from '@/types/campRegistration';
import { toast } from 'sonner';
import { useSupabaseAuth } from '@/hooks/useSupabaseAuth';
import { QRScannerDialog } from '@/components/attendance/QRScannerDialog';
import { QRCheckInPaymentDialog, type QRCheckInResult } from '@/components/attendance/QRCheckInPaymentDialog';
import { format, parseISO } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import { displayLocation } from '@/lib/locationDisplay';
import { useCheckInCooldown } from '@/hooks/useCheckInCooldown';
import { useRegistrationLoadProgress } from '@/hooks/useRegistrationLoadProgress';
import { RegistrationLoadStatus } from './RegistrationLoadStatus';
import { RECENT_BOOKING_MONTHS, recentBookingsStart } from '@/utils/registrationWindow';
import { AllergyCell, MediaConsentCell, isPhotoOptedOut, mediaConsentLabel } from './HealthConsentCells';

/** Session shown on the register; Weekend Tamasha lists the activities booked for the day. */
const sessionText = (item: { registration: { camp_type?: string }; child: unknown; session: string }, date: string): string => {
  if (item.registration.camp_type === TAMASHA_CAMP_TYPE) return tamashaDayLabel(item.child as Parameters<typeof tamashaDayLabel>[0], date);
  return item.session === 'full' ? 'Full Day' : item.session === 'archery' ? 'Archery' : 'Half Day';
};

interface ExpectedChild {
  registration: CampRegistration;
  child: CampChild;
  session: string;
}

export const AttendanceMarkingTab: React.FC = () => {
  const { user } = useSupabaseAuth();
  const busyRows = useRef(new Set<string>());
  const attendanceWrites = useRef(new Map<string, number>());
  const [searchTerm, setSearchTerm] = useState('');
  const [campTypeFilter, setCampTypeFilter] = useState<string>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [mediaFilter, setMediaFilter] = useState<'all' | 'optout' | 'consent'>('all');
  const [registrations, setRegistrations] = useState<CampRegistration[]>([]);
  const [loading, setLoading] = useState(false);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [includeOlder, setIncludeOlder] = useState(false);
  // Bookings brought in by a QR scan stay listed across refreshes.
  const extraRows = useRef(new Map<string, CampRegistration>());
  const { progress, begin } = useRegistrationLoadProgress();
  const [attendanceStatus, setAttendanceStatus] = useState<Record<string, any>>({});
  const [scannerOpen, setScannerOpen] = useState(false);
  const [qrResult, setQRResult] = useState<QRCheckInResult | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [sendEmailNotifications, setSendEmailNotifications] = useState(false);
  const [confirmCheckoutOpen, setConfirmCheckoutOpen] = useState(false);
  const [pendingCheckout, setPendingCheckout] = useState<{ attendanceId: string; childName: string; registrationId: string } | null>(null);
  // Timestamp per row of last check-in — used to block accidental immediate
  // checkout (touch/tap click-through) right after a check-in.
  const [recentCheckIns, setRecentCheckIns] = useCheckInCooldown(4000);
  // Guards the AlertDialog action button from receiving a stray click that
  // "falls through" from the trigger during Radix's open animation.
  const [confirmReady, setConfirmReady] = useState(false);
  const CHECKIN_COOLDOWN_MS = 4000;
  const CONFIRM_DELAY_MS = 100;

  // Batch load attendance for all registrations on a date - eliminates N+1 queries.
  // Chunk the .in(...) lookup so that very large registration lists don't blow
  // URL/query limits or fail intermittently under concurrent staff usage.
  const loadAttendanceBatch = useCallback(async (regs: CampRegistration[], date: string) => {
    if (regs.length === 0) return {};

    const regIds = regs.map(r => r.id).filter(Boolean) as string[];
    const CHUNK = 200;
    const statusMap: Record<string, any> = {};

    for (let i = 0; i < regIds.length; i += CHUNK) {
      const slice = regIds.slice(i, i + CHUNK);
      const { data, error } = await supabase
        .from('camp_attendance')
        .select('*')
        .in('registration_id', slice)
        .eq('attendance_date', date);

      if (error) {
        console.error('Error batch loading attendance (chunk', i, '):', error);
        throw error;
      }

      for (const record of (data || [])) {
        const key = `${record.registration_id}-${record.child_name}-${date}`;
        statusMap[key] = record;
      }
    }
    for (const reg of regs) {
      for (const child of reg.children) {
        const key = `${reg.id}-${child.childName}-${date}`;
        if (!Object.prototype.hasOwnProperty.call(statusMap, key)) statusMap[key] = null;
      }
    }
    return statusMap;
  }, []);

  const loadRegistrations = useCallback(async () => {
    const request = begin();
    let attendanceComplete = false;
    const versionsAtRead = new Map(attendanceWrites.current);
    try {
      const filters: any = {};
      if (campTypeFilter !== 'all') filters.campType = campTypeFilter;
      // Recent bookings only, counted back from the day being marked.
      if (!includeOlder) filters.startDate = recentBookingsStart(selectedDate);
      const withExtras = (rows: CampRegistration[]) => {
        const active = rows.filter(r => r.status === 'active');
        const ids = new Set(active.map(r => r.id));
        return [...active, ...Array.from(extraRows.current.values()).filter(r => !ids.has(r.id))];
      };

      // Rows from the last complete load show at once; the refresh replaces them.
      const shown = campRegistrationService.getLoadedRegistrations(filters);
      if (shown?.length) {
        const rows = withExtras(shown);
        setRegistrations(rows);
        setLoading(false);
        loadAttendanceBatch(rows, selectedDate).then(status => {
          if (request.isCurrent() && !attendanceComplete) setAttendanceStatus(prev => mergeAttendanceRead(status, prev, versionsAtRead, attendanceWrites.current));
        }).catch(() => {});
      } else if (!initialLoaded) setLoading(true);

      // Retry once on transient failure (network/concurrent load spikes)
      let allRegs: CampRegistration[] = [];
      let lastErr: any = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          allRegs = await campRegistrationService.getAllRegistrations(filters, {
            onBatch: (soFar) => {
              if (!request.isCurrent()) return;
              request.update(soFar.length);
              if (shown?.length) return;
              const partial = withExtras(soFar);
              setRegistrations(partial);
              loadAttendanceBatch(partial, selectedDate).then(status => {
                if (request.isCurrent() && !attendanceComplete) setAttendanceStatus(prev => mergeAttendanceRead(status, prev, versionsAtRead, attendanceWrites.current));
              }).catch(() => {});
              setLoading(false);
            },
          });
          lastErr = null;
          break;
        } catch (e) {
          lastErr = e;
          await new Promise(r => setTimeout(r, 500));
        }
      }
      if (lastErr) throw lastErr;
      if (!request.isCurrent()) return;

      const activeRegs = withExtras(allRegs);
      setRegistrations(activeRegs);

      // Batch load attendance instead of N+1 queries
      const statusMap = await loadAttendanceBatch(activeRegs, selectedDate);
      if (!request.isCurrent()) return;
      attendanceComplete = true;
      setAttendanceStatus(prev => mergeAttendanceRead(statusMap, prev, versionsAtRead, attendanceWrites.current));
      request.complete(allRegs.length);
    } catch (error: any) {
      if (!request.isCurrent()) return;
      request.fail();
      console.error('Error loading registrations:', error);
      toast.error(
        error?.message
          ? `Failed to load registrations: ${error.message}`
          : 'Failed to load registrations. Please refresh the page.'
      );
    } finally {
      if (request.isCurrent()) {
        setLoading(false);
        setInitialLoaded(true);
      }
    }
  }, [campTypeFilter, selectedDate, includeOlder, initialLoaded, loadAttendanceBatch, begin]);

  useEffect(() => {
    loadRegistrations();
  }, [campTypeFilter, selectedDate, includeOlder]);

  useEffect(() => {
    if (!confirmCheckoutOpen) {
      setConfirmReady(false);
      return;
    }

    setConfirmReady(false);
    const timer = window.setTimeout(() => setConfirmReady(true), CONFIRM_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [confirmCheckoutOpen]);

  // Client-side filtering by child name, registration number, and location
  const filteredExpectedChildren = useMemo((): ExpectedChild[] => {
    const expected: ExpectedChild[] = [];

    for (const reg of registrations) {
      // Filter by location
      if (locationFilter !== 'all' && (reg.location || 'Kurura Gate F') !== locationFilter) continue;
      // Media consent filter (opted-out families surface first for staff awareness)
      if (mediaFilter === 'optout' && !isPhotoOptedOut(reg.consent_given)) continue;
      if (mediaFilter === 'consent' && reg.consent_given !== true) continue;

      for (const child of reg.children) {
        if (isChildBookedOnDate(child, selectedDate)) {
          const defaultSession = (reg.camp_type === 'little-forest' || (reg.location || '') === 'Ngong Sanctuary') ? 'half' : 'full';
          let session: string = defaultSession;
          if (child.selectedSessions && typeof child.selectedSessions === 'object' && !Array.isArray(child.selectedSessions)) {
            session = (child.selectedSessions as Record<string, 'half' | 'full'>)[selectedDate] || defaultSession;
          }
          if ((child as any).activityType === 'archery') session = 'archery';
          expected.push({ registration: reg, child, session });
        }
      }
    }

    // Apply search filter client-side for instant results
    if (!searchTerm.trim()) return expected;

    const term = searchTerm.toLowerCase();
    return expected.filter(item =>
      item.child.childName.toLowerCase().includes(term) ||
      item.registration.parent_name.toLowerCase().includes(term) ||
      item.registration.registration_number?.toLowerCase().includes(term)
    );
  }, [registrations, selectedDate, searchTerm, locationFilter, mediaFilter]);

  const paidExpected = filteredExpectedChildren.filter(e => e.registration.payment_status === 'paid');
  const unpaidExpected = filteredExpectedChildren.filter(e => e.registration.payment_status !== 'paid');

  // All expected (unfiltered) for stats
  const allExpected = useMemo((): ExpectedChild[] => {
    const expected: ExpectedChild[] = [];
    for (const reg of registrations) {
      for (const child of reg.children) {
        if (isChildBookedOnDate(child, selectedDate)) {
          const defaultSession = (reg.camp_type === 'little-forest' || (reg.location || '') === 'Ngong Sanctuary') ? 'half' : 'full';
          let session: string = defaultSession;
          if (child.selectedSessions && typeof child.selectedSessions === 'object' && !Array.isArray(child.selectedSessions)) {
            session = (child.selectedSessions as Record<string, 'half' | 'full'>)[selectedDate] || defaultSession;
          }
          if ((child as any).activityType === 'archery') session = 'archery';
          expected.push({ registration: reg, child, session });
        }
      }
    }
    return expected;
  }, [registrations, selectedDate]);

  const totalExpected = allExpected.length;
  const totalPresent = allExpected.filter(item => {
    const key = `${item.registration.id}-${item.child.childName}-${selectedDate}`;
    const attendance = attendanceStatus[key];
    return attendance && !attendance.check_out_time;
  }).length;
  const totalAbsent = allExpected.filter(item => {
    const key = `${item.registration.id}-${item.child.childName}-${selectedDate}`;
    return !attendanceStatus[key];
  }).length;
  const paidExpectedCount = allExpected.filter(e => e.registration.payment_status === 'paid').length;
  const unpaidExpectedCount = allExpected.filter(e => e.registration.payment_status !== 'paid').length;

  const handleCheckIn = async (registrationId: string, childName: string) => {
    if (!user?.id) {
      toast.error('You must be logged in');
      return;
    }
    const key = `${registrationId}-${childName}-${selectedDate}`;
    if (busyRows.current.has(key)) return;
    busyRows.current.add(key);
    attendanceWrites.current.set(key, (attendanceWrites.current.get(key) || 0) + 1);
    const previous = attendanceStatus[key];
    try {
      setAttendanceStatus(prev => ({
        ...prev,
        [key]: { id: 'temp', check_in_time: new Date().toISOString(), check_out_time: null }
      }));
      const attendance = await attendanceService.checkInForDate(registrationId, childName, user.id, selectedDate, undefined, sendEmailNotifications);
      setAttendanceStatus(prev => ({ ...prev, [key]: attendance }));
      setRecentCheckIns(prev => ({ ...prev, [key]: Date.now() }));
      let message = `${childName} checked in successfully for ${format(parseISO(selectedDate), 'MMM d, yyyy')}`;
      if (sendEmailNotifications) message += ' (notification sent)';
      toast.success(message);
    } catch (error) {
      console.error('Error checking in:', error);
      toast.error('Failed to check in');
      setAttendanceStatus(prev => ({ ...prev, [key]: previous }));
    } finally {
      attendanceWrites.current.set(key, (attendanceWrites.current.get(key) || 0) + 1);
      busyRows.current.delete(key);
    }
  };

  const handleCheckOut = async () => {
    if (!pendingCheckout) return;
    const { attendanceId, childName, registrationId } = pendingCheckout;
    const key = `${registrationId}-${childName}-${selectedDate}`;
    if (busyRows.current.has(key) || attendanceId === 'temp') return;
    busyRows.current.add(key);
    attendanceWrites.current.set(key, (attendanceWrites.current.get(key) || 0) + 1);
    const previous = attendanceStatus[key];
    try {
      setAttendanceStatus(prev => ({
        ...prev,
        [key]: { ...prev[key], check_out_time: new Date().toISOString() }
      }));
      const attendance = await attendanceService.checkOut(attendanceId, undefined, sendEmailNotifications, registrationId, childName);
      setAttendanceStatus(prev => ({ ...prev, [key]: attendance }));
      let message = `${childName} checked out successfully`;
      if (sendEmailNotifications) message += ' (notification sent)';
      toast.success(message);
    } catch (error) {
      console.error('Error checking out:', error);
      toast.error('Failed to check out');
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

  const handleQRScan = async (qrCodeData: string) => {
    if (!user?.id) {
      toast.error('You must be logged in');
      return;
    }
    try {
      const parsed = qrCodeService.parseQRCodeData(qrCodeData);
      if (!parsed || parsed.type !== 'camp_registration') {
        toast.error('Invalid QR code.');
        return;
      }
      const registration = await campRegistrationService.getRegistrationByQRCode(qrCodeData);
      if (!registration) {
        toast.error('Registration not found');
        return;
      }

      let checkedInCount = 0, alreadyCheckedInCount = 0, notExpectedCount = 0;
      for (const child of registration.children) {
        if (!isChildBookedOnDate(child, selectedDate)) { notExpectedCount++; continue; }
        const key = `${registration.id}-${child.childName}-${selectedDate}`;
        if (busyRows.current.has(key)) continue;
        busyRows.current.add(key);
    attendanceWrites.current.set(key, (attendanceWrites.current.get(key) || 0) + 1);
        try {
          const known = Object.prototype.hasOwnProperty.call(attendanceStatus, key);
          const hasCheckedIn = known ? attendanceStatus[key]
            : await attendanceService.hasCheckedInOnDate(registration.id!, child.childName, selectedDate);
          const attendance = hasCheckedIn || await attendanceService.checkInForDate(registration.id!, child.childName, user.id, selectedDate);
          setAttendanceStatus(prev => ({ ...prev, [key]: attendance }));
          if (!hasCheckedIn) {
            checkedInCount++;
            setRecentCheckIns(prev => ({ ...prev, [key]: Date.now() }));
          } else { alreadyCheckedInCount++; }
        } finally {
          attendanceWrites.current.set(key, (attendanceWrites.current.get(key) || 0) + 1);
      busyRows.current.delete(key);
        }
      }
      if (registration.id && !registrations.some(reg => reg.id === registration.id)) extraRows.current.set(registration.id, registration);
      setRegistrations(prev => prev.some(reg => reg.id === registration.id) ? prev : [...prev, registration]);
      setScannerOpen(false);
      setQRResult({ registration, message: [
        `${checkedInCount} checked in`,
        `${alreadyCheckedInCount} already checked in`,
        `${notExpectedCount} not booked for ${selectedDate}`,
      ].join(' · ') });

      if (checkedInCount > 0) {
        let message = `Checked in ${checkedInCount} child${checkedInCount !== 1 ? 'ren' : ''} from ${registration.registration_number}`;
        if (alreadyCheckedInCount > 0) message += ` (${alreadyCheckedInCount} already in)`;
        if (notExpectedCount > 0) message += ` (${notExpectedCount} not registered for today)`;
        toast.success(message);
      } else if (alreadyCheckedInCount > 0) {
        toast.info('All expected children are already checked in');
      } else if (notExpectedCount > 0) {
        toast.warning('No children from this registration are expected today');
      }
    } catch (error) {
      console.error('Error processing QR scan:', error);
      toast.error('Failed to process QR code');
      setScannerOpen(false);
    }
  };

  // --- Export functions ---
  const exportCSV = useCallback(() => {
    const items = filteredExpectedChildren;
    if (items.length === 0) {
      toast.error('No data to export');
      return;
    }
    const headers = ['Reg #', 'Camp Type', 'Parent Name', 'Phone', 'Child Name', 'Age', 'Session', 'Payment', 'Status', 'Check-In Time', 'Check-Out Time', 'Media Consent', 'Special Needs/Medical Info'];
    const rows = items.map(item => {
      const key = `${item.registration.id}-${item.child.childName}-${selectedDate}`;
      const att = attendanceStatus[key];
      const status = att?.check_out_time ? 'Checked Out' : att ? 'Present' : 'Not Arrived';
      return [
        item.registration.registration_number || '',
        item.registration.camp_type || '',
        item.registration.parent_name,
        item.registration.phone ? item.registration.phone.slice(0, 4) + '****' + item.registration.phone.slice(-2) : '-',
        item.child.childName,
        item.child.ageRange,
        sessionText(item, selectedDate),
        item.registration.payment_status,
        status,
        att?.check_in_time ? new Date(att.check_in_time).toLocaleTimeString() : '',
        att?.check_out_time ? new Date(att.check_out_time).toLocaleTimeString() : '',
        mediaConsentLabel(item.registration.consent_given),
        item.child.specialNeeds || ''
      ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(',');
    });

    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `attendance-${selectedDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('CSV downloaded');
  }, [filteredExpectedChildren, attendanceStatus, selectedDate]);

  const exportPDF = useCallback(async () => {
    const items = filteredExpectedChildren;
    if (items.length === 0) {
      toast.error('No data to export');
      return;
    }
    try {
      const { default: jsPDF } = await import('jspdf');
      const { default: autoTable } = await import('jspdf-autotable');

      const doc = new jsPDF({ orientation: 'landscape' });
      doc.setFontSize(16);
      doc.text(`Attendance - ${format(parseISO(selectedDate), 'EEEE, MMMM d, yyyy')}`, 14, 20);
      doc.setFontSize(10);
      doc.text(`Expected: ${totalExpected} | Present: ${totalPresent} | Absent: ${totalAbsent} | Paid: ${paidExpectedCount} | Unpaid: ${unpaidExpectedCount} | No Photos: ${items.filter(i => isPhotoOptedOut(i.registration.consent_given)).length}`, 14, 28);

      const tableData = items.map(item => {
        const key = `${item.registration.id}-${item.child.childName}-${selectedDate}`;
        const att = attendanceStatus[key];
        const status = att?.check_out_time ? 'Checked Out' : att ? 'Present' : 'Not Arrived';
        return [
          item.registration.registration_number || '',
          item.registration.camp_type || '',
          item.registration.parent_name,
          item.registration.phone ? item.registration.phone.slice(0, 4) + '****' + item.registration.phone.slice(-2) : '-',
          item.child.childName,
          item.child.ageRange,
          sessionText(item, selectedDate),
          item.registration.payment_status,
          status,
          att?.check_in_time ? new Date(att.check_in_time).toLocaleTimeString() : '',
          att?.check_out_time ? new Date(att.check_out_time).toLocaleTimeString() : '',
          mediaConsentLabel(item.registration.consent_given),
          item.child.specialNeeds || ''
        ];
      });

      autoTable(doc, {
        head: [['Reg #', 'Camp', 'Parent', 'Phone', 'Child', 'Age', 'Session', 'Payment', 'Status', 'In', 'Out', 'Media', 'Special Needs']],
        body: tableData,
        startY: 34,
        styles: { fontSize: 8 },
        headStyles: { fillColor: [34, 87, 55] },
      });

      doc.save(`attendance-${selectedDate}.pdf`);
      toast.success('PDF downloaded');
    } catch (error) {
      console.error('PDF export error:', error);
      toast.error('Failed to generate PDF');
    }
  }, [filteredExpectedChildren, attendanceStatus, selectedDate, totalExpected, totalPresent, totalAbsent, paidExpectedCount, unpaidExpectedCount]);

  const formatChildDates = (child: CampChild): string => {
    const dates = getChildBookedDates(child);
    if (dates.length === 0) return 'No dates selected';
    if (dates.length <= 3) return dates.map(d => format(parseISO(d), 'MMM d')).join(', ');
    return `${dates.length} days`;
  };

  const renderExpectedSection = (items: ExpectedChild[], title: string, isPaid: boolean) => {
    const presentCount = items.filter(item => {
      const key = `${item.registration.id}-${item.child.childName}-${selectedDate}`;
      return attendanceStatus[key] && !attendanceStatus[key].check_out_time;
    }).length;
    const optOutCount = items.filter(item => isPhotoOptedOut(item.registration.consent_given)).length;

    return (
      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            <span className="flex items-center gap-2">
              <Users className="h-5 w-5" />
              {title}
            </span>
            <div className="flex items-center gap-2">
              {!isPaid && (
                <Badge variant="outline" className="border-amber-500 text-amber-700" title="Check-in converts a quotation into an invoice">
                  Check-in raises invoice
                </Badge>
              )}
              <Badge variant="outline">{presentCount}/{items.length} Present</Badge>
              {optOutCount > 0 && (
                <Badge variant="destructive" className="gap-1" title="Families that opted out of photography/video">
                  <CameraOff className="h-3 w-3" />
                  {optOutCount} No Photos
                </Badge>
              )}
              <Badge variant={isPaid ? 'default' : 'secondary'}>{items.length} Expected</Badge>
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              No {title.toLowerCase()} for {format(parseISO(selectedDate), 'MMMM d, yyyy')}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Reg #</TableHead>
                  <TableHead>Parent</TableHead>
                  <TableHead>Child Name</TableHead>
                  <TableHead>Age</TableHead>
                  <TableHead>Allergies</TableHead>
                  <TableHead>Media Consent</TableHead>
                   <TableHead>Session</TableHead>
                   <TableHead>Location</TableHead>
                   <TableHead>Registered Dates</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Time</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item, idx) => {
                  const key = `${item.registration.id}-${item.child.childName}-${selectedDate}`;
                  const attendance = attendanceStatus[key];
                  const checkedIn = !!attendance;
                  const checkedOut = attendance?.check_out_time;
                  const lastCheckInAt = recentCheckIns[key] || 0;
                  const cooldownRemaining = Math.max(0, CHECKIN_COOLDOWN_MS - (Date.now() - lastCheckInAt));
                  const checkoutLocked = attendance?.id === 'temp' || cooldownRemaining > 0;

                  return (
                    <TableRow key={`${key}-${idx}`}>
                      <TableCell className="font-mono text-xs">{item.registration.registration_number}</TableCell>
                      <TableCell>
                        <div>
                          <div className="font-medium">{item.registration.parent_name}</div>
                          <div className="text-xs text-muted-foreground">{item.registration.phone ? item.registration.phone.slice(0, 4) + '****' + item.registration.phone.slice(-2) : '-'}</div>
                        </div>
                      </TableCell>
                      <TableCell className="font-medium">
                        <div>{item.child.childName}</div>
                        {(() => {
                          const siblings = (item.registration.children || []).filter(
                            c => c.childName !== item.child.childName
                          );
                          const otherToday = siblings.filter(c => isChildBookedOnDate(c, selectedDate));
                          const otherOtherDays = siblings.filter(c => !isChildBookedOnDate(c, selectedDate));
                          if (siblings.length === 0) return null;
                          const parts: string[] = [];
                          if (otherToday.length) parts.push(`${otherToday.length} sibling${otherToday.length > 1 ? 's' : ''} today`);
                          if (otherOtherDays.length) {
                            const names = otherOtherDays.map(c => c.childName).join(', ');
                            parts.push(`${otherOtherDays.length} on other date(s): ${names}`);
                          }
                          return (
                            <div className="text-[10px] text-muted-foreground mt-0.5" title={siblings.map(s => `${s.childName}: ${getChildBookedDates(s).join(', ')}`).join('\n')}>
                              {parts.join(' · ')}
                            </div>
                          );
                        })()}
                      </TableCell>
                      <TableCell>{item.child.ageRange}</TableCell>
                      <TableCell><AllergyCell child={item.child} /></TableCell>
                      <TableCell><MediaConsentCell consent={item.registration.consent_given} /></TableCell>
                      <TableCell>
                        <Badge variant={item.session === 'full' ? 'default' : 'outline'}>
                          {sessionText(item, selectedDate)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <span className="text-xs text-muted-foreground">{displayLocation(item.registration.location || 'Kurura Gate F')}</span>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1 text-xs">
                          <CalendarDays className="h-3 w-3 text-muted-foreground" />
                          <span title={getChildBookedDates(item.child).join(', ')}>
                            {formatChildDates(item.child)}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1">
                          {checkedOut ? (
                            <Badge variant="secondary" className="flex items-center gap-1 w-fit">
                              <CheckCircle className="h-3 w-3" /> Checked Out
                            </Badge>
                          ) : checkedIn ? (
                            <Badge variant="default" className="flex items-center gap-1 w-fit">
                              <Clock className="h-3 w-3" /> Present
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="flex items-center gap-1 w-fit">
                              <XCircle className="h-3 w-3" /> Not Arrived
                            </Badge>
                          )}
                          {item.registration.payment_status !== 'paid' && (
                            checkedIn ? (
                              <Badge className="bg-amber-500 hover:bg-amber-600 text-white w-fit text-[10px]" title="Attended unpaid — invoice raised">
                                INVOICE
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="w-fit text-[10px]" title="Registered but not paid — quotation">
                                QUOTE
                              </Badge>
                            )
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">
                        {attendance && (
                          <div className="space-y-1 text-xs">
                            <div>In: {new Date(attendance.check_in_time).toLocaleTimeString()}</div>
                            {attendance.check_out_time && (
                              <div>Out: {new Date(attendance.check_out_time).toLocaleTimeString()}</div>
                            )}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        {!checkedIn ? (
                          <Button
                            size="sm"
                            disabled={attendance === undefined}
                            title={attendance === undefined ? 'Checking attendance for this day…' : undefined}
                            onClick={() => handleCheckIn(item.registration.id!, item.child.childName)}
                          >
                            Check In
                          </Button>
                        ) : !checkedOut ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={checkoutLocked}
                            title={checkoutLocked ? `Just checked in — wait ${Math.ceil(cooldownRemaining / 1000)}s before checkout` : undefined}
                            onClick={() => promptCheckOut(attendance.id, item.child.childName, item.registration.id!)}
                          >
                            {checkoutLocked ? `Wait ${Math.ceil(cooldownRemaining / 1000)}s` : 'Check Out'}
                          </Button>
                        ) : (
                          <span className="text-sm text-muted-foreground">Completed</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    );
  };

  return (
    <div className="space-y-6">
      <RegistrationLoadStatus
        progress={progress}
        recentMonths={includeOlder ? undefined : RECENT_BOOKING_MONTHS}
        onLoadOlder={() => setIncludeOlder(true)}
      />
      {/* Header with stats */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <Card>
          <CardContent className="pt-6">
            <div className="text-3xl font-bold text-primary">{totalExpected}</div>
            <div className="text-sm text-muted-foreground">Expected Today</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="text-3xl font-bold text-green-600">{totalPresent}</div>
            <div className="text-sm text-muted-foreground">Present Now</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="text-3xl font-bold text-orange-600">{totalAbsent}</div>
            <div className="text-sm text-muted-foreground">Absent Today</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="text-3xl font-bold">{paidExpectedCount}</div>
            <div className="text-sm text-muted-foreground">Paid Expected</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="text-3xl font-bold text-destructive">{unpaidExpectedCount}</div>
            <div className="text-sm text-muted-foreground">Unpaid Expected</div>
          </CardContent>
        </Card>
      </div>

      {/* Controls */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            <span className="flex items-center gap-2">
              <Calendar className="h-5 w-5" />
              Attendance for {format(parseISO(selectedDate), 'EEEE, MMMM d, yyyy')}
            </span>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="sm" onClick={exportCSV} title="Download CSV">
                <Download className="h-4 w-4 mr-1" /> CSV
              </Button>
              <Button variant="outline" size="sm" onClick={exportPDF} title="Download PDF">
                <FileText className="h-4 w-4 mr-1" /> PDF
              </Button>
            </div>
          </CardTitle>
          <div className="flex flex-wrap gap-4 mt-4">
            <div className="flex items-center gap-2">
              <Input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-[180px]"
              />
              {selectedDate !== new Date().toISOString().split('T')[0] && (
                <Button variant="outline" size="sm" onClick={() => setSelectedDate(new Date().toISOString().split('T')[0])}>
                  Today
                </Button>
              )}
            </div>
            <div className="flex-1 flex gap-2">
              <Input
                placeholder="Search by child name, parent, or reg number..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
              <Button onClick={() => setScannerOpen(true)} variant="secondary" className="flex items-center gap-2">
                <QrCode className="h-4 w-4" />
                Scan QR
              </Button>
            </div>
            <Select value={campTypeFilter} onValueChange={setCampTypeFilter}>
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Camp Type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Camps</SelectItem>
                <SelectItem value="easter">Easter</SelectItem>
                <SelectItem value="summer">Summer</SelectItem>
                <SelectItem value="end-year">End Year</SelectItem>
                <SelectItem value="little-forest">Little Forest</SelectItem>
                <SelectItem value="homeschooling">Homeschool</SelectItem>
                <SelectItem value="weekend-tamasha">Weekend Tamasha</SelectItem>
              </SelectContent>
            </Select>
            <Select value={locationFilter} onValueChange={setLocationFilter}>
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Location" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Locations</SelectItem>
                <SelectItem value="Kurura Gate F">Karura Gate F</SelectItem>
                <SelectItem value="Ngong Sanctuary">Ngong Sanctuary</SelectItem>
              </SelectContent>
            </Select>
            <Select value={mediaFilter} onValueChange={(v) => setMediaFilter(v as 'all' | 'optout' | 'consent')}>
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Media Consent" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Media Consents</SelectItem>
                <SelectItem value="optout">No Photos (Opted Out)</SelectItem>
                <SelectItem value="consent">Photo Consent Given</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-3 mt-4 p-3 bg-muted/50 rounded-lg">
            <Mail className="h-4 w-4 text-muted-foreground" />
            <div className="flex items-center gap-2">
              <Switch id="email-notifications" checked={sendEmailNotifications} onCheckedChange={setSendEmailNotifications} />
              <Label htmlFor="email-notifications" className="text-sm cursor-pointer">
                Send email notifications to parents on check-in/check-out
              </Label>
            </div>
          </div>
        </CardHeader>
      </Card>

      <QRScannerDialog open={scannerOpen} onClose={() => setScannerOpen(false)} onScanSuccess={handleQRScan} />
      {qrResult && <QRCheckInPaymentDialog result={qrResult} onClose={() => setQRResult(null)} />}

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
            <AlertDialogAction
              disabled={!confirmReady}
              onClick={handleCheckOut}
            >
              {confirmReady ? 'Check Out' : 'Please wait…'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {loading ? (
        <div className="text-center py-8 text-muted-foreground">Loading attendance data...</div>
      ) : (
        <>
          {renderExpectedSection(paidExpected, 'Paid - Expected Children', true)}
          {renderExpectedSection(unpaidExpected, 'Unpaid - Expected Children', false)}
        </>
      )}
    </div>
  );
};
