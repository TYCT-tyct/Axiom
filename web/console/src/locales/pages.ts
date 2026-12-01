// Every page's messages in the catalog's shape, in each language: what the pages add to the first screen's (core-zh.ts)
// as their code loads (lazy/). The complete catalog is for the types, the tests and the font tooling.
import { en as balancePagesEn, zh as balancePagesZh } from "./balance-pages";
import { en as callsBoardEn, zh as callsBoardZh } from "./calls";
import { en as callsListEn, zh as callsListZh } from "./calls-list";
import { en as deactivationEn, zh as deactivationZh } from "./deactivation";
import { en as keysEn, zh as keysZh } from "./keys";
import { en as notificationsEn, zh as notificationsZh } from "./notifications";
import { en as observeEn, zh as observeZh } from "./observe";
import { en as pluginsEn, zh as pluginsZh } from "./plugins";
import { en as providerKeysEn, zh as providerKeysZh } from "./provider-keys";
import { en as receiptEn, zh as receiptZh } from "./receipt";
import { en as requestPresetsEn, zh as requestPresetsZh } from "./request-presets";
import { en as routingFailoverEn, zh as routingFailoverZh } from "./routing-failover";
import { en as routingPresetsEn, zh as routingPresetsZh } from "./routing-presets";
import { en as securityEn, zh as securityZh } from "./security";
import { en as settingsEn, zh as settingsZh } from "./settings";
import { en as statementEn, zh as statementZh } from "./statement";
import { en as usageBoardEn, zh as usageBoardZh } from "./usage";
import { en as workspacesEn, zh as workspacesZh } from "./workspaces";

export const pages = {
  zh: {
    callsBoard: callsBoardZh,
    usageBoard: usageBoardZh,
    ...balancePagesZh,
    settings: settingsZh,
    deactivation: deactivationZh,
    receipt: receiptZh,
    notifications: notificationsZh,
    statement: statementZh,
    keys: keysZh,
    providerKeys: providerKeysZh,
    plugins: pluginsZh,
    observe: observeZh,
    workspaces: workspacesZh,
    routingPresets: routingPresetsZh,
    routingFailover: routingFailoverZh,
    requestPresets: { copy: requestPresetsZh },
    calls: callsListZh,
    security: securityZh,
  },
  en: {
    callsBoard: callsBoardEn,
    usageBoard: usageBoardEn,
    ...balancePagesEn,
    settings: settingsEn,
    deactivation: deactivationEn,
    receipt: receiptEn,
    notifications: notificationsEn,
    statement: statementEn,
    keys: keysEn,
    providerKeys: providerKeysEn,
    plugins: pluginsEn,
    observe: observeEn,
    workspaces: workspacesEn,
    routingPresets: routingPresetsEn,
    routingFailover: routingFailoverEn,
    requestPresets: { copy: requestPresetsEn },
    calls: callsListEn,
    security: securityEn,
  },
};
