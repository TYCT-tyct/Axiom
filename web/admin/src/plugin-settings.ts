import type { SettingEntry } from "./settings-registry";

// The file parser's two rows, on the plugins page's 文件解析 tab (adPg_plugins in the board): the Docling serve it sends
// files to and the key it takes. One write; the key is write-only.
export const pluginSettings = {
  "parser.url": {
    page: "plugins",
    operation: "setFileParserSettings",
    label: "setting.parser.url",
    detail: "setting.parser.urlDetail",
  },
  "parser.key": {
    page: "plugins",
    operation: "setFileParserSettings",
    secret: true,
    label: "setting.parser.key",
    detail: "setting.parser.keyDetail",
  },
} as const satisfies Record<string, SettingEntry>;
