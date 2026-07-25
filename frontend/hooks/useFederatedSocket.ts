"use client";

import { useEffect, useRef, useState } from "react";

import {
  WS_URL,
  isRunComplete,
  type FederatedMessage,
  type RoundEvent,
  type RunStatusValue,
} from "@/lib/api";

export interface FederatedSocketState {
  /** Live socket connectivity (independent of whether a run is active). */
  connected: boolean;
  /** Derived run lifecycle, driven purely by the messages received. */
  runStatus: RunStatusValue;
  /** Every round so far, in order. Rebuilt on each (re)connect from the replay. */
  rounds: RoundEvent[];
  latest: RoundEvent | null;
  error: string | null;
}

const INITIAL: FederatedSocketState = {
  connected: false,
  runStatus: "idle",
  rounds: [],
  latest: null,
  error: null,
};

/**
 * Streams the federated run over ws://…/ws/federated.
 *
 * The gateway replays every round on connect, streams new ones, then sends a
 * single `run_complete` frame and closes. We therefore rebuild `rounds` on each
 * open (the replay is the source of truth) and auto-reconnect after a close so a
 * newly-started run is picked up without a page reload — the close is normal, not
 * an error.
 */
export function useFederatedSocket(url: string = WS_URL): FederatedSocketState {
  const [state, setState] = useState<FederatedSocketState>(INITIAL);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;

    const connect = () => {
      if (!aliveRef.current) return;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        // Fresh connection ⇒ fresh replay. Clear rounds so we don't double-count.
        setState((s) => ({ ...s, connected: true, error: null, rounds: [], latest: null }));
      };

      ws.onmessage = (ev) => {
        let msg: FederatedMessage;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return; // ignore malformed frames rather than crash the stream
        }
        if (isRunComplete(msg)) {
          setState((s) => ({ ...s, runStatus: msg.status, error: msg.error }));
          return;
        }
        setState((s) => ({
          ...s,
          runStatus: "running",
          rounds: [...s.rounds, msg],
          latest: msg,
        }));
      };

      ws.onclose = () => {
        setState((s) => ({ ...s, connected: false }));
        if (aliveRef.current) {
          reconnectRef.current = setTimeout(connect, 1500);
        }
      };

      ws.onerror = () => ws.close(); // let onclose drive the reconnect
    };

    connect();

    return () => {
      aliveRef.current = false;
      if (reconnectRef.current) clearTimeout(reconnectRef.current);
      wsRef.current?.close();
    };
  }, [url]);

  return state;
}
