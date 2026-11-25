'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';
import { api } from '@/lib/api';
import { socketUrl } from '@/lib/config';

/** Fetches a single-use, 60-second socket ticket for every (re)connect attempt. Works across app./api. hosts. */
export async function fetchSocketAuth(): Promise<{ ticket?: string }> {
  try {
    const t = await api.post<{ ticket: string }>('/auth/socket-ticket');
    return { ticket: t.ticket };
  } catch {
    return {}; // not signed in: the server rejects the connection
  }
}

let socket: Socket | null = null;
function getSocket() {
  const url = socketUrl();
  if (!url) return null;
  if (!socket) {
    socket = io(url, {
      path: '/socket.io',
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnectionDelayMax: 30_000,
      auth: (cb) => { void fetchSocketAuth().then(cb); },
    });
  }
  return socket;
}

/** Invalidate the given queries whenever a realtime event arrives (live calendars, dashboards, messages). */
export function useRealtimeInvalidate(event: string, keys: readonly (readonly unknown[])[]) {
  const qc = useQueryClient();
  const serialized = JSON.stringify(keys);
  useEffect(() => {
    const s = getSocket();
    if (!s) return;
    const handler = () => (JSON.parse(serialized) as unknown[][]).forEach((k) => qc.invalidateQueries({ queryKey: k }));
    s.on(event, handler);
    return () => { s.off(event, handler); };
  }, [event, serialized, qc]);
}
