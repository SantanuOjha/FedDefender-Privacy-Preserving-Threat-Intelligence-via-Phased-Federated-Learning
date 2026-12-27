"use client";

import { useEffect, useState } from "react";

import { WS_URL, type GatewayState } from "@/lib/api";

const INITIAL: GatewayState = {
  status: "idle",
  current_round: 0,
  total_rounds: 0,
  error: null,
  epsilon: null,
  rounds: [],
  available_clients: 0,
  baseline: null,
};

/**
 * Mirrors the gateway's run state over ws://…/ws/federated.
 *
 * Every frame is the complete state, so a reconnect needs no replay logic: the
 * next frame simply replaces whatever we had.
 */
export function useFederatedSocket(url: string = WS_URL) {
  const [state, setState] = useState<GatewayState>(INITIAL);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let alive = true;
    let ws: WebSocket;
    let retry: ReturnType<typeof setTimeout>;

    const connect = () => {
      ws = new WebSocket(url);
      ws.onopen = () => alive && setConnected(true);
      ws.onmessage = (ev) => alive && setState(JSON.parse(ev.data) as GatewayState);
      ws.onclose = () => {
        if (!alive) return;
        setConnected(false);
        retry = setTimeout(connect, 1500);
      };
    };
    connect();

    return () => {
      alive = false;
      clearTimeout(retry);
      ws.close();
    };
  }, [url]);

  return { ...state, connected };
}
