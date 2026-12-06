import type { Messages } from "@axiom/ui";
import { en as announcements } from "./announcements";
import type { core as zhCore } from "./core-zh";
import { en as inbox } from "./inbox";
import { en as overviewBoard } from "./overview";
import { en as shell } from "./shell";

export const core = {
  announcements,
  forbiddenHint: "Ask an admin of the workspace if you need it.",

  shell,
  nav: {
    models: "Models & prices",
    overview: "Overview",
    usage: "Usage",
    keys: "API keys",
    providerKeys: "Provider keys",
    plugins: "Plugins",
    observe: "Observability",
    routingPresets: "Routing presets",
    calls: "Calls",
    balance: "Balance",
    redeem: "Redeem",
    orders: "Orders",
    statement: "Statement",
    notifications: "Notifications",
    preferences: "Appearance and language",
    settings: "Settings",
    security: "Account & security",
    managementKeys: "Management keys",
    requestPresets: "Request presets",
  },
  overview: {
    ...overviewBoard,
    description: "Your balance, this month’s spending, keys and recent errors.",
    balanceDetails: "See details",
    monthNote: "Counted by UTC calendar month",
    all: "All",
    noKeys: "No keys yet",
    createFirst: "Create your first key",
    errorsUnavailable: "Recent errors unavailable on this server",
    recentErrors: "Recent errors",
    noErrors: "No errors in your latest calls",
    callStatus: { ok: "OK", retry: "Fell back", fail: "Failed", cancelled: "Cancelled" },
    balanceAvailable: "Available balance",
  },
  inbox,
} satisfies Messages<typeof zhCore>;
