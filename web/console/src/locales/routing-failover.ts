// The routing page's failover card and sort cards: what the page adds to the board's own text.
import type { Messages } from "@axiom/ui";

export const zh = {
  sortTitle: "挑线路时最看重什么",
  pending: "待定",
  sortNote: "按什么挑线路现在由 key 的路由预设决定，这里还不能改。",
  unset: "还没有选超时：每次尝试最多等上游 60 秒开始响应。",
  custom: "现在的超时是 {{seconds}} 秒（经接口设置），选一个上面的值会替换它。",
  loading: "正在读取失败换线路的设置…",
  failed: "读不到失败换线路的设置。",
  retry: "重试",
  saved: "已保存，几秒内对新的请求生效。",
  saveFailed: "没有保存，请再试一次。",
  stale: "设置刚被别人改过，已载入最新的，请再改一次。",
};

export const en: Messages<typeof zh> = {
  sortTitle: "What matters most when picking a line",
  pending: "Coming soon",
  sortNote: "How a line is picked is set by the key’s routing preset for now; it can’t be changed here yet.",
  unset: "No timeout chosen: each attempt waits up to 60 seconds for the upstream to start answering.",
  custom: "The timeout is {{seconds}} seconds now (set through the API); choosing one above replaces it.",
  loading: "Reading the failover setting…",
  failed: "Couldn’t read the failover setting.",
  retry: "Retry",
  saved: "Saved. New requests follow it within seconds.",
  saveFailed: "Not saved. Please try again.",
  stale: "Someone just changed this setting. The latest is loaded; please make your change again.",
};
