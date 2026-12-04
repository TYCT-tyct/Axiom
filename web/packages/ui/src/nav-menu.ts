import type { NavGroup } from "./site-nav";

// How the bars' 模型 ▾ and 排行榜 ▾ menus answer the pointer (topbar design 「模型和排行榜的菜单」): a menu opens once the
// pointer has rested on its trigger (so sweeping across the bar opens none), closes a while after the pointer leaves the
// trigger and the panel, and a press just after the pointer opened it keeps it open.
export const navTiming = { intent: 80, linger: 160, grace: 350 } as const;

export type NavMenuState = { group: NavGroup | null; trigger: HTMLElement | null };

const triggerSelector = "[data-nav-group]";
const panelSelector = "[data-nav-panel]";
const rowSelector = `${panelSelector} [role="menuitem"]`;
const closest = (target: EventTarget | null, selector: string) =>
  target instanceof Element ? target.closest<HTMLElement>(selector) : null;

// navMenu runs the menus of one bar: root holds the triggers (each marked data-nav-group with its group) and the one
// panel (data-nav-panel) whose menu items are the open group's rows. It sets each trigger's aria-expanded itself, so a
// trigger the page did not draw (the home page's board) is kept the same as one it did, and tells onChange which menu
// is open and from which trigger. Hover counts only for a mouse: a touch or a pen opens a menu by pressing. It returns
// the function that stops it.
export function navMenu(root: HTMLElement, onChange: (state: NavMenuState) => void): () => void {
  const menu = new NavMenu(root, onChange);
  const listeners = [
    [root, "pointerover", menu.onPointerOver],
    [root, "pointerleave", menu.onPointerLeave],
    [root, "click", menu.onClick],
    [root, "keydown", menu.onKeyDown],
    [document, "pointerdown", menu.onOutside],
    [document, "keydown", menu.onOutside],
  ] as [EventTarget, string, EventListener][];
  for (const [target, type, listener] of listeners) target.addEventListener(type, listener);
  return () => {
    menu.stop();
    for (const [target, type, listener] of listeners) target.removeEventListener(type, listener);
  };
}

class NavMenu {
  state: NavMenuState = { group: null, trigger: null };
  // when the pointer last opened a menu; a press within the grace after it keeps the menu open
  hoveredAt = Number.NEGATIVE_INFINITY;
  intent = 0;
  linger = 0;

  constructor(
    readonly root: HTMLElement,
    readonly onChange: (state: NavMenuState) => void,
  ) {}

  rows = () => [...this.root.querySelectorAll<HTMLElement>(rowSelector)];

  stop() {
    clearTimeout(this.intent);
    clearTimeout(this.linger);
  }

  set(next: NavMenuState) {
    for (const trigger of this.root.querySelectorAll(triggerSelector))
      trigger.setAttribute("aria-expanded", String(trigger === next.trigger));
    this.state = next;
    this.onChange(next);
  }

  open(trigger: HTMLElement, how: "hover" | "press" | "key") {
    this.stop();
    this.hoveredAt = how === "hover" ? performance.now() : Number.NEGATIVE_INFINITY;
    this.set({ group: trigger.dataset.navGroup as NavGroup, trigger });
    // the panel draws the group's rows after this; the first takes focus once they are there
    if (how === "key") requestAnimationFrame(() => this.state.trigger === trigger && this.rows()[0]?.focus());
  }

  close(refocus = false) {
    this.stop();
    const { trigger } = this.state;
    if (!trigger) return;
    this.set({ group: null, trigger: null });
    if (refocus) trigger.focus({ preventScroll: true });
  }

  later() {
    clearTimeout(this.linger);
    this.linger = window.setTimeout(() => this.close(), navTiming.linger);
  }

  onPointerOver = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    const trigger = closest(event.target, triggerSelector);
    if (trigger) return this.hoverTrigger(trigger);
    clearTimeout(this.intent);
    if (closest(event.target, panelSelector)) clearTimeout(this.linger);
    else if (this.state.group) this.later();
  };

  hoverTrigger(trigger: HTMLElement) {
    clearTimeout(this.linger);
    if (this.state.trigger === trigger) return;
    if (this.state.group) return this.open(trigger, "hover");
    clearTimeout(this.intent);
    this.intent = window.setTimeout(() => this.open(trigger, "hover"), navTiming.intent);
  }

  onPointerLeave = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    clearTimeout(this.intent);
    if (this.state.group) this.later();
  };

  onClick = (event: MouseEvent) => {
    const trigger = closest(event.target, triggerSelector);
    // a row is followed: the menu goes with it
    if (!trigger) return closest(event.target, rowSelector) ? this.close() : undefined;
    event.preventDefault();
    const keyboard = event.detail === 0;
    if (this.state.trigger !== trigger) return this.open(trigger, keyboard ? "key" : "press");
    if (keyboard || performance.now() - this.hoveredAt >= navTiming.grace) this.close(keyboard);
  };

  onKeyDown = (event: KeyboardEvent) => {
    const trigger = closest(event.target, triggerSelector);
    if (trigger) return this.triggerKey(trigger, event);
    if (closest(event.target, panelSelector) && this.state.group) this.panelKey(event);
  };

  triggerKey(trigger: HTMLElement, event: KeyboardEvent) {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") return this.sideKey(trigger, event);
    if (event.key !== "ArrowDown" && !(event.key === "Escape" && this.state.group)) return;
    event.preventDefault();
    if (event.key === "ArrowDown") this.open(trigger, "key");
    else this.close(true);
  }

  // the side arrows go to the trigger beside, and an open menu goes with them
  sideKey(trigger: HTMLElement, event: KeyboardEvent) {
    const siblings = [...(trigger.parentElement?.querySelectorAll<HTMLElement>(`:scope > ${triggerSelector}`) ?? [])];
    const next = siblings[siblings.indexOf(trigger) + (event.key === "ArrowRight" ? 1 : -1)];
    if (!next) return;
    event.preventDefault();
    next.focus();
    if (this.state.group) this.open(next, "press");
  }

  panelKey(event: KeyboardEvent) {
    if (event.key === "Tab") return this.close();
    const all = this.rows();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to: Record<string, number> = {
      ArrowDown: at + 1,
      ArrowUp: at - 1 + all.length,
      Home: 0,
      End: all.length - 1,
    };
    const act: Record<string, () => void> = {
      Escape: () => this.close(true),
      // a row is a link, which a space does not follow by itself
      " ": () => (document.activeElement as HTMLElement | null)?.click(),
    };
    const step = to[event.key];
    const run = act[event.key];
    if (step === undefined && !run) return;
    event.preventDefault();
    if (step !== undefined) all[step % all.length]?.focus();
    else run?.();
  }

  onOutside = (event: Event) => {
    if (!this.state.group || closest(event.target, `${triggerSelector}, ${panelSelector}`)) return;
    if (event.type === "pointerdown") this.close();
    else if ((event as KeyboardEvent).key === "Escape") this.close(true);
  };
}
