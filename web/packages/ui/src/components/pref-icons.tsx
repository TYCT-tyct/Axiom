import { useId } from "react";
import s from "./pref-icons.module.css";

// The icons drawn on a 24 grid are thinned by their shown size so that they read as thick as the 20 grid's 1.5 stroke
// (the 2026-12-04 icon rules): 1.8 at 16 and 20 pixels, 2 at 14, 1.25 at the 12 pixel chevron. The 20 and 16 grids' own icons
// (Glyph, Icon) stay at 1.5.
const stroke24 = { 12: 1.25, 14: 2, 16: 1.8, 20: 1.8 } as const;
type Size24 = keyof typeof stroke24;
export const strokeFor24 = (size: Size24) => stroke24[size];

// SeaIcon is the theme's icon (topbar board 「日落入海」): it shows the look the page is in, the sun above the sea in
// light and the moon in dark. As the look changes the sun sinks and the moon rises, timed to the tide (--tide-ms, set by
// tide.ts), which lifts the icon out of its picture so it is seen moving above the water.
export function SeaIcon({ dark, size = 20 }: { dark: boolean; size?: 16 | 20 }) {
  const sky = useId();
  return (
    <svg
      className={s.sea}
      data-dark={dark || undefined}
      data-sea-icon=""
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeFor24(size)}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <defs>
        <clipPath id={sky}>
          <rect width="24" height="16" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${sky})`}>
        <g className={s.sun}>
          <circle cx="12" cy="10" r="3.5" />
          <path d="M12 3.2v1.3M5.4 10h1.3M17.3 10h1.3M7.3 5.3l.9.9M16.7 5.3l-.9.9" />
        </g>
        <g className={s.moon}>
          <path d="M14.2 6.3a4.2 4.2 0 1 0 0 7.4a3.6 3.6 0 0 1 0-7.4z" />
        </g>
      </g>
      <path d="M3 16h18" />
      <path className={s.glint} d="M9 19.2h6M10.8 21.8h2.4" />
    </svg>
  );
}

// Globe is the language's icon; under a hovered control (--icon-hover) it turns 24 degrees. Its meridians are four lines a quarter-globe apart, so moving them one step
// (rewrite.ts turns them when the language changes) looks like the globe turning and leaves it as it was.
export function Globe({ size = 16 }: { size?: 16 | 20 }) {
  const clip = useId();
  return (
    <svg
      className={s.globe}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeFor24(size)}
      strokeLinecap="round"
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clip}>
          <circle cx="12" cy="12" r="9" />
        </clipPath>
      </defs>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <g clipPath={`url(#${clip})`}>
        <g data-globe-meridians="">
          <ellipse cx="-6" cy="12" rx="4.2" ry="9" />
          <ellipse cx="3" cy="12" rx="4.2" ry="9" />
          <ellipse cx="12" cy="12" rx="4.2" ry="9" />
          <ellipse cx="21" cy="12" rx="4.2" ry="9" />
        </g>
      </g>
    </svg>
  );
}

// The appearance switch's small icons: half a sun on the horizon for the system's, the sun, the moon.
const looks = {
  system: (
    <>
      <path d="M7.5 15a4.5 4.5 0 0 1 9 0" />
      <path d="M12 6.5V8M5 10l1 1M19 10l-1 1M3 19h18" />
    </>
  ),
  light: (
    <>
      <circle cx="12" cy="11" r="4" />
      <path d="M12 3v1.5M4.5 11H6M18 11h1.5M3 19h18" />
    </>
  ),
  dark: (
    <>
      <path d="M14.5 6a5 5 0 1 0 0 9a4.2 4.2 0 0 1 0-9z" />
      <path d="M3 19h18" />
    </>
  ),
};

export function LookIcon({ look }: { look: keyof typeof looks }) {
  return (
    <svg
      className={s.look}
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeFor24(14)}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {looks[look]}
    </svg>
  );
}
