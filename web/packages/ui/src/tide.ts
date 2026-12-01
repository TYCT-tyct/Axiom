import type { Scheme } from "./preferences";

// The tide (topbar board 「潮线漫过」): the page's new look comes in under a wavy water line, rising from the bottom to go
// dark and draining downwards to go light, with a thin bright line riding the crest. It is a view transition: the old
// look is the browser's still picture of the page, the new one is the live page, cut along the line every frame, so
// every pixel is either old or new and text never passes through an unreadable grey. An open menu is part of the
// picture, so it changes with the tide. The sea icon (pref-icons.tsx) is lifted out of the picture and drawn live above
// it, so its sun sinks and its moon rises with the water. The pseudo-elements' rules are in css/base.css (data-tide).

type Transition = { ready: Promise<void>; finished: Promise<void>; skipTransition(): void };
type Starter = (update: () => void) => Transition;

const svg = "http://www.w3.org/2000/svg";
// one step of the curve's samples, its height and its length, as the board draws it (narrower on a phone)
const wave = (wide: boolean) => (wide ? { amp: 7, len: 180, step: 20 } : { amp: 5, len: 120, step: 10 });
const frames = 36;
const inOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

let running: Transition | null = null;

// The water line's height at progress t (0 to 1) across a page of height h: below the page at the start of a rise,
// above it at the start of a drain.
export function waterLevel(to: Scheme, t: number, h: number, amp: number) {
  const span = h + 2 * amp + 4;
  return to === "dark" ? h + amp + 2 - inOut(t) * span : -amp - 2 + inOut(t) * span;
}

// The part of the page that already shows the new look at progress t: below the line when it rises, above it when it
// drains. Every frame has the same number of points, so the frames between are interpolated point by point.
export function newLook(to: Scheme, t: number, w: number, h: number) {
  const { amp, len, step } = wave(w >= 600);
  const level = waterLevel(to, t, h, amp);
  const phase = t * len * 0.8;
  const line: string[] = [];
  for (let x = 0; x < w + step; x += step) {
    const at = Math.min(x, w);
    line.push(`${at}px ${(level + amp * Math.sin(((at + phase) / len) * 2 * Math.PI)).toFixed(1)}px`);
  }
  const points =
    to === "dark" ? [...line, `${w}px ${h + 40}px`, `0px ${h + 40}px`] : ["0px 0px", `${w}px 0px`, ...line.reverse()];
  return { clip: `polygon(${points.join(",")})`, level, phase, amp, len };
}

function crest(w: number, amp: number, len: number) {
  const line = document.createElementNS(svg, "svg");
  const width = w + len;
  const height = 2 * amp + 4;
  line.setAttribute("width", String(width));
  line.setAttribute("height", String(height));
  line.setAttribute("viewBox", `0 ${-amp - 2} ${width} ${height}`);
  line.setAttribute("aria-hidden", "true");
  let d = "";
  for (let x = 0; x <= width; x += 4)
    d += `${x ? "L" : "M"}${x} ${(amp * Math.sin((x / len) * 2 * Math.PI)).toFixed(2)}`;
  const path = document.createElementNS(svg, "path");
  path.setAttribute("d", d);
  path.style.fill = "none";
  path.style.stroke = "var(--tide)";
  path.style.strokeWidth = "1";
  line.append(path);
  line.style.position = "fixed";
  line.style.left = "0";
  line.style.top = "0";
  line.style.pointerEvents = "none";
  line.style.viewTransitionName = "tide-crest";
  line.dataset.tideKeep = "";
  return line;
}

// together plays animations from one clock, frame by frame: left to the browser, the cut (a clip path) and the crest (a
// transform) can be drawn on different threads, and on a busy page the bright line drifts off the water's edge.
function together(animations: Animation[], ms: number) {
  for (const animation of animations) animation.pause();
  const start = performance.now();
  const frame = (now: number) => {
    const at = Math.min(ms, now - start);
    for (const animation of animations) animation.currentTime = at;
    if (at < ms) requestAnimationFrame(frame);
    else for (const animation of animations) animation.finish();
  };
  requestAnimationFrame(frame);
}

// tide changes the page's look with apply, carried by the water over ms. Without view transitions the look changes at
// once. A tide that starts while one runs ends the first where it is.
export function tide(to: Scheme, apply: () => void, ms: number) {
  const start = (document as Document & { startViewTransition?: Starter }).startViewTransition?.bind(document);
  if (!start) {
    apply();
    return;
  }
  running?.skipTransition();
  const root = document.documentElement;
  const w = window.innerWidth;
  const h = window.innerHeight;
  root.style.setProperty("--tide-ms", `${ms}ms`);
  root.dataset.tide = "";
  const icon = [...document.querySelectorAll<HTMLElement>("[data-sea-icon]")].find((el) => el.getClientRects().length);
  if (icon) {
    icon.style.viewTransitionName = "tide-icon";
    icon.dataset.tideKeep = "";
  }
  const first = newLook(to, 0, w, h);
  const line = crest(w, first.amp, first.len);
  const transition = start(() => {
    apply();
    document.body.append(line);
  });
  running = transition;
  transition.ready.then(
    () => {
      const looks = Array.from({ length: frames + 1 }, (_, i) => newLook(to, i / frames, w, h));
      const timing = { duration: ms, easing: "linear", fill: "both" } as const;
      const cut = root.animate(
        looks.map((look) => ({ clipPath: look.clip })),
        { ...timing, pseudoElement: "::view-transition-new(root)" },
      );
      const crest = root.animate(
        looks.map((look, i) => ({
          transform: `translate(${(-look.phase).toFixed(1)}px, ${(look.level - look.amp - 2).toFixed(1)}px)`,
          opacity: i === 0 || i === frames ? 0 : 1,
        })),
        { ...timing, pseudoElement: "::view-transition-new(tide-crest)" },
      );
      together([cut, crest], ms);
    },
    () => {},
  );
  // a tide cut short by the next one leaves the icon and the page's mark to that one
  const end = () => {
    line.remove();
    if (running !== transition) return;
    running = null;
    if (icon) {
      icon.style.viewTransitionName = "";
      delete icon.dataset.tideKeep;
    }
    delete root.dataset.tide;
  };
  transition.finished.then(end, end);
}
