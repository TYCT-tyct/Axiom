import { expect, type Page, test } from "@playwright/test";
import { open } from "./admin-page.ts";
import { apps } from "./apps.ts";
import { mockConsole } from "./console-api.ts";

// Every shared control on one page of each app draws its own box. @axiom/ui components may take their look from the
// AxApp board sheet, which only the console and the admin shells load: a page that mounts a component without it, or
// a component whose own module stopped drawing it, renders the control as the browser's bare element, while every check
// of what the control says still passes. The design comparison (design.spec.ts) would see it but does not run in CI.
//
// A control counts as unstyled when its box (display, padding, border, corners, fill, shadow) is exactly that of a bare
// element of the same kind placed beside it, so base.css's reset counts as the browser's.

const controls = [
  "button",
  ".btn", // ActionButton drawn as a link
  "[role=radiogroup]",
  "[role=tablist]",
  "[role=tab]",
  "select",
  "textarea",
  // a slider's look is on its track and thumb, which a box comparison cannot see
  "input:not([type=hidden], [type=radio], [type=checkbox], [type=range])",
].join(", ");

async function unstyled(page: Page) {
  return page.locator(controls).evaluateAll((elements) => {
    const box = [
      "display",
      "padding-top",
      "padding-left",
      "border-top-width",
      "border-top-style",
      "border-top-left-radius",
      "background-color",
      "background-image",
      "box-shadow",
    ];
    const look = (element: Element) => {
      const style = getComputedStyle(element);
      return box.map((name) => style.getPropertyValue(name)).join("|");
    };
    return elements.flatMap((element) => {
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0 || !element.parentElement) {
        return [];
      }
      const twin = document.createElement(element.tagName);
      const type = element.getAttribute("type");
      if (type) {
        twin.setAttribute("type", type);
      }
      const role = element.getAttribute("role");
      if (role) {
        twin.setAttribute("role", role);
      }
      element.parentElement.append(twin);
      const same = look(twin) === look(element);
      twin.remove();
      if (!same) {
        return [];
      }
      const name = (element.getAttribute("aria-label") || element.textContent || "").trim().slice(0, 40);
      return [`<${element.tagName.toLowerCase()} class="${element.getAttribute("class") ?? ""}"> ${name}`];
    });
  });
}

const [site, , admin] = apps;
const pages: { name: string; visit: (page: Page) => Promise<void> }[] = [
  {
    name: "the website's home",
    visit: async (page) => {
      await page.goto(site.url);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    },
  },
  {
    name: "the models list",
    visit: async (page) => {
      await mockConsole(page);
      await page.goto(`${site.url}models`);
      await expect(page.getByRole("heading", { level: 1, name: "模型", exact: true })).toBeVisible();
      await expect(page.getByRole("radiogroup", { name: "排序" })).toBeVisible();
    },
  },
  {
    name: "a model's page",
    visit: async (page) => {
      await mockConsole(page);
      await page.goto(`${site.url}models`);
      await page.locator('main a[href^="/models/"]').first().click();
      await expect(page.getByRole("button", { name: "加入对比" })).toBeVisible();
    },
  },
  {
    name: "the console's overview",
    visit: async (page) => {
      await mockConsole(page);
      await page.goto("/console/");
      await expect(page.locator("main h1")).toBeVisible();
    },
  },
  {
    name: "the admin's dashboard",
    visit: async (page) => {
      await open(page, new URL("/", admin.url).href);
      await expect(page.locator("main h1")).toBeVisible();
    },
  },
];

for (const { name, visit } of pages) {
  test(`every control on ${name} draws its own box`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await visit(page);
    await expect(page.locator(controls).first()).toBeVisible();
    expect(await unstyled(page)).toEqual([]);
  });
}
