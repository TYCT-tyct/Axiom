import { describe, expect, it } from "vitest";
import { diffOutlines, type Outline } from "../e2e/design/structure.ts";
import type { Kept } from "../e2e/design/structure-kept.ts";

const outline = (parts: Partial<Outline> = {}): Outline => ({
  title: ["用户"],
  tabs: ["用户", "账户"],
  columns: ["名称", "对象"],
  options: [],
  buttons: ["新建"],
  sections: [],
  fields: [],
  switches: [],
  ...parts,
});
const entry = (item: string): Kept => ({ view: "users:users", item, kind: "kept", basis: "test" });

describe("diffOutlines", () => {
  it.each([
    ["identical", outline(), outline(), [], []],
    ["a missing column", outline(), outline({ columns: ["名称"] }), [], ["缺少列「对象」"]],
    ["an extra button", outline(), outline({ buttons: ["新建", "导出"] }), [], ["多出按钮「导出」"]],
    ["a missing switch", outline({ switches: ["周包 在售"] }), outline(), [], ["缺少开关「周包 在售」"]],
    [
      "a renamed tab",
      outline(),
      outline({ tabs: ["用户", "账号"] }),
      [],
      ["页签不同：看板 用户｜账户，页面 用户｜账号"],
    ],
    [
      "columns in another order",
      outline(),
      outline({ columns: ["对象", "名称"] }),
      [],
      ["列顺序不同：看板 名称｜对象，页面 对象｜名称"],
    ],
    ["a kept entry", outline(), outline({ columns: ["名称"] }), [entry("缺少列「对象」")], []],
    ["a stale kept entry", outline(), outline(), [entry("缺少列「对象」")], ["豁免条目没有对应的差异：缺少列「对象」"]],
  ])("%s", (_, board, page, kept, expected) => {
    expect(diffOutlines(board, page, kept)).toEqual(expected);
  });
});
