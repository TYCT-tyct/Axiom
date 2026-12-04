import { ApiError, type Schemas, setCsrfToken } from "@axiom/api";
import { consoleAuth } from "@axiom/api/auth";
import { useCallback, useEffect, useState } from "react";

// Who is looking at a public page (models, docs): the bar shows the way in to a guest and the console and the avatar
// to a member (topbar board). Until the session is read the bar keeps its place and shows neither. A session still
// waiting for its second step is not in yet; a failed read is taken for a guest, who can still sign in.
export type Visitor =
  | { status: "pending" }
  | { status: "guest"; confirmed: boolean }
  | { status: "member"; session: Schemas["Session"]; signOut: () => void };

// What the session read came to: the session, or the error it failed with.
type Read = { session: Schemas["Session"] } | { error: unknown };

// visitorOf says who a read found. A guest is confirmed only when the server answered that there is no session (401);
// a read that failed otherwise (a timeout, a 500) or a sign-in waiting for its second step is a guest to the bar, which
// offers the ways in, but not one to be told things only a guest is told (the browser's language bubble).
export function visitorOf(read: Read | undefined, signOut: () => void): Visitor {
  if (!read) return { status: "pending" };
  if ("error" in read)
    return { status: "guest", confirmed: read.error instanceof ApiError && read.error.status === 401 };
  return read.session.level === "pending_mfa"
    ? { status: "guest", confirmed: false }
    : { status: "member", session: read.session, signOut };
}

// readSession reads the session once; an abandoned read answers nothing.
function readSession(signal: AbortSignal, onRead: (read: Read) => void) {
  consoleAuth.session(signal).then(
    (session) => onRead({ session }),
    (error: unknown) => signal.aborted || onRead({ error }),
  );
}

// useConfirmedGuest is whether the server says this visitor has no session, for a page that does not otherwise read
// it (the home page), which asks only while active; false until the server has said so.
export function useConfirmedGuest(active: boolean): boolean {
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => {
    if (!active) return;
    const call = new AbortController();
    readSession(call.signal, (read) => {
      const visitor = visitorOf(read, () => {});
      setConfirmed(visitor.status === "guest" && visitor.confirmed);
    });
    return () => call.abort();
  }, [active]);
  return confirmed;
}

// takeCsrfToken reads the session once for its CSRF token, for a write from a page that did not read the session (the
// home page's search): a request that carries the session's cookie without the token is refused. A guest has no
// session, so there is nothing to take and the write goes without one.
export async function takeCsrfToken(): Promise<void> {
  try {
    setCsrfToken((await consoleAuth.session(new AbortController().signal)).csrf_token);
  } catch {
    // no session: the write is the guest's
  }
}

export function useVisitor(): Visitor {
  const [read, setRead] = useState<Read>();
  useEffect(() => {
    const call = new AbortController();
    readSession(call.signal, (found) => {
      if ("session" in found) setCsrfToken(found.session.csrf_token);
      setRead(found);
    });
    return () => call.abort();
  }, []);
  const signOut = useCallback(() => {
    consoleAuth.signOut().then(
      () => {
        setCsrfToken("");
        setRead({ error: new ApiError(401, null) });
      },
      // a sign-out refused for want of a session leaves the visitor a guest all the same
      (error: unknown) => {
        if (error instanceof ApiError && error.status === 401) setRead({ error });
      },
    );
  }, []);
  return visitorOf(read, signOut);
}
