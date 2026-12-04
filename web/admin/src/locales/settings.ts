import enEvents from "./en/audit-events";
import enPresets from "./en/setting-presets";
import enWords from "./en/setting-words";
import en from "./en/settings";
import zhEvents from "./zh/audit-events";
import zhPresets from "./zh/setting-presets";
import zhWords from "./zh/setting-words";
import zh from "./zh/settings";

// A settings page carries the words of its rows with its own (the first screen has neither), those of its levels and
// side column, and the audit log's names for actions, which the column's 最近的修改 reads.
export default {
  en: { settings: en, ...enWords, ...enPresets, auditEvents: enEvents },
  zh: { settings: zh, ...zhWords, ...zhPresets, auditEvents: zhEvents },
};
