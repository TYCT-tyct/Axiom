import { en as login } from "@axiom/login/messages";
import type { Messages } from "@axiom/ui";
import { core } from "./core-en";
import { pages } from "./pages";
import type { initial as zhInitial } from "./zh";

export const initial = { ...core, ...pages.en } satisfies Messages<typeof zhInitial>;

export default /* @__PURE__ */ Object.assign({}, initial, login);
