import { useEffect, useState } from 'react';

/** Trả về `value` sau khi nó đứng yên `delayMs` (ô tìm gọi server chờ 800ms). */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(t);
  }, [value, delayMs]);
  return debounced;
}
