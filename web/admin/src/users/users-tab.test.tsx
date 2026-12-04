// @vitest-environment jsdom
import { useFormat } from "@axiom/ui";
import { useTranslation } from "react-i18next";
import { expect, it } from "vitest";
import { renderInDom } from "../test-dom";
import type { User } from "./user-list";
import { userColumns } from "./users-tab";

const base: User = {
  id: "user_01m908akc7f9qa34gyhpqyqhha",
  account_id: "acct_01m908akc7f9qa34gyhpqyqhha",
  site_id: "site_01m908aebmf1prvegkx0mnkqme",
  email: "alice@example.com",
  status: "active",
  tier: { id: "tier_01m908ap1sfk7b3fv78vkz9y6h", name: "Default" },
  mfa_enabled: false,
  created_at: "2026-11-01T00:00:00Z",
};

// The cells of one row of the users table, each in its own element named by its column.
function Row({ user }: { user: User }) {
  const { t } = useTranslation();
  const columns = userColumns(t, useFormat());
  return (
    <>
      {columns.map((column) => (
        <div key={column.key} data-column={column.key}>
          {column.cell(user)}
        </div>
      ))}
    </>
  );
}

async function cells(user: User) {
  const { container, unmount } = await renderInDom(<Row user={user} />);
  const text = Object.fromEntries(
    [...container.querySelectorAll("[data-column]")].map((cell) => [
      cell.getAttribute("data-column"),
      cell.textContent,
    ]),
  );
  await unmount();
  return text;
}

// A user is shown by name over their email (after the avatar's initial), with their account's money, when they were
// last active and their roles by the names the role table uses; what a node does not give, or a user does not have, is
// a dash.
it.each([
  [
    "a named user with money and roles",
    {
      ...base,
      display_name: "Alice Liddell",
      balance: { amount: "1500000000000", currency: "USD" },
      spent_this_month: { amount: "2500000000", currency: "USD" },
      last_active_at: "2026-11-23T09:12:00Z",
      platform_roles: ["admin", "support"],
    },
    { user: "AAlice Liddellalice@example.com", balance: "$1,500.00", spent: "$2.50", roles: "Admin, Support" },
  ],
  ["a user of an older node", base, { user: "Aalice@example.com", balance: "—", spent: "—", active: "—", roles: "—" }],
  [
    "a user whose sign-in is off and who holds a role no table names",
    { ...base, display_name: "Bob", sign_in_disabled: true, platform_roles: ["auditor"] },
    { user: expect.stringMatching(/^BBob.+alice@example\.com$/), roles: "auditor" },
  ],
] as const)("%s", async (_, user, want) => {
  expect(await cells(user as User)).toMatchObject(want);
});
