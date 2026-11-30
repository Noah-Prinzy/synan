/**
 * Mobile connectivity adapter combining `@react-native-community/netinfo` with `AppState`
 * foreground resume probes so queued scans drain immediately when the phone regains signal
 * or wakes from pocket lock.
 */
import { AppState, type AppStateStatus } from "react-native";
import NetInfo, { type NetInfoState } from "@react-native-community/netinfo";
import type { NetworkAdapter } from "@synan/scanner-core/runtime";

function stateIsOnline(state: NetInfoState): boolean {
  if (state.isConnected === false) return false;
  if (state.isInternetReachable === false) return false;
  return true;
}

export function createNetInfoAdapter(): NetworkAdapter {
  let online = true;
  const listeners = new Set<(up: boolean) => void>();
  let wired = false;

  function notify(next: boolean) {
    if (next === online) return;
    online = next;
    for (const l of listeners) l(next);
  }

  function ensureWired() {
    if (wired) return;
    wired = true;
    void NetInfo.fetch().then((s) => notify(stateIsOnline(s))).catch(() => undefined);
    NetInfo.addEventListener((s) => notify(stateIsOnline(s)));
    AppState.addEventListener("change", (nextState: AppStateStatus) => {
      if (nextState === "active") {
        void NetInfo.fetch()
          .then((s) => {
            const up = stateIsOnline(s);
            online = up;
            if (up) for (const l of listeners) l(true);
          })
          .catch(() => undefined);
      }
    });
  }

  return {
    isOnline: () => online,
    subscribe(listener) {
      ensureWired();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
