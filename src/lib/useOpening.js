import { useEffect, useState } from 'react';

/** True from the moment a window opens until its first data is in (at least 400 ms, so the loading view never flashes). */
export default function useOpening(ready) {
  const [shown, setShown] = useState(false);
  const [opened, setOpened] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => setShown(true), 400); return () => window.clearTimeout(timer); }, []);
  if (!opened && shown && ready) setOpened(true); // from here on, only the part that changes loads again
  return !opened;
}
