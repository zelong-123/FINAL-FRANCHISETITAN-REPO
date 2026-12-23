import { useEffect, useRef } from 'react';

/**
 * Shared data changed (lib/liveSync.js): this page fetches its rows again in place, instead of the whole
 * page reloading, so the open details, the filters and what is being typed all stay.
 */
export default function useLiveRefresh(refresh) {
  const latest = useRef(refresh);
  useEffect(() => { latest.current = refresh; });
  useEffect(() => {
    const onSync = (e) => { e.preventDefault(); latest.current(); };
    window.addEventListener('herald:live-sync', onSync);
    return () => window.removeEventListener('herald:live-sync', onSync);
  }, []);
}
