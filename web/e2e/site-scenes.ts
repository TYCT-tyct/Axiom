import type { Page } from "@playwright/test";
import { apps } from "./apps.ts";
import { mockConsole, signedInAs } from "./console-api.ts";
import type { MockData } from "./mock.ts";
import { pageHeading } from "./page-heading.ts";
import type { Scene, Suite } from "./scene.ts";

// The screens of the website. Its first screen asks the API for nothing; the console's mocks answer what else it might.
const home: Scene = {
  name: "home",
  signedIn: false,
  open: async (page) => {
    await page.goto(apps[0].url);
    await pageHeading(page);
  },
};

const models: Scene = {
  name: "models",
  signedIn: false,
  open: async (page) => {
    await page.goto(`${apps[0].url}models`);
    // the loaded list: a model's own link inside the page's main region (the loading state has only the title)
    await page.getByRole("main").locator('a[href^="/models/"]').first().waitFor();
  },
};

// The same list for a member: the bar's console button and avatar, and the list's switch for the models they have used.
const modelsSignedIn: Scene = { ...models, name: "models-signed-in", signedIn: true };

// A model's page: the first of the list's, opened from it.
const modelPage: Scene = {
  name: "model",
  signedIn: false,
  open: async (page) => {
    await models.open(page);
    await page.getByRole("main").locator('a[href^="/models/"]').first().click();
    await page.getByRole("heading", { level: 1 }).waitFor();
  },
};

export const siteSuite: Suite = {
  app: "site",
  scenes: [home, models, modelsSignedIn, modelPage],
  prepare: async (page: Page, scene: Scene, data: MockData = "usual") => {
    const state = await mockConsole(page, data);
    if (scene.signedIn) signedInAs(state);
    return state;
  },
  brands: [],
};
