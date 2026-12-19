import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useSupabaseAuth } from './useSupabaseAuth';
import { loadClientLedger } from '@/services/clientStatementService';

/** Defaults suit Accounts screens; the gate passes a later start and slower safety refresh. */
export const useFamilyLedger = (refreshDelay = 300, options: { enabled?: boolean; refetchInterval?: number } = {}) => {
  const { enabled = true, refetchInterval = 60_000 } = options;
  const { user } = useSupabaseAuth();
  const queryClient = useQueryClient();
  const userId = user?.id;
  const queryKey = ['family-ledger', user?.id];
  const query = useQuery({
    queryKey, queryFn: loadClientLedger, enabled: Boolean(user) && enabled,
    staleTime: 30_000, refetchOnWindowFocus: true, refetchInterval, retry: false,
  });
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const refreshSequence = useRef(0);
  const [refreshPending, setRefreshPending] = useState(false);
  // Local writes and realtime events share one refresh, including late billing fallbacks.
  const refreshSoon = useCallback(() => {
    if (!user?.id) return;
    clearTimeout(timer.current);
    const sequence = ++refreshSequence.current;
    setRefreshPending(true);
    timer.current = setTimeout(async () => {
      timer.current = undefined;
      try {
        await queryClient.invalidateQueries({ queryKey: ['family-ledger', user.id] });
      } finally {
        if (sequence === refreshSequence.current) setRefreshPending(false);
      }
    }, refreshDelay);
  }, [user?.id, queryClient, refreshDelay]);
  useEffect(() => {
    if (!userId) return;
    const sequenceRef = refreshSequence;
    const channel = supabase.channel(`family-ledger-${userId}`);
    ['camp_registrations', 'camp_attendance', 'payments', 'invoices', 'invoice_items', 'accounts_action_items'].forEach(table => {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, refreshSoon);
    });
    channel.subscribe();
    return () => {
      ++sequenceRef.current;
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = undefined;
        // A tab switch must not leave the shared credit cache looking fresh.
        void queryClient.invalidateQueries({ queryKey: ['family-ledger', userId], refetchType: 'none' });
      }
      void supabase.removeChannel(channel);
    };
  }, [userId, queryClient, refreshSoon]);
  return { ...query, refreshSoon, isFetching: query.isFetching || refreshPending };
};
