import type { Messages } from "@axiom/ui";
import type zh from "../zh/settings-pages";

export default {
  site: {
    brand: "Brand",
    brandLede: "How people see the site on the sign-in page, in the console and in emails",
    billing: "Billing and display",
    help: "Help links",
    actions: "Admin changes",
    actionsLede: "Whether the changes administrators make leave a reason, for the whole platform",
    helpLede: "Where the console's help menu and the website footer lead",
    about: "About",
    id: "Site ID",
    idDetail: "Needed when you contact support or connect an operations agent",
    copyId: "Copy the site ID",
  },
  signIn: {
    domain: "Domain and passkeys",
    providers: "Third-party sign-in",
    providersLede: "People can sign in with these accounts directly; an account is made the first time",
  },
  registration: {
    entry: "Sign-up",
    bot: "Preventing bulk sign-up",
    domains: "Email domains",
    domainsLede: "Limit bulk sign-ups from one domain, or allow only the emails of given domains",
    codes: "Registration codes",
    codesLede: "When sign-up is invite only, a valid code is needed to register",
  },
  sessions: {
    keep: "How long a sign-in lasts",
    attempts: "Sign-in attempt limits",
    attemptsLede: "Too many attempts from one source are refused for a while",
  },
  limits: {
    account: "Default limits of an account",
    keys: "Keys",
    workspaces: "Workspaces",
  },
  payments: {
    top: "Top-ups",
  },
  mail: {
    service: "Mail service",
    serviceLede: "Verification codes, balance reminders, alerts and plan-expiry notices are all sent from here",
  },
  gateway: {
    reserve: "Credit reserve",
    reserveLede: "Before a request ends, part of the credit is frozen so a balance is not overspent",
    probes: "Quality checks",
    probesLede: "Real requests check every endpoint now and then, so a swapped or downgraded model is found",
    log: "Usage log",
  },
  agent: {
    approvals: "See approvals",
    execution: "Execution limits",
    range: "Price range",
    rangeLede: "A sale price the agent proposes has to fall within this range",
  },
} satisfies Messages<typeof zh>;
