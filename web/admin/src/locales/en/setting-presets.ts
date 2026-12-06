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
    proofOn: "Before signing up the browser solves a {{bits}}-bit puzzle, and every extra bit doubles the work",
    proofOff: "No human check at sign-up",
    sessionKeep: {
      sum: "The console signs out after {{consoleIdle}} days unused and keeps a session at most {{consoleMax}} days; the admin signs out after {{adminIdle}} minutes idle and keeps a session at most {{adminMax}} hours.",
    },
    sessionTry: {
      // login.go: ipLimit, emailLimit, userLimit (token buckets: one attempt takes a token, the bucket refills one per window / size; a success gives back only its own)
      sum: "One IP may try {{burst}} sign-ins at once, then {{perMinute}} more come back each minute; an email keeps at most {{emailFail}} wrong passwords and is full again after 15 minutes; a user keeps at most {{codeFail}} wrong codes and is full again after an hour.",
    },
    registrationBot: {
      // register.go: registrationStarted (proofWorked), domainLimit (a bucket of burst, refilled perHour an hour; a success does not give it back)
      sum: "{{proof}}; one email domain may sign up {{burst}} accounts at once, then {{perHour}} more come back each hour.",
    },
    accountLimits: {
      sum: "Each account may have {{maxKeys}} keys and create {{perHour}} an hour; each team may have {{maxWorkspaces}} workspaces.",
    },
    spendDetection: {
      // observability/spend.go: spendAnomalyFor (the floor and the ratio, only for an account with calls in the baseline), addNewValues (a region or model with none in the baseline)
      sum: "Only for accounts with calls in the {{baseline}} hours before: an alert when the last {{window}} cost at least {{floor}} and at least {{ratio}} times the average for as long before; a new region called {{region}} times or a new model {{model}} times also reminds.",
    },
    agentExecution: {
      // accounts/agent_limits.go: Service.spendAgent (a window of grants kept per credential, on each node)
      sum: "For each operations credential on each node: {{requests}} requests and {{moneyMinute}} money operations a minute at most; {{moneyHour}} money operations and {{alerts}} alerts an hour at most.",
    },
    agentEnvelope: {
      // operations/prices.go: ProposePrice, ProposePrices (within the envelope a price change is approved; outside it the owner is asked)
      sum: "A price change by the agent within this range takes effect at once: the margin stays at {{margin}}% or more, one model moves {{change}}% or less in a UTC day (up and down added), at most {{changes}} price changes on {{models}} models a UTC day; beyond it the owner approves.",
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
    lines_one: "{{count}} line",
    lines_other: "{{count}} lines",
    noRecent: "Nobody changed it in {{days}} days",
    failed: "The recent changes could not be read: {{message}}",
    forbidden: "You may not read the audit log",
    unknownEvent: "Another change",
    // The actions the settings pages write, by the audit log's own name (kept whole as the key, as in audit-events.ts).
    // The audit log's full list is the audit page's; these few are here so a settings page does not load all of it.
    events: {
      "site_legal_document.publish": "Published a legal document",
      "rate_limit.update": "Changed a rate limit",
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
      "price_policy.update": "Changed the pricing policy",
      "site_oauth_provider.set": "Set up a third-party sign-in",
      "site_oauth_provider.delete": "Removed a third-party sign-in",
      "site_logo.update": "Changed the site's logo",
      "registration_code.create": "Made a registration code",
      "registration_code.revoke": "Revoked a registration code",
      "merchant.create": "Added a payment merchant",
      "merchant.update": "Changed a payment merchant",
      "merchant.disable": "Disabled a payment merchant",
      "alert_channel.rotate_secret": "Rotated an alert channel's signing secret",
      "operations_credential.create": "Created an operations credential",
      "operations_credential.rotate": "Rotated an operations credential",
      "operations_credential.revoke": "Revoked an operations credential",
      "operations_agent.stop": "Stopped the operations agent",
      "cap_policy.set": "Set a cap policy",
      "cap_counters.repair": "Repaired the cap counters",
      "file_parser_config.update": "Changed file parsing",
      "search_engines.update": "Changed the search engines",
      "routing.default.update": "Changed a routing default",
      "routing.presets.suspend": "Suspended routing presets",
      "routing.presets.resume": "Resumed routing presets",
      "routing.limits.update": "Changed the routing preset limits",
    },
    actor: {
      user: "A person",
      operations_agent: "Operations agent",
      system: "A system job",
      management_key: "A management key",
    },
  },
} satisfies Messages<typeof zh>;
