import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

// One in-app signal per kind of data, so a change made on one screen (saving, closing or republishing
// a listing) reconciles every other screen that shows it, without a manual "Refresh" button.
// Signals carry no data: a listener simply loads again with the CURRENT session, so nothing can leak
// between accounts. Nothing is polled.
export type DataTopic = 'listings';
const listeners: Record<DataTopic, Set<() => void>> = { listings: new Set() };

export function notifyChanged(topic: DataTopic) {
  for (const listener of [...listeners[topic]]) {
    try { listener(); } catch { /* one screen must not stop another */ }
  }
}

export function useOnChanged(topic: DataTopic, onChange: () => void) {
  const latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => {
    const listener = () => latest.current();
    listeners[topic].add(listener);
    return () => { listeners[topic].delete(listener); };
  }, [topic]);
}

/**
 * Load again when the app comes back to the foreground (another tab, phone unlocked), at most once per
 * `minIntervalMs`. This replaces manual refresh buttons for data other people change. Only a real
 * transition from not active to active counts.
 */
export function useRefreshOnReturn(onReturn: () => void, minIntervalMs = 30_000) {
  const latest = useRef(onReturn);
  latest.current = onReturn;
  useEffect(() => {
    let wasActive = AppState.currentState === 'active';
    let last = 0;   // the first return always reloads; later ones at most once per interval
    const subscription = AppState.addEventListener('change', next => {
      const isActive = next === 'active';
      if (isActive && !wasActive && Date.now() - last >= minIntervalMs) {
        last = Date.now();
        latest.current();
      }
      wasActive = isActive;
    });
    return () => subscription.remove();
  }, [minIntervalMs]);
}
