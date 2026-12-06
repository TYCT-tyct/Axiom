// The console's messages the shell and the first page need, in Chinese: what loads with the first screen. The other
// pages' words are loaded with the pages (lazy/), and initial in ./zh holds them all, for the types and the font tooling.
import { zh as announcements } from "./announcements";
import { zh as inbox } from "./inbox";
import { zh as overviewBoard } from "./overview";
import { zh as shell } from "./shell";

export const core = {
  announcements,
  forbiddenHint: "请联系工作区的管理员。",

  shell,
  nav: {
    models: "模型与价格",
    overview: "概览",
    usage: "用量",
    keys: "API Keys",
    providerKeys: "供应商 key",
    plugins: "插件",
    observe: "可观测",
    routingPresets: "路由预设",
    calls: "调用记录",
    balance: "余额",
    redeem: "兑换",
    orders: "订单",
    statement: "额度流水",
    notifications: "通知",
    preferences: "外观和语言",
    settings: "设置",
    security: "账户与安全",
    managementKeys: "管理 Key",
    requestPresets: "命名预设",
  },
  overview: {
    ...overviewBoard,
    description: "余额、本月花费、key 和最近的报错。",
    balanceDetails: "查看明细",
    monthNote: "按 UTC 自然月统计",
    all: "全部",
    noKeys: "还没有 key",
    createFirst: "创建第一个 key",
    errorsUnavailable: "当前服务节点暂不支持最近报错查询",
    recentErrors: "最近的报错",
    noErrors: "最近的调用没有报错",
    callStatus: { ok: "成功", retry: "换过线路", fail: "失败", cancelled: "已取消" },
    balanceAvailable: "可用余额",
  },
  inbox,
};
