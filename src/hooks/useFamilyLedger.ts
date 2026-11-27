import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useSupabaseAuth } from './useSupabaseAuth';
import { loadClientLedger } from '@/services/clientStatementService';

export const useFamilyLedger = () => {
  const { user } = useSupabaseAuth();
  const queryClient = useQueryClient();
  const queryKey = ['family-ledger', user?.id];
  const query = useQuery({
    queryKey, queryFn: loadClientLedger, enabled: Boolean(user),
    staleTime: 30_000, refetchOnWindowFocus: true, refetchInterval: 60_000, retry: false,
  });
  useEffect(() => {
    if (!user) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void queryClient.invalidateQueries({ queryKey: ['family-ledger', user.id] }), 300);
    };
    const channel = supabase.channel(`family-ledger-${user.id}`);
    ['camp_registrations', 'camp_attendance', 'payments', 'invoices', 'invoice_items', 'accounts_action_items'].forEach(table => {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, refresh);
    });
    channel.subscribe();
    return () => { clearTimeout(timer); void supabase.removeChannel(channel); };
  }, [user, queryClient]);
  return query;
};