import enPresets from "./en/setting-presets";
import enWords from "./en/setting-words";
import en from "./en/settings";
import zhPresets from "./zh/setting-presets";
import zhWords from "./zh/setting-words";
import zh from "./zh/settings";

// A settings page carries the words of its rows with its own (the first screen has neither), and those of its levels and
// side column.
export default {
  en: { settings: en, ...enWords, ...enPresets },
  zh: { settings: zh, ...zhWords, ...zhPresets },
};
