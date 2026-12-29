import { useEffect, useState } from 'react';

export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState<number>(() => Math.floor(Date.now() / 1000) * 1000);

  useEffect(() => {
    let timerId: number | undefined;
    let cancelled = false;

    const scheduleTick = () => {
      if (cancelled) return;
      const current = Date.now();
      // Snap to whole-second boundary so every timer stays synchronized when switching niches
      setNow(Math.floor(current / intervalMs) * intervalMs);
      const delay = Math.max(50, intervalMs - (current % intervalMs));
      timerId = window.setTimeout(scheduleTick, delay);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (timerId !== undefined) window.clearTimeout(timerId);
        scheduleTick();
      }
    };

    const initialDelay = Math.max(50, intervalMs - (Date.now() % intervalMs));
    timerId = window.setTimeout(scheduleTick, initialDelay);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [intervalMs]);

  return now;
}
