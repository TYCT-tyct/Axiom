import { LoadingSlot, LoadingState } from "@axiom/ui";
import { type ReactNode, Suspense } from "react";

// Lazily holds a part loaded on its own (a tab, a dialog) until its chunk is in, showing the loading state meanwhile; the part's
// own loading look goes on with the fallback's clock (LoadingSlot).
export function Lazily({ children }: { children: ReactNode }) {
  return (
    <LoadingSlot>
      <Suspense fallback={<LoadingState />}>{children}</Suspense>
    </LoadingSlot>
  );
}
