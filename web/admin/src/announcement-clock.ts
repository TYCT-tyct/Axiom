import type { AdminSchemas } from "@axiom/api";
import { useEffect, useState } from "react";

type Item = Pick<AdminSchemas["AdminAnnouncement"], "state" | "starts_at" | "ends_at">;
type State = AdminSchemas["AnnouncementState"];

// stateAt is where an announcement stands at a time: the server's word for one it took down, and for the rest the
// clock, so a row turns from scheduled to showing to ended when its time comes, not when the page is read again.
export function stateAt(item: Item, at: number): State {
  if (item.state === "withdrawn") return "withdrawn";
  if (at < Date.parse(item.starts_at)) return "scheduled";
  return at < Date.parse(item.ends_at) ? "showing" : "ended";
}

const minute = 60_000;

// useClock is the time, kept up for a page that counts down to instants: it ticks again at the next of the instants
// that is still ahead, so a state that turns then turns then, and at least every minute, for a countdown in whole
// minutes. A timer can fire a moment early; it then asks again, and the instant is still ahead.
export function useClock(instants: readonly number[]) {
  const [now, setNow] = useState(Date.now);
  const next = Math.min(now + minute, ...instants.filter((at) => at > now));
  useEffect(() => {
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, next - Date.now()) + 1);
    return () => clearTimeout(timer);
  }, [now, next]);
  return now;
}
