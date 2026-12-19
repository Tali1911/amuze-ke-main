import { useEffect, useState } from 'react';

/** Expire the existing accidental-checkout guard even when no other row changes. */
export const useCheckInCooldown = (duration: number) => {
  const [recentCheckIns, setRecentCheckIns] = useState<Record<string, number>>({});
  useEffect(() => {
    const times = Object.values(recentCheckIns);
    if (!times.length) return;
    const timer = setTimeout(() => {
      const now = Date.now();
      setRecentCheckIns(prev => Object.fromEntries(
        Object.entries(prev).filter(([, at]) => now - at < duration)
      ));
    }, Math.max(0, Math.min(...times) + duration - Date.now()));
    return () => clearTimeout(timer);
  }, [recentCheckIns, duration]);
  return [recentCheckIns, setRecentCheckIns] as const;
};
