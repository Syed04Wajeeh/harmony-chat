import { useEffect, useState } from 'react';

/** Longer than any closing animation in motion.css. */
const LINGER_MS = 260;

/**
 * Keeps the last value for a moment after it is cleared, so something rendered only while the value
 * is set can play its closing animation before it goes away.
 */
export function useLinger<T>(value: T | null | undefined | false): T | null {
  const current = value || null;
  const [kept, setKept] = useState<T | null>(current);
  if (current !== null && current !== kept) setKept(current);

  useEffect(() => {
    if (current !== null) return;
    const timer = setTimeout(() => setKept(null), LINGER_MS);
    return () => clearTimeout(timer);
  }, [current]);

  return current ?? kept;
}
