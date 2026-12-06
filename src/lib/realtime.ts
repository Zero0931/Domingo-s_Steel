import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';

export type LiveState = 'connecting' | 'live' | 'offline';

const TABLE_KEYS: Record<string, string[]> = {
  stock_levels: ['stock'],
  stock_movements: ['movements'],
  orders: ['orders', 'order'],
  transfers: ['transfers'],
  products: ['products'],
};

/** Subscribes to DB changes and refreshes affected queries (batched). */
export function useRealtime(enabled: boolean): LiveState {
  const qc = useQueryClient();
  const [state, setState] = useState<LiveState>('connecting');
  const pending = useRef(new Set<string>());
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!enabled || !supabase) return;
    const client = supabase;
    const flush = () => {
      for (const k of pending.current) void qc.invalidateQueries({ queryKey: [k] });
      pending.current.clear();
      timer.current = undefined;
    };
    let channel = client.channel('ims-live');
    for (const table of Object.keys(TABLE_KEYS)) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => {
        for (const k of TABLE_KEYS[table]) pending.current.add(k);
        if (timer.current === undefined) timer.current = window.setTimeout(flush, 400);
      });
    }
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') setState('live');
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') setState('offline');
    });
    return () => {
      if (timer.current !== undefined) window.clearTimeout(timer.current);
      void client.removeChannel(channel);
    };
  }, [enabled, qc]);

  return state;
}

export function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}
