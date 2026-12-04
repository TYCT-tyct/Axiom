import { type CSSProperties, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useFormat } from "../format";
import { type NavMenuState, navMenu } from "../nav-menu";
import { type NavCounts, type NavGroup, type NavPage, type NavPlace, navGroups, navPath } from "../site-nav";
import s from "./nav-menus.module.css";

// The line icons of the menus' rows, on the design's 20 grid (topbar design, hn.js IC).
const iconPaths: Record<NavPage | "docs", string[]> = {
  models: ["M10 2.75 16.5 6.4v7.2L10 17.25 3.5 13.6V6.4z", "M3.75 6.5 10 10l6.25-3.5M10 10v7"],
  lines: ["M3.5 8.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z", "M5 10h3c3 0 3-5 6-5h2.5M8 10c3 0 3 5 6 5h2.5"],
  discover: ["M10 2.75a7.25 7.25 0 1 1 0 14.5 7.25 7.25 0 0 1 0-14.5z", "M12.9 7.1 11.3 11.3 7.1 12.9 8.7 8.7z"],
  compare: ["M4 7h11.5M12.5 4l3 3-3 3M16 13H4.5M7.5 10l-3 3 3 3"],
  rankings: ["M3.5 16.5h13M5 13l3.5-4 3 2.5 4-5.5"],
  speed: ["M3.25 14.5a6.75 6.75 0 1 1 13.5 0", "M10 14.5l3.25-4.25"],
  evals: [
    "M7.75 3.5h4.5M8.75 3.5v4.25L4.6 14.9a1.1 1.1 0 0 0 .95 1.6h8.9a1.1 1.1 0 0 0 .95-1.6l-4.15-7.15V3.5",
    "M6.25 12.25h7.5",
  ],
  docs: [
    "M5 3.5h6.5L15 7v8.25A1.25 1.25 0 0 1 13.75 16.5h-8.5A1.25 1.25 0 0 1 4 15.25V4.75A1.25 1.25 0 0 1 5 3.5z",
    "M7 10h6M7 13h4",
  ],
};

export function NavIcon({ page, size = 16 }: { page: NavPage | "docs"; size?: number }) {
  return (
    <svg
      className={s.icon}
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {iconPaths[page].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

// The small arrow after a trigger's name: it says the trigger opens a menu, and turns up while it is open.
export function NavChevron({ size = 12 }: { size?: number }) {
  return (
    <svg className={s.chevron} width={size} height={size} viewBox="0 0 12 12" aria-hidden="true">
      <path
        d="M3 4.5 6 7.5 9 4.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// useNavMenu runs the menus of the bar root holds (nav-menu.ts) and says which is open.
export function useNavMenu(root: RefObject<HTMLElement | null>): NavMenuState {
  const [state, setState] = useState<NavMenuState>({ group: null, trigger: null });
  useEffect(() => {
    if (!root.current) return;
    return navMenu(root.current, setState);
  }, [root]);
  return state;
}

// A row's count: every model, every line, the models picked for comparing (left out while none is picked).
const countOf = (page: NavPage, counts: NavCounts) =>
  page === "models"
    ? counts.models
    : page === "lines"
      ? counts.lines
      : page === "compare"
        ? counts.compare || undefined
        : undefined;

// NavRows are one group's pages as links, with their counts; the current page is marked, and pressing it goes back to
// the top of the page rather than open it again.
export function NavRows({
  group,
  place,
  counts,
  size,
  role,
}: {
  group: NavGroup;
  place: NavPlace;
  counts: NavCounts;
  size: "bar" | "home" | "sheet";
  role?: "menuitem";
}) {
  const { t } = useTranslation("common");
  const format = useFormat();
  return navGroups[group].map((page) => {
    const count = countOf(page, counts);
    const current = place.page === page;
    return (
      <a
        key={page}
        href={navPath[page]}
        role={role}
        tabIndex={role ? -1 : undefined}
        className={s.row}
        data-size={size}
        aria-current={current ? "page" : undefined}
        onClick={(event) => {
          if (!current) return;
          event.preventDefault();
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
      >
        <NavIcon page={page} size={size === "bar" ? 16 : size === "home" ? 18 : 20} />
        <span>{t(`siteNav.pages.${page}`)}</span>
        {count === undefined ? null : <em className={s.count}>{format.number(count)}</em>}
      </a>
    );
  });
}

const panelWidth: Record<NavGroup, number> = { models: 236, rankings: 220 };
const rowHeight = { bar: 36, home: 40 };
// the panel's edge stays this far inside the window
const edge = 8;

// Where the panel goes for a trigger: 8px under it, its left edge a little left of the trigger's, inside the window.
function geometry(trigger: HTMLElement, panel: HTMLElement, group: NavGroup, size: "bar" | "home") {
  const at = trigger.getBoundingClientRect();
  const parent = panel.offsetParent?.getBoundingClientRect() ?? { left: 0, top: 0 };
  const width = panelWidth[group];
  const left = Math.max(edge, Math.min(at.left - 6, document.documentElement.clientWidth - width - edge));
  return {
    left: `${left - parent.left}px`,
    top: `${at.bottom + 8 - parent.top}px`,
    width: `${width}px`,
    height: `${navGroups[group].length * rowHeight[size] + 12}px`,
    origin: `${at.left + at.width / 2 - left}px 0`,
  };
}

// NavPanel is the one menu panel of a bar: it opens under the trigger that opened it, and moving to the other trigger
// slides it across and resizes it while the new rows fade in, rather than closing one menu and opening another.
export function NavPanel({
  state,
  place,
  counts,
  size,
}: {
  state: NavMenuState;
  place: NavPlace;
  counts: NavCounts;
  size: "bar" | "home";
}) {
  const { t } = useTranslation("common");
  const panel = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<{ group: NavGroup; style: ReturnType<typeof geometry>; moved: boolean }>();
  const { group, trigger } = state;
  // the group open before this change: moving from one menu to the other slides the panel, opening it does not
  const last = useRef<NavGroup | null>(null);
  useLayoutEffect(() => {
    const was = last.current;
    last.current = group;
    if (!group || !trigger || !panel.current) return;
    setShown({ group, style: geometry(trigger, panel.current, group, size), moved: was !== null });
  }, [group, trigger, size]);
  const open = Boolean(group);
  return (
    <div
      ref={panel}
      data-nav-panel=""
      role="menu"
      aria-label={shown ? t(`siteNav.${shown.group}`) : undefined}
      aria-hidden={!open}
      inert={!open}
      className={s.panel}
      data-size={size}
      data-open={open || undefined}
      data-moved={(open && shown?.moved) || undefined}
      style={
        {
          "--left": shown?.style.left,
          "--top": shown?.style.top,
          "--width": shown?.style.width,
          "--height": shown?.style.height,
          "--origin": shown?.style.origin,
        } as CSSProperties
      }
    >
      {shown ? (
        <div key={shown.group} className={s.rows}>
          <NavRows group={shown.group} place={place} counts={counts} size={size} role="menuitem" />
        </div>
      ) : null}
    </div>
  );
}

// NavMenus are a bar's 模型 ▾, 排行榜 ▾ and 文档, and the menu panel the two triggers share. The group the page is in is
// marked on its trigger.
export function NavMenus({
  place,
  counts,
  docsHref,
  size = "bar",
  onNear,
}: {
  place: NavPlace;
  counts: NavCounts;
  docsHref: string;
  size?: "bar" | "console";
  // the pointer or the focus came to the menus: the time to ask for their counts
  onNear?: () => void;
}) {
  const { t } = useTranslation("common");
  const root = useRef<HTMLElement>(null);
  const state = useNavMenu(root);
  return (
    <nav
      ref={root}
      className={s.nav}
      data-size={size}
      aria-label={t("siteNav.label")}
      onPointerEnter={onNear}
      onFocus={onNear}
    >
      {(["models", "rankings"] as const).map((group) => (
        <button
          key={group}
          type="button"
          className={s.trigger}
          data-nav-group={group}
          aria-haspopup="menu"
          aria-expanded={state.group === group}
          aria-current={place.group === group ? "page" : undefined}
        >
          <span>{t(`siteNav.${group}`)}</span>
          <NavChevron />
        </button>
      ))}
      <a href={docsHref} className={s.trigger} aria-current={place.group === "docs" ? "page" : undefined}>
        {t("siteNav.docs")}
      </a>
      <NavPanel state={state} place={place} counts={counts} size="bar" />
    </nav>
  );
}

// NavFold is the two groups and the docs as a phone shows them in a sheet (the console's 更多): each group's name folds
// its rows open in place, and again shut. Unfolding it is the time to ask for the counts (onNear).
export function NavFold({
  place,
  counts,
  docsHref,
  onNear,
}: {
  place: NavPlace;
  counts: NavCounts;
  docsHref: string;
  onNear?: () => void;
}) {
  const { t } = useTranslation("common");
  const [open, setOpen] = useState<Record<NavGroup, boolean>>({ models: false, rankings: false });
  const groups = (["models", "rankings"] as const).map((group) => (
    <div key={group} className={s.fold}>
      <button
        type="button"
        className={s.foldHead}
        aria-expanded={open[group]}
        onClick={() => {
          onNear?.();
          setOpen((was) => ({ ...was, [group]: !was[group] }));
        }}
      >
        <span>{t(`siteNav.${group}`)}</span>
        <NavChevron size={16} />
      </button>
      <div className={s.foldBody} data-open={open[group] || undefined} inert={!open[group]}>
        <div>
          <NavRows group={group} place={place} counts={counts} size="sheet" />
        </div>
      </div>
    </div>
  ));
  return (
    <div className={s.folds}>
      {groups}
      <a href={docsHref} className={s.foldHead}>
        {t("siteNav.docs")}
      </a>
    </div>
  );
}
