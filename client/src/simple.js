import { createContext, useContext, useEffect, useState } from 'react';

const KEY = 'rrai-plain-english';

export const PlainModeContext = createContext(false);

export function usePlain() {
  return useContext(PlainModeContext);
}

export function usePlainMode() {
  const [plain, setPlain] = useState(() => {
    try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem(KEY, plain ? '1' : '0'); } catch { /* private mode */ }
  }, [plain]);
  return { plain, setPlain, toggle: () => setPlain(p => !p) };
}

export function accuracyWord(auc) {
  if (auc >= 0.9) return 'High';
  if (auc >= 0.8) return 'Good';
  return 'Fair';
}
