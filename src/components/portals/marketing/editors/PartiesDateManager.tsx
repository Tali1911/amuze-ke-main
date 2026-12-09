import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Lock, Unlock } from "lucide-react";
import { toast } from "sonner";
import { PartyLock, partiesLockService } from "@/services/partiesLockService";
import { PartiesPricing, partyMinutes, partyVenue } from "@/utils/partiesPricing";
import { parseLocalDate } from "@/utils/dateUtils";

interface Props {
  pricing: PartiesPricing;
}

const LOCKS_KEY = ["party-locks"];

/** Staff view of locked party slots: lock a venue for a time on a day, or release a lock, with a reason. */
export const PartiesDateManager: React.FC<Props> = ({ pricing }) => {
  const queryClient = useQueryClient();
  const { data: locks = [], isLoading, error } = useQuery({ queryKey: LOCKS_KEY, queryFn: () => partiesLockService.list() });
  const [venue, setVenue] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [releaseNotes, setReleaseNotes] = useState<Record<string, string>>({});
  const [showReleased, setShowReleased] = useState(false);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: LOCKS_KEY });
    queryClient.invalidateQueries({ queryKey: ["party-taken-slots"] });
  };

  const handleLock = async () => {
    const start = partyMinutes(startTime);
    const end = partyMinutes(endTime);
    if (!venue || !eventDate || note.trim().length < 3) {
      toast.error("Choose a venue and date, and give a reason for the lock");
      return;
    }
    if (start === null || end === null || start >= end) {
      toast.error("Enter a start time and a later end time");
      return;
    }
    setBusy(true);
    try {
      await partiesLockService.lock({ venue, eventDate, startTime, endTime, note });
      toast.success("Time locked");
      setEventDate("");
      setStartTime("");
      setEndTime("");
      setNote("");
      refresh();
    } catch (e) {
      toast.error((e instanceof Error ? e.message : "") || "Could not lock the time");
    } finally {
      setBusy(false);
    }
  };

  const handleRelease = async (lock: PartyLock) => {
    const reason = (releaseNotes[lock.id] || "").trim();
    if (reason.length < 3) {
      toast.error("Give a reason for releasing this time");
      return;
    }
    setBusy(true);
    try {
      await partiesLockService.release(lock, reason);
      toast.success("Time released");
      refresh();
    } catch (e) {
      toast.error((e instanceof Error ? e.message : "") || "Could not release the time");
    } finally {
      setBusy(false);
    }
  };

  const visible = locks.filter((lock) => showReleased || lock.status === "locked");
  const venueLabel = (key: string) => partyVenue(pricing, key)?.label || key;

  return (
    <div className="space-y-6">
      <div className="rounded-lg border p-4 space-y-3">
        <h3 className="text-lg font-semibold">Lock a party time</h3>
        <p className="text-sm text-muted-foreground">
          A locked time cannot be booked on the party form for that venue. Paid parties lock their time automatically; home
          parties are locked only here. Save a changed "most parties per day" before locking, as the saved value is the one checked.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="space-y-1">
            <Label>Venue</Label>
            <Select value={venue} onValueChange={setVenue}>
              <SelectTrigger aria-label="Venue to lock">
                <SelectValue placeholder="Select venue" />
              </SelectTrigger>
              <SelectContent>
                {pricing.venues.map((v) => (
                  <SelectItem key={v.key} value={v.key}>
                    {v.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="party-lock-date">Date</Label>
            <Input id="party-lock-date" type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="party-lock-start">From</Label>
            <Input id="party-lock-start" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="party-lock-end">To</Label>
            <Input id="party-lock-end" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="party-lock-note">Reason</Label>
            <Input id="party-lock-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Paid by M-Pesa" />
          </div>
        </div>
        <Button onClick={handleLock} disabled={busy} size="sm">
          <Lock className="h-4 w-4 mr-1" /> Lock time
        </Button>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-lg font-semibold">Locked party times</h3>
          <Button variant="ghost" size="sm" onClick={() => setShowReleased((v) => !v)}>
            {showReleased ? "Hide released" : "Show released"}
          </Button>
        </div>
        {isLoading && <p className="text-sm text-muted-foreground">Loading...</p>}
        {error && (
          <p className="text-sm text-destructive">
            Locked times could not be loaded. The Parties database update may not have been applied yet.
          </p>
        )}
        {!isLoading && !error && visible.length === 0 && <p className="text-sm text-muted-foreground">No locked times.</p>}
        {visible.map((lock) => (
          <div key={lock.id} className="rounded-lg border p-3 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{format(parseLocalDate(String(lock.event_date).slice(0, 10)), "EEE, d MMM yyyy")}</span>
              <span>
                {String(lock.start_time).slice(0, 5)} to {String(lock.end_time).slice(0, 5)}
              </span>
              <span className="text-muted-foreground">· {venueLabel(lock.venue)}</span>
              <Badge variant={lock.status === "locked" ? "default" : "secondary"}>{lock.status === "locked" ? "Locked" : "Released"}</Badge>
              <Badge variant="outline">{lock.source === "paid" ? "Paid booking" : "Locked by staff"}</Badge>
            </div>
            {lock.note && <p className="text-sm text-muted-foreground break-words">{lock.note}</p>}
            {lock.status === "locked" && (
              <div className="flex flex-col sm:flex-row gap-2">
                <Input
                  aria-label="Reason for release"
                  placeholder="Reason for release"
                  maxLength={300}
                  value={releaseNotes[lock.id] || ""}
                  onChange={(e) => setReleaseNotes({ ...releaseNotes, [lock.id]: e.target.value })}
                />
                <Button variant="outline" size="sm" disabled={busy} onClick={() => handleRelease(lock)}>
                  <Unlock className="h-4 w-4 mr-1" /> Release
                </Button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export default PartiesDateManager;
