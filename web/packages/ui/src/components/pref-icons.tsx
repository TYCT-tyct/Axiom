import { useId } from "react";
import s from "./pref-icons.module.css";

// SeaIcon is the theme's icon (topbar board 「日落入海」): it shows the look the page is in, the sun above the sea in
// light and the moon in dark. As the look changes the sun sinks and the moon rises, timed to the tide (--tide-ms, set by
// tide.ts), which lifts the icon out of its picture so it is seen moving above the water.
export function SeaIcon({ dark, size = 20 }: { dark: boolean; size?: number }) {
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
      strokeWidth="1.5"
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

// Globe is the language's icon. Its meridians are four lines a quarter-globe apart, so moving them one step
// (rewrite.ts turns them when the language changes) looks like the globe turning and leaves it as it was.
export function Globe({ size = 16 }: { size?: number }) {
  const clip = useId();
  return (
    <svg
      className={s.globe}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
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
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {looks[look]}
    </svg>
  );
}
