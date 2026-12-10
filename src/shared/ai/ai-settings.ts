import { useSyncExternalStore } from 'react';

const KEY = 'medihome_demo_ai_settings';

export interface AiSettings {
  /** Bật gợi ý chữ mờ (Ghost Text) ở các ô văn bản dài (dùng ở Task 3). */
  ghostEnabled: boolean;
}

const DEFAULTS: AiSettings = { ghostEnabled: false };

function read(): AiSettings {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<AiSettings>;
    return { ghostEnabled: parsed.ghostEnabled === true };
  } catch {
    return DEFAULTS;
  }
}

let current = read();
const listeners = new Set<() => void>();

export function setAiSettings(patch: Partial<AiSettings>) {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* không lưu được thì giữ trong bộ nhớ */
  }
  listeners.forEach((l) => l());
}

export function useAiSettings(): AiSettings {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}
