'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Reads the one-time token from the URL fragment (`#token=...`). E-mail links put it in
 * the fragment so it is never sent to a server or written to access logs; it is removed
 * from the address bar right away.
 */
export function useLinkToken(): string | null | undefined {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  // The ref keeps the first reading: effects may run twice (React Strict Mode), and the
  // second run would find the fragment already removed.
  const captured = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (captured.current === undefined) {
      captured.current = new URLSearchParams(window.location.hash.slice(1)).get('token');
      if (captured.current) window.history.replaceState(null, '', window.location.pathname);
    }
    // Reading the fragment is only possible after mounting (it never reaches the server).
    setToken(captured.current);
  }, []);
  return token;
}
