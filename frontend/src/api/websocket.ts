import type { WsMessage } from "./types";

function defaultWsUrl(): string {
  if (import.meta.env.VITE_GCS_BACKEND_WS_URL) {
    return import.meta.env.VITE_GCS_BACKEND_WS_URL;
  }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws/vehicles`;
}

export type WsStatus = "connecting" | "open" | "closed";

// Reconnects with a fixed backoff on close/error - a live GCS session should
// not require a manual page reload if the backend restarts.
export function connectVehiclesSocket(
  onMessage: (msg: WsMessage) => void,
  onStatusChange: (status: WsStatus) => void
): () => void {
  let socket: WebSocket | null = null;
  let stopped = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const connect = () => {
    if (stopped) return;
    onStatusChange("connecting");
    socket = new WebSocket(defaultWsUrl());

    socket.onopen = () => onStatusChange("open");

    socket.onmessage = (event) => {
      try {
        onMessage(JSON.parse(event.data) as WsMessage);
      } catch {
        // ignore malformed frames
      }
    };

    socket.onclose = () => {
      onStatusChange("closed");
      if (!stopped) {
        retryTimer = setTimeout(connect, 2000);
      }
    };

    socket.onerror = () => {
      socket?.close();
    };
  };

  connect();

  return () => {
    stopped = true;
    if (retryTimer) clearTimeout(retryTimer);
    socket?.close();
  };
}
