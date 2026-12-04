// The motion scale (docs/frontend.md「动效」), the one place durations and curves are chosen. tokens.css holds the same
// values for stylesheets; scripts/motion.test.ts keeps the two equal. The only spring is the button's release; every other
// move arrives (appears, lands), leaves (goes away, faster than it came) or tides (changes place in view).
export const motion = {
  ms: { press: 60, hover: 120, base: 200, slow: 320, release: 450, collapse: 160 },
  ease: {
    inWater: "cubic-bezier(0.16, 1, 0.3, 1)",
    outWater: "cubic-bezier(0.4, 0, 1, 1)",
    tide: "cubic-bezier(0.65, 0, 0.35, 1)",
    spring: "cubic-bezier(0.3, 1.25, 0.55, 1)",
  },
} as const;
