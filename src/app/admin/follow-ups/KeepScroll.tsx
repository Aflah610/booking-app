"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

const KEY = "follow-ups-list-scroll";

/** The Follow-ups list: opening a client loads a new page, so the list remembers where it was scrolled to. */
export function KeepScroll({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    try {
      const saved = Number(sessionStorage.getItem(KEY));
      if (saved > 0) el.scrollTop = saved;
    } catch { /* private mode: start at the top */ }
  }, []);
  return (
    <ul
      ref={ref}
      className={className}
      onScroll={(e) => {
        try { sessionStorage.setItem(KEY, String(e.currentTarget.scrollTop)); } catch { /* ignore */ }
      }}
    >
      {children}
    </ul>
  );
}
