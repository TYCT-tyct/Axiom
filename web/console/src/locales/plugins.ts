// The plugins page's messages. The plugin cards' own text comes from the board's region; these are what the page adds.
import type { Messages } from "@axiom/ui";

export const zh = {
  pending: "待定",
  pendingNote: "插件开关还没有接上，现在只能看。",
  snippetNote:
    "网关现在接受 web、file-parser、response-healing、context-compression；别的 id 会返回 400。web 只用于对话请求。",
};

export const en: Messages<typeof zh> = {
  pending: "Coming soon",
  pendingNote: "The plugin switches are not connected yet; for now they only show.",
  snippetNote:
    "The gateway accepts web, file-parser, response-healing and context-compression today; any other id returns 400. web is for chat requests only.",
};
