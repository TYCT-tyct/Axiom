import enRouting from "./en/routing-presets";
import enSources from "./en/source-classes";
import settings from "./settings";
import suppliers from "./suppliers";
import zhRouting from "./zh/routing-presets";
import zhSources from "./zh/source-classes";

// The routing page's own words, with the settings' it shows (the limits) and those of the upstream views its by-model tab
// is made of.
export default {
  en: { ...settings.en, ...suppliers.en, routingPresets: enRouting, sourceClasses: enSources },
  zh: { ...settings.zh, ...suppliers.zh, routingPresets: zhRouting, sourceClasses: zhSources },
};
