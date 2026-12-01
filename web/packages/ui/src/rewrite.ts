// The page rewritten in the new language in reading order (topbar board 「按阅读顺序改写」): once the new words are in
// place, every word that changed is shown as the old one again and rewritten block by block, top to bottom and left to
// right, over about 0.6 s: the old word fades, the new one is written in from the left and settles from a brief cyan.
// What reads the same in both languages (numbers, money, times, model names, keys) is never touched, so it is plain
// that only the explanations changed, not the data. Short labels change width smoothly, so buttons and tabs slide
// instead of jumping; hint text in boxes waits for its turn; the page stays where it was scrolled. The globe's
// meridians turn one step and the language's name rolls up.
//
// React owns the words and keeps writing them where they were: this module never moves or replaces a node. It reads
// which text nodes React changed (a MutationObserver, before the browser paints them), lays the old word over the new
// one as a ghost in a layer of its own, and plays the hosts' own animations (Web Animations, which leave their style
// alone).

// Reading order: down the page counts most, across the line a little (the board's 340 and 60 ms).
const down = 340;
const across = 60;
const fadeOut = 90;
const writeIn = 340;
const resize = 240;
// a label up to this long becomes a small box for a moment so it can be written in and change width
const shortText = 28;
const settle = "cubic-bezier(0.23, 1, 0.32, 1)";

// What is never rewritten even when its text changes: words marked as not translated, and code.
const fixed = '[translate="no"], code, kbd, pre, samp, input, textarea, [data-rewrite="off"]';

export type Seen = { text: string; x: number; y: number };
export type Turn = { delay: number; short: boolean };

// planTurn is when a changed word is rewritten and how, from where its old word stood on a page of w by h: nothing for
// a text that reads the same in both languages, or one that is not translated (fixed).
export function planTurn(before: Seen, after: string, w: number, h: number, isFixed: boolean): Turn | null {
  if (isFixed || before.text === after || !after.trim()) return null;
  return {
    delay: Math.max(0, (before.y / h) * down + (before.x / w) * across),
    short: before.text.length <= shortText && after.length <= shortText && !/\n/.test(after),
  };
}

type Snap = { text: string; host: HTMLElement; rect: DOMRect; hostWidth: number };

function visible(rect: DOMRect) {
  return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
}

function snapshot() {
  const seen = new Map<Text, Snap>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const host = node.parentElement;
    if (!(host instanceof HTMLElement) || !node.nodeValue?.trim() || host.closest("script, style")) continue;
    range.selectNodeContents(node);
    const rect = range.getBoundingClientRect();
    if (visible(rect))
      seen.set(node, { text: node.nodeValue, host, rect, hostWidth: host.getBoundingClientRect().width });
  }
  const hints = new Map<HTMLElement, string>();
  for (const box of document.querySelectorAll<HTMLInputElement>("input[placeholder], textarea[placeholder]"))
    if (visible(box.getBoundingClientRect())) hints.set(box, box.placeholder);
  return { seen, hints };
}

function ghostOf(snap: Snap, short: boolean, layer: HTMLElement) {
  const style = getComputedStyle(snap.host);
  const ghost = document.createElement("span");
  ghost.textContent = snap.text;
  for (const name of [
    "fontFamily",
    "fontSize",
    "fontWeight",
    "fontStyle",
    "lineHeight",
    "letterSpacing",
    "color",
  ] as const)
    ghost.style[name] = style[name];
  ghost.style.position = "fixed";
  ghost.style.left = `${snap.rect.left}px`;
  ghost.style.top = `${snap.rect.top}px`;
  ghost.style.width = `${snap.rect.width + 1}px`;
  ghost.style.whiteSpace = short ? "nowrap" : "normal";
  layer.append(ghost);
  return ghost;
}

type Item = { host: HTMLElement; snap: Snap; turn: Turn; roll: boolean; ghost: HTMLElement };

// rewrite runs change (which switches the language) and rewrites what it changed. It resolves when the words are
// settled. Scrolling or resizing in the middle settles them at once.
export async function rewrite(change: () => Promise<unknown> | unknown) {
  const { seen, hints } = snapshot();
  const w = window.innerWidth;
  const h = window.innerHeight;
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.style.position = "fixed";
  layer.style.inset = "0";
  layer.style.pointerEvents = "none";
  layer.style.zIndex = "2147483647";
  document.body.append(layer);
  const items = new Map<HTMLElement, Item>();
  const holds = new Map<HTMLElement, Animation>();
  const waits = new Map<HTMLElement, string>();
  // a hint that changed shows the old one again until its turn
  const takeHint = (box: HTMLInputElement) => {
    const old = hints.get(box) as string;
    if (box.placeholder === old) return;
    waits.set(box, box.placeholder);
    box.placeholder = old;
  };
  // a word that changed is hidden before the browser paints it, with the old one laid over it
  const takeText = (node: Text) => {
    const snap = seen.get(node);
    if (!snap || items.has(snap.host)) return;
    const before = { text: snap.text, x: snap.rect.left, y: snap.rect.top };
    const turn = planTurn(before, node.nodeValue ?? "", w, h, Boolean(snap.host.closest(fixed)));
    if (!turn) return;
    holds.set(snap.host, snap.host.animate([{ webkitTextFillColor: "transparent" }], { fill: "forwards" }));
    const roll = Boolean(snap.host.closest("[data-rewrite=roll]"));
    items.set(snap.host, { host: snap.host, snap, turn, roll, ghost: ghostOf(snap, turn.short, layer) });
  };
  const take = (records: MutationRecord[]) => {
    for (const { target } of records) {
      if (target instanceof HTMLInputElement && hints.has(target)) takeHint(target);
      else if (target instanceof Text) takeText(target);
    }
  };
  const watch = new MutationObserver(take);
  watch.observe(document.body, {
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["placeholder"],
  });
  try {
    await change();
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    take(watch.takeRecords());
  } catch (error) {
    for (const hold of holds.values()) hold.cancel();
    layer.remove();
    throw error;
  } finally {
    watch.disconnect();
  }
  for (const globe of document.querySelectorAll<SVGElement>("[data-globe-meridians]"))
    globe.animate([{ transform: "translateX(0)" }, { transform: "translateX(9px)" }], {
      duration: 640,
      easing: "cubic-bezier(0.45, 0, 0.2, 1)",
    });
  await play([...items.values()], holds, waits, layer, w, h);
}

function play(
  items: Item[],
  holds: Map<HTMLElement, Animation>,
  waits: Map<HTMLElement, string>,
  layer: HTMLElement,
  w: number,
  h: number,
) {
  const cyan = getComputedStyle(document.documentElement).getPropertyValue("--accentT").trim();
  const timers: number[] = [];
  const running: Animation[] = [];
  return new Promise<void>((resolve) => {
    let left = items.length + waits.size;
    const done = () => {
      if (--left > 0) return;
      finish();
    };
    let over = false;
    const finish = () => {
      if (over) return;
      over = true;
      for (const timer of timers) window.clearTimeout(timer);
      for (const animation of [...holds.values(), ...running]) animation.cancel();
      for (const [box, word] of waits) (box as HTMLInputElement).placeholder = word;
      layer.remove();
      removeEventListener("scroll", finish, true);
      removeEventListener("resize", finish);
      resolve();
    };
    if (left === 0) {
      finish();
      return;
    }
    addEventListener("scroll", finish, { capture: true, once: true });
    addEventListener("resize", finish, { once: true });
    for (const [box, word] of waits) {
      const r = box.getBoundingClientRect();
      const delay = (r.top / h) * down + (r.left / w) * across + fadeOut;
      timers.push(
        window.setTimeout(() => {
          (box as HTMLInputElement).placeholder = word;
          done();
        }, delay),
      );
    }
    for (const item of items) {
      const ghost = item.ghost;
      timers.push(
        window.setTimeout(() => {
          const out = ghost.animate(outFrames(item.roll), { duration: fadeOut, easing: "ease-in", fill: "forwards" });
          running.push(out);
          out.finished.then(() => {
            holds.get(item.host)?.cancel();
            if (item.turn.short) widen(item, running);
            const frames = inFrames(item, cyan, getComputedStyle(item.host).color);
            const write = item.host.animate(frames, { duration: writeIn, easing: settle });
            running.push(write);
            write.finished.then(done, done);
          }, done);
        }, item.turn.delay),
      );
    }
  });
}

// The old word leaves: it fades, or, for a name that rolls (the language's), it rolls up as it fades.
const outFrames = (roll: boolean): Keyframe[] =>
  roll
    ? [
        { transform: "none", opacity: 1 },
        { transform: "translateY(-60%)", opacity: 0 },
      ]
    : [{ opacity: 1 }, { opacity: 0 }];

// A control drawn as a box (a button's ground, a tab's frame): cutting it would cut the box, so only its words change.
function boxed(host: HTMLElement) {
  const style = getComputedStyle(host);
  return style.boxShadow !== "none" || !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(style.backgroundColor);
}

// The new word comes in cyan and settles to its own colour: a name that rolls comes up from below, a short label is
// written in from the left (or, on a box, comes up in place), a longer text fades in.
function inFrames(item: Item, cyan: string, color: string): Keyframe[] {
  if (item.roll)
    return [
      { transform: "translateY(60%)", opacity: 0, color: cyan },
      { transform: "none", opacity: 1, color: cyan, offset: 0.5 },
      { transform: "none", opacity: 1, color },
    ];
  if (item.turn.short && boxed(item.host))
    return [
      { webkitTextFillColor: "transparent" },
      { webkitTextFillColor: cyan, offset: 0.45 },
      { webkitTextFillColor: color },
    ];
  if (item.turn.short)
    return [
      { clipPath: "inset(0 100% 0 0)", color: cyan },
      { clipPath: "inset(0 0 0 0)", color: cyan, offset: 0.55 },
      { clipPath: "inset(0 0 0 0)", color },
    ];
  return [
    { opacity: 0, color: cyan },
    { opacity: 1, color: cyan, offset: 0.45 },
    { opacity: 1, color },
  ];
}

// A short label that is not inline slides from its old width to its new one rather than jumping, so the bar's buttons
// and the table's headings move smoothly.
function widen(item: Item, running: Animation[]) {
  const style = getComputedStyle(item.host);
  if (style.display === "inline") return;
  const now = item.host.getBoundingClientRect().width;
  if (Math.abs(now - item.snap.hostWidth) < 0.5) return;
  const frame = { boxSizing: "border-box", overflow: "hidden", whiteSpace: "nowrap" };
  running.push(
    item.host.animate(
      [
        { ...frame, width: `${item.snap.hostWidth}px` },
        { ...frame, width: `${now}px` },
      ],
      { duration: resize, easing: settle },
    ),
  );
}
