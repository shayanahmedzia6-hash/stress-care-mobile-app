/**
 * Lightweight Supabase Realtime (postgres_changes) without @supabase/supabase-js.
 * Watches model_releases publishes for in-app update prompts.
 */
import { loadSession } from '../lib/supabase';

type RealtimeHandler = (payload: {
  eventType: string;
  new?: Record<string, unknown> | null;
}) => void;

type SocketMsg = {
  topic?: string;
  event?: string;
  payload?: any;
  ref?: string;
};

export function subscribeModelReleasesPublished(
  onEvent: RealtimeHandler
): () => void {
  const url = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/$/, '');
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
  if (!url || !anonKey) {
    return () => {};
  }

  let closed = false;
  let ws: WebSocket | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let refCounter = 0;
  const channelTopic = 'realtime:model-releases-mobile';

  const cleanupSocket = () => {
    if (heartbeat) {
      clearInterval(heartbeat);
      heartbeat = null;
    }
    if (ws) {
      try {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        ws.close();
      } catch {
        // ignore
      }
      ws = null;
    }
  };

  const scheduleReconnect = () => {
    if (closed) return;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, 4000);
  };

  const send = (msg: SocketMsg) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify(msg));
  };

  const connect = async () => {
    if (closed) return;
    cleanupSocket();
    try {
      const session = await loadSession();
      const wsBase = url.replace(/^http/, 'ws');
      const wsUrl =
        `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(anonKey)}&vsn=1.0.0`;
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        const joinRef = String(++refCounter);
        send({
          topic: channelTopic,
          event: 'phx_join',
          payload: {
            config: {
              broadcast: { ack: false, self: false },
              presence: { key: '' },
              postgres_changes: [
                {
                  event: '*',
                  schema: 'public',
                  table: 'model_releases',
                },
              ],
            },
            access_token: session?.access_token || anonKey,
          },
          ref: joinRef,
          join_ref: joinRef,
        } as any);

        heartbeat = setInterval(() => {
          send({
            topic: 'phoenix',
            event: 'heartbeat',
            payload: {},
            ref: String(++refCounter),
          });
        }, 25000);
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as SocketMsg;
          if (msg.event === 'postgres_changes') {
            const data = msg.payload?.data || msg.payload;
            const record = data?.record || data?.new || null;
            const status = (record?.status || '').toString().toLowerCase();
            const active = !!record?.active;
            if (status === 'published' || active) {
              onEvent({
                eventType: data?.type || msg.payload?.type || 'UPDATE',
                new: record,
              });
            }
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onerror = () => {
        // reconnect on close
      };

      ws.onclose = () => {
        cleanupSocket();
        scheduleReconnect();
      };
    } catch {
      scheduleReconnect();
    }
  };

  connect();

  return () => {
    closed = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    cleanupSocket();
  };
}
