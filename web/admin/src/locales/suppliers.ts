import enSettings from "./en/setting-presets";
import en from "./en/suppliers";
import enUpstream from "./en/upstream";
import enBase from "./en/upstream-base-price";
import enChannel from "./en/upstream-channel";
import zhSettings from "./zh/setting-presets";
import zh from "./zh/suppliers";
import zhUpstream from "./zh/upstream";
import zhBase from "./zh/upstream-base-price";
import zhChannel from "./zh/upstream-channel";

// The words of 上游 and a channel's page: the supplier dialogs they keep, and the upstream views.
export default {
  en: { rail: enSettings.rail, suppliers: en, upstream: { ...enUpstream, ...enChannel, ...enBase } },
  zh: { rail: zhSettings.rail, suppliers: zh, upstream: { ...zhUpstream, ...zhChannel, ...zhBase } },
};
