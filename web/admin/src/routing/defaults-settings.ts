import type { SettingEntry } from "../settings-registry";

// The routing page's 默认与上限 rows: the preset each layer's new keys take, the switch that suspends presets, and how
// many presets each layer may hold (adPg_routing0 in the board). Each is its own operation but the limits, which are one
// record.
const limit = <K extends string>(key: K) =>
  ({
    page: "routing",
    operation: "setRoutingPresetLimits",
    plain: true,
    label: `setting.routing.${key}`,
  }) as const;
const limitWith = <K extends string>(key: K) => ({ ...limit(key), detail: `setting.routing.${key}Detail` }) as const;

export const routingSettings = {
  "routing.platformDefault": {
    page: "routing",
    operation: "setPlatformRoutingDefault",
    label: "setting.routing.platformDefault",
    detail: "setting.routing.platformDefaultDetail",
  },
  "routing.siteDefault": {
    page: "routing",
    operation: "setSiteRoutingDefault",
    label: "setting.routing.siteDefault",
    detail: "setting.routing.siteDefaultDetail",
  },
  "routing.paused": {
    page: "routing",
    operation: "setRoutingPresetSuspension",
    plain: true,
    risk: "access",
    label: "setting.routing.paused",
    detail: "setting.routing.pausedDetail",
  },
  "routing.platformActive": limit("platformActive"),
  "routing.platformTotal": limitWith("platformTotal"),
  "routing.siteActive": limit("siteActive"),
  "routing.siteTotal": limit("siteTotal"),
  "routing.accountActive": limit("accountActive"),
  "routing.accountTotal": limit("accountTotal"),
  "routing.workspaceActive": limit("workspaceActive"),
  "routing.workspaceTotal": limit("workspaceTotal"),
  "routing.kept": limitWith("kept"),
  "routing.globalPresets": limitWith("globalPresets"),
  "routing.globalBytes": limitWith("globalBytes"),
} as const satisfies Record<string, SettingEntry>;
