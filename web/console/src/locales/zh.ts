// The console's messages in Chinese, the source every other language follows.
import { zh as login } from "@axiom/login/messages";
import { core } from "./core-zh";
import { pages } from "./pages";

export const initial = { ...core, ...pages.zh };

// The complete catalog is for font tooling (scripts/fonts/sources.json); the app imports only core-zh.ts and core-en.ts (the pages add theirs, lazy/), while
// @axiom/login registers its own "login" namespace when a sign-in page mounts.
export default /* @__PURE__ */ Object.assign({}, initial, login);
