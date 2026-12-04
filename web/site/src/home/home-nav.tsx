import { NavPanel, useFormat, useNavMenu } from "@axiom/ui";
import { type RefObject, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { usePublicModelList, useSiteSearch } from "./site-search";

type Folds = { models: boolean; rankings: boolean };

// useHomeNav runs the home page's share of the bar (topbar design 「公共顶栏」), on the board's own controls in the frame
// root points at: 模型 ▾ and 排行榜 ▾ in the bar and in the island open the bars' one menu panel (nav-menu.ts), placed
// in the page (.ho) with the home page's larger rows; the search box and icon ([data-hn=sp]) open the search; the
// phone's sheet folds the two groups open in place. While a menu opened from the island is open, the island stays
// open (heldIsland). values and text are the region's holes; element is the panel and the search, placed once.
export function useHomeNav(root: RefObject<HTMLElement | null>) {
  const state = useNavMenu(root);
  const search = useSiteSearch();
  const models = usePublicModelList(true);
  const format = useFormat();
  const [folds, setFolds] = useState<Folds>({ models: false, rankings: false });
  const [page, setPage] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const frame = root.current;
    if (!frame) return;
    setPage(frame.querySelector<HTMLElement>(".ho"));
    const onClick = (event: MouseEvent) => {
      const control =
        event.target instanceof Element ? event.target.closest<HTMLElement>("[data-hn=sp], [data-fold]") : null;
      if (!control || !frame.contains(control)) return;
      event.preventDefault();
      const group = control.dataset.fold as keyof Folds | undefined;
      if (group) setFolds((was) => ({ ...was, [group]: !was[group] }));
      else search.toggle();
    };
    frame.addEventListener("click", onClick);
    return () => frame.removeEventListener("click", onClick);
  }, [root, search.toggle]);
  const counts = { models: models?.length };
  const panel = <NavPanel state={state} place={{}} counts={counts} size="home" />;
  return {
    heldIsland: Boolean(state.trigger?.closest(".isl")),
    values: {
      foldModels: folds.models ? "on" : "",
      foldRankings: folds.rankings ? "on" : "",
      foldModelsOpen: folds.models,
      foldRankingsOpen: folds.rankings,
    },
    text: { modelsCount: models ? format.number(models.length) : "" },
    element: (
      <>
        {page ? createPortal(panel, page) : null}
        {search.element}
      </>
    ),
  };
}
