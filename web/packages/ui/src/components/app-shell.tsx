import { PageHead } from "./page-head";
import { Skeleton, SkeletonLines } from "./skeleton";
import { NotFoundState, PageFailedState } from "./states";

// focusPage moves focus to the page after a navigation, so a screen reader announces the new page instead of staying
// on the link or the menu button; the first load leaves focus where the browser puts it. Pass it to the router's
// onResolved event. A dialog still open makes the page inert, where focus() does nothing, and closing it later hands
// focus back to the menu button: so it is closed first, whichever of the two events came first. A drawer is the page's
// own, kept in its address: the one open as a navigation resolves belongs to the page it arrived at (a visitor who signed
// in on the way to an account's drawer), and stays.
export function focusPage({ fromLocation, pathChanged }: { fromLocation?: unknown; pathChanged: boolean }) {
  if (fromLocation && pathChanged) {
    for (const dialog of document.querySelectorAll("dialog[open]:not([data-drawer])")) {
      (dialog as HTMLDialogElement).close();
    }
    document.getElementById("main")?.focus();
  }
}

// The router's pending state stands in for the page area while the page's chunk loads, so it carries a level-one
// heading too (docs/frontend.md「工程要求」): a page whose heading is missing while it waits is one a reader, and a
// check, cannot tell apart from a page that never rendered (#363). The router keeps the loading look's moments itself
// (none before 300ms, then at least 400ms, POLISH.md 「加载」), so the look is drawn at once.
const PageLoading = () => (
  <Skeleton page>
    <SkeletonLines />
  </Skeleton>
);

// routerDefaults are the options every app's router starts from. A link's page loads as soon as the pointer or focus
// is on the link; while the next page loads the current one stays, and past a short wait the layout stays and the page
// area shows the loading look, so navigating never blanks the screen.
export const routerDefaults = {
  defaultPreload: "intent",
  defaultPendingMs: 300,
  defaultPendingMinMs: 400,
  defaultPendingComponent: PageLoading,
  defaultErrorComponent: PageFailedState,
  defaultNotFoundComponent: NotFoundState,
} as const;

// PageHeader under the name the pages were written with (#747); pages move to PageHead as they are restyled.
export function PageHeader({ title, description }: { title: string; description?: string }) {
  return <PageHead title={title} lede={description} />;
}
