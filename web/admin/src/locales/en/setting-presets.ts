import type { Messages } from "@axiom/ui";
import type zh from "../zh/setting-presets";

export default {
  presets: {
    level: { loose: "Loose", recommended: "Recommended", strict: "Strict", custom: "Custom" },
    adjust: "Adjust one by one",
    expand: "Show",
    collapse: "Hide",
    changed_one: "{{count}} changed, not submitted",
    changed_other: "{{count}} changed, not submitted",
    differs_one: "{{count}} differs from recommended",
    differs_other: "{{count}} differ from recommended",
    items_one: "{{count}} setting",
    items_other: "{{count}} settings",
    recommended: "Recommended {{value}}",
    useRecommended: "Use recommended",
    incomplete: "One of the values is not right; this updates once it is fixed.",
    hourly: "Every hour",
    every: "Every {{duration}}",
    proofOn: "Before signing up the browser solves a {{bits}}-bit puzzle, and every extra bit doubles the work",
    proofOff: "No human check at sign-up",
    sessionKeep: {
      sum: "The console signs out after {{consoleIdle}} days unused and keeps a session at most {{consoleMax}} days; the admin signs out after {{adminIdle}} minutes idle and keeps a session at most {{adminMax}} hours.",
    },
    sessionTry: {
      sum: "One IP may try {{perMinute}} sign-ins a minute and {{burst}} in a short time; an email that gets the password wrong {{emailFail}} times in a row, or a user who gets the code wrong {{codeFail}} times in a row, is held back for a while.",
    },
    registrationBot: {
      sum: "{{proof}}; one email domain may sign up {{perHour}} accounts an hour and {{burst}} in a short time.",
    },
    accountLimits: {
      sum: "Each account may have {{maxKeys}} keys and create {{perHour}} an hour; each team may have {{maxWorkspaces}} workspaces.",
    },
    gatewayHold: {
      sum: "A request with no output limit first reserves {{tokens}} tokens of credit; once its output passes that, it is let run {{overshoot}} seconds more at most.",
    },
    gatewayProbe: {
      sum: "{{every}} each endpoint is checked again, and a failed one is tested again after {{retry}}; at most {{budget}} tests an hour, {{concurrency}} at a time, each waiting {{base}} seconds at most; a result expires after {{maxAge}} hours.",
    },
    spendDetection: {
      sum: "For an account that spends over {{floor}}, an alert goes out when the last {{window}} cost {{ratio}} times the average of the {{baseline}} hours before; a call from a new region {{region}} times, or to a new model {{model}} times, also reminds.",
    },
    agentExecution: {
      sum: "The operations agent may send {{requests}} requests and make {{moneyMinute}} money operations a minute; {{moneyHour}} money operations and {{alerts}} alerts an hour.",
    },
    agentEnvelope: {
      sum: "After a price change the margin may not fall under {{margin}}%; one model's price moves {{change}}% a day at most; at most {{changes}} price changes a day, on {{models}} models.",
    },
  },
  rail: {
    label: "This page's settings",
    page: "This page",
    pending: "Not submitted",
    none: "None",
    recent: "Recent changes",
    allChanges: "All of the audit log",
    changedCount_one: "{{count}} changed",
    changedCount_other: "{{count}} changed",
    items_one: "{{count}} setting",
    items_other: "{{count}} settings",
    noRecent: "Nobody changed it in {{days}} days",
    failed: "The recent changes could not be read: {{message}}",
    forbidden: "You may not read the audit log",
    unknownEvent: "Another change",
    // The actions the settings pages write, by the audit log's own name (kept whole as the key, as in audit-events.ts).
    // The audit log's full list is the audit page's; these few are here so a settings page does not load all of it.
    events: {
      "site_system.update": "Changed the site's details",
      "site_brand.update": "Changed the site's brand",
      "site_settings.update": "Changed the site's settings",
      "admin_settings.update": "Changed the admin action settings",
      "site_sign_in.update": "Changed the sign-in methods",
      "site_registration.update": "Changed the registration settings",
      "site_login_limits.update": "Changed the login protection",
      "site_key_limits.update": "Changed the site's key limits",
      "site_workspace_limit.update": "Changed the site's workspace limit",
      "payment_settings.update": "Changed the top-up settings",
      "billing.top_up_buffer.update": "Changed the top-up buffer",
      "smtp_config.update": "Changed the mail settings",
      "segment_settings.update": "Changed the segment settings",
      "probe_settings.update": "Changed the quality check settings",
      "retention.update": "Changed how long records are kept",
      "alert_configuration.update": "Changed the alert rules",
      "agent_limits.set": "Set the operations agent's limits",
      "price_envelope.set": "Set a price envelope",
    },
    actor: {
      user: "A person",
      operations_agent: "Operations agent",
      system: "A system job",
      management_key: "A management key",
    },
  },
} satisfies Messages<typeof zh>;
