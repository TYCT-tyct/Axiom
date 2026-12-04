import { useEffect, useState } from "react";

// usePresence keeps what has closed on screen for its leave, so a menu or a tip goes out on its own animation instead of
// vanishing: mounted is true while open and for `ms` after, leaving is true in that wait. Opened again inside the wait,
// it stays where it was.
export function usePresence(open: boolean, ms: number) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open || !mounted) return;
    const timer = window.setTimeout(() => setMounted(false), ms);
    return () => window.clearTimeout(timer);
  }, [open, mounted, ms]);
  return { mounted: open || mounted, leaving: !open && mounted };
}
