import { expect, type Page, test } from "@playwright/test";
import { apps } from "./apps.ts";
import { collectErrors, guestSessionErrors } from "./collect-errors.ts";
import { mockConsole } from "./console-api.ts";
import {
  delivered,
  departOnly,
  expectMovingNow,
  hang,
  loop,
  open,
  pause,
  pauseAhead,
  place,
  running,
  screenChunk,
  scrollTo,
  seaFrame,
  sections,
  setHidden,
  shown,
  siteSignIn,
} from "./fx-helpers.ts";
import { pageHeading } from "./page-heading.ts";

// The website's first-screen effects on the shared frame loop (port design §8.2, docs/frontend.md「动效运行时」): the sea
// and its entrance, and the language's decode and the theme's dive. The loop exposes its state on window.axiomFx (frames
// run since it last started, owners, whether it holds listeners); the cases read it rather than time anything. That
// the loop forgets everything when its last owner leaves (a component unmounted) is packages/fx's own test: the
// website has no client route to leave the first screen by.

const sea = /\/assets\/sea-[\w-]+\.js$/;
const prefs = /\/assets\/prefs-[\w-]+\.js$/;

// The page's policy violations, as the page reports them.
async function watchPolicy(page: Page) {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { policy: string[] }).policy = seen;
    document.addEventListener("securitypolicyviolation", (e) => seen.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  return () => page.evaluate(() => (window as unknown as { policy: string[] }).policy);
}

const entrance = (page: Page) => seaFrame(page).getAttribute("data-enter");

test("the effects' code is not asked for before the first screen is drawn, and the entrance runs on the loop", async ({
  page,
}) => {
  const asked: { painted: boolean; heading: boolean }[] = [];
  await page.route(sea, async (route) => {
    asked.push(
      await page.evaluate(() => ({
        painted: performance.getEntriesByName("first-contentful-paint").length > 0,
        heading: (document.querySelector("h1")?.getBoundingClientRect().height ?? 0) > 0,
      })),
    );
    await route.continue();
  });
  const prefsAsked: string[] = [];
  page.on("request", (request) => {
    if (prefs.test(request.url())) prefsAsked.push(request.url());
  });
  await open(page);
  await running(page);
  expect(asked).toEqual([{ painted: true, heading: true }]);
  // the tide rises once and is over, while the sea goes on
  await expect.poll(() => entrance(page)).toBe("done");
  const after = (await loop(page)).frames;
  await expect.poll(async () => (await loop(page)).frames).toBeGreaterThan(after);
  // the switches' effects load only when one is used
  expect(prefsAsked).toEqual([]);
});

test("the sea rests only while the tab is hidden, and plays behind every screen", async ({ page }) => {
  await page.clock.install();
  await open(page);
  await running(page);

  await setHidden(page, true);
  const hidden = (await loop(page)).frames;
  await pause(page);
  expect(await loop(page)).toMatchObject({ frames: hidden, pending: false });
  await setHidden(page, false);
  await expect.poll(async () => (await loop(page)).frames).toBeGreaterThan(hidden);

  // the sea is the whole page's background, as on the board: it goes on below the first screen and on the seabed
  for (const at of [0.5, 1]) {
    await page.evaluate((at) => {
      const scroller = document.querySelector(".hs") as HTMLElement;
      scroller.scrollTop = (scroller.scrollHeight - scroller.clientHeight) * at;
    }, at);
    await expectMovingNow(page, page.locator(".tr > canvas.sea:not(.cover)"));
  }
});

test("a sea that fails to load leaves the page working, with no unhandled error", async ({ page }) => {
  const errors = collectErrors(page);
  const guest = guestSessionErrors(page);
  await page.route(sea, (route) => route.fulfill({ status: 404, body: "" }));
  const failed = page.waitForResponse(sea);
  await open(page);
  await failed;
  await pause(page);
  // the browser reports the missing file itself; nothing else may go wrong
  expect(errors.filter((error) => !error.includes("404"))).toEqual([]);
  await page.getByRole("banner").getByRole("button", { name: "简体中文" }).click();
  await page.getByRole("option", { name: /English/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("One key for every model");
  // the page now differs from the browser's Chinese, so the browser's language bubble reads the session, which
  // answers a guest 401; the browser reports that response itself, and only that one is let through
  expect(guest(errors.filter((error) => !error.includes("404")))).toEqual([]);
});

test("the language decodes in and the theme dives, each kept on reload, with no policy violation", async ({ page }) => {
  const violations = await watchPolicy(page);
  await page.emulateMedia({ colorScheme: "light" });
  await open(page);
  await running(page);
  const decode = page.locator("canvas.scramble[data-on]");

  await page.getByRole("banner").getByRole("button", { name: "简体中文" }).click();
  await page.getByRole("combobox").fill("eng");
  await page.getByRole("combobox").press("Enter");
  await expect(decode).toHaveCount(1);
  await expect(page.locator("html")).toHaveAttribute("lang", "en-US");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("One key for every model");
  await expect(decode).toHaveCount(0);
  await expect(page.locator(".hs > main").getByRole("link", { name: "Sign in and get an API key" })).toBeVisible();

  await page.getByRole("button", { name: "Switch to dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(seaFrame(page)).toHaveClass(/\bdark\b/);
  await expect(page.locator("[data-t]")).toHaveCount(0);

  await page.reload();
  await pageHeading(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("One key for every model");
  // back to the system's scheme: the page follows it again, and says so
  await page.getByRole("button", { name: "Switch to light" }).click();
  const said = page.getByRole("status").filter({ hasText: "Following system" });
  await expect.poll(() => said.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  await expect(page.locator("html")).not.toHaveAttribute("data-theme");
  expect(await violations()).toEqual([]);
});

test("each screen below the first loads as it nears the view, and plays only while it is seen", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    const name = screenChunk.exec(request.url())?.[1];
    if (name) asked.push(name);
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  // every screen has its place, in order, before any code has come
  expect(await sections(page)).toEqual(delivered);
  // the models screen lies within a view's height of the first, and the trust screen well below that does not; the
  // steps screen starts exactly a view's height below the first screen's end, at the edge of that margin
  await expect.poll(() => asked).toContain("models");
  expect(asked).not.toContain("trust");
  // the last screen is far below
  await expect(place(page, delivered.at(-1) as number).locator(".hfm")).toHaveCount(0);
  await expect(page.locator(".hfm2 .mr .mn").first()).toHaveText("gpt-5");

  await scrollTo(page, 3);
  // the models and steps chunks are both asked for at the top, in either order: which ones came is what counts
  await expect.poll(() => asked).toEqual(expect.arrayContaining(["models", "steps", "trust"]));
  const last = delivered.at(-1) as number;
  await shown(page, 3);
  await running(page);
  await setHidden(page, true);
  const hidden = (await loop(page)).frames;
  await pause(page);
  expect(await loop(page)).toMatchObject({ frames: hidden, pending: false });
  await setHidden(page, false);
  await expect.poll(async () => (await loop(page)).frames).toBeGreaterThan(hidden);

  // the island names the section being read
  await expect(page.locator(".isl")).toContainText("三步开始");

  // every screen's code comes once the reader has been down to it, each chunk once
  await scrollTo(page, last);
  await shown(page, last);
  // each screen's chunk is asked for exactly once
  const names = ["connect", "models", "steps", "trust", "faq", "bed"];
  await expect.poll(() => names.map((name) => asked.filter((one) => one === name).length)).toEqual(names.map(() => 1));

  // past every screen only the sea, the whole page's background, plays: one callback a frame
  await page.evaluate(() => {
    const scroller = document.querySelector(".hs") as HTMLElement;
    const below = document.createElement("div");
    below.style.height = "3000px";
    scroller.append(below);
    scroller.scrollTop = scroller.scrollHeight;
  });
  await expect.poll(() => callbacksPerFrame(page)).toBe(1);
});

// callbacksPerFrame is how many owners' callbacks the loop runs in a frame, over 30 frames.
const callbacksPerFrame = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const state = () => (window as unknown as { axiomFx: { state: { frames: number } } }).axiomFx.state.frames;
        let left = 31;
        let first = 0;
        const step = () => {
          if (left === 31) first = state();
          if (--left > 0) requestAnimationFrame(step);
          else resolve(Math.round((state() - first) / 30));
        };
        requestAnimationFrame(step);
      }),
  );

test("a model and a step are chosen from the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await scrollTo(page, 2);
  const second = page.locator(".hfm2 .mr").nth(1);
  await second.focus();
  await page.keyboard.press("Enter");
  await expect(second).toHaveClass(/\bon\b/);
  await expect(page.locator(".hfm2 .mr .mn").nth(1)).not.toHaveText("");
  await expect(page.locator(".hfm2 .mr[tabindex='0']")).toHaveCount(await page.locator(".hfm2 .mr").count());
  await expect(page.locator(".hfm3 .st[role='button']")).toHaveCount(3);
});

test("the models screen shows the call's failure, not the board's figures, when the models cannot be had", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockConsole(page);
  // after the usual mocks, so this answer is the one the page gets
  await page.route(/\/api\/console\/v1\/models(\?|$)/, (route) => route.fulfill({ status: 500, body: "{}" }));
  await page.goto(apps[0].url);
  await pageHeading(page);
  await scrollTo(page, 2);
  await expect(page.locator(".hfm2").getByRole("alert")).toBeVisible();
  await expect(page.locator(".hfm2 .mr")).toHaveCount(0);
  await expect(page.locator(".hfm2 .pick")).toHaveCount(0);
});

test("a screen whose code fails to arrive says so, and retrying reloads the page and loads it", async ({ page }) => {
  // the network is down for the chunk until the failure shows: the page asks for it twice, its module preload and the
  // import itself, so failing only the first request would fail the preload and let the import through
  let down = true;
  await page.route(/\/assets\/steps-screen-[\w-]+\.js$/, (route) =>
    down ? route.abort("internetdisconnected") : route.continue(),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await scrollTo(page, 3);
  const retry = place(page, 3).getByRole("button");
  await expect(retry).toBeVisible();
  down = false;
  await Promise.all([page.waitForEvent("load"), retry.click()]);
  await pageHeading(page);
  await scrollTo(page, 3);
  await shown(page, 3);
});

test("without the site's API address the steps say so rather than show an empty one saved", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockConsole(page, "usual", {
    site: { name: "Axiom", currency: "USD", key_prefix: "sk-ax-v1-", registration: "invite" },
  });
  await page.goto(apps[0].url);
  await pageHeading(page);
  await scrollTo(page, 3);
  await shown(page, 3);
  await expect(page.locator(".hfm3")).toContainText("本站 API 地址暂不可用");
  await expect(page.locator(".hfm3")).not.toContainText("已保存");
});

// The departure to the console's sign-in pages (port design §9): the pressed button breaks into tiles that stream to
// where the sign-in panel will be, and half a second after the press the browser goes to the button's page, whatever
// became of the picture on the way. Its code is there before the press.
const depart = /\/assets\/depart-[\w-]+\.js$/;
const signIn = siteSignIn;
// the header's way to register (the first screen's way on signs in)
const signUp = (page: Page) => page.getByRole("banner").getByRole("link", { name: "注册", exact: true });

// Policy violations of every document the tab shows, the website's and the one it goes to, kept in the test.
async function watchEveryPolicy(page: Page) {
  const seen: string[] = [];
  await page.exposeFunction("reportPolicy", (line: string) => seen.push(line));
  await page.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (e) =>
      (window as unknown as { reportPolicy: (line: string) => void }).reportPolicy(
        `${location.pathname} ${e.violatedDirective} ${e.blockedURI}`,
      ),
    ),
  );
  return seen;
}

// The sign-in documents the tab asks for.
function watchDeparture(page: Page) {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest() && /\/console\//.test(request.url())) asked.push(request.url());
  });
  return asked;
}

// Every animation plays whatever the system's motion setting (docs/frontend.md「动画」): the same cases run with reduced
// motion asked for and not, and must not differ.
const motionSettings = ["no-preference", "reduce"] as const;

for (const reducedMotion of motionSettings) {
  test(`pressing sign in before its page's code is in plays the departure, loaded before the press, and goes half a second later (${reducedMotion})`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await departOnly(page);
    const violations = await watchEveryPolicy(page);
    const loaded: string[] = [];
    page.on("request", (request) => {
      if (depart.test(request.url())) loaded.push(request.url());
    });
    await open(page);
    await running(page);
    // fetched once the first screen is drawn, so the press breaks the button on the next frame
    await expect.poll(() => loaded.length).toBe(1);
    // time stands still from before the press: only runFor moves it, so the deadline is measured from the press alone
    await page.clock.install();
    await pauseAhead(page, 100);
    const asked = watchDeparture(page);
    await signIn(page).click();
    const picture = page.locator(".tr > canvas[aria-hidden]:last-child");
    await expect(picture).toBeAttached();
    expect(loaded).toHaveLength(1);
    // The picture draws on the loop, which starts it when the browser reports the canvas in view, in real time and
    // not on the page's clock; the clock must not move before that, or its frames pass with nothing drawn and the
    // button stays as it was. The loop's observer was made first, so it has been told by the time this one is.
    await picture.evaluate((el) => new Promise<void>((seen) => new IntersectionObserver(() => seen()).observe(el)));
    await page.clock.runFor(150);
    await expect(signIn(page)).toBeHidden();
    await page.clock.runFor(340);
    expect(asked).toEqual([]);
    await page.clock.runFor(20);
    await expect(page).toHaveURL(/\/console\/sign-in$/);
    expect(violations).toEqual([]);
  });

  // The sea's pictures at two moments a second apart differ once its entrance is over: a sea whose callback runs but
  // draws nothing new would still count frames.
  test(`the sea draws a changing picture after its entrance (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.clock.install();
    await open(page);
    await running(page);
    await expect.poll(() => entrance(page)).toBe("done");
    await expectMovingNow(page, page.locator(".tr > canvas.sea:not(.cover)"));
  });
}

test("a press goes though neither its page's code nor the departure's ever comes", async ({ page }) => {
  const unhandled: string[] = [];
  page.on("pageerror", (error) => unhandled.push(error.message));
  await hang(page, depart);
  await departOnly(page);
  await open(page);
  await signUp(page).click();
  await expect(page).toHaveURL(/\/console\/register$/);
  await pageHeading(page);
  expect(unhandled).toEqual([]);
  // registering is an arrival too: its page takes the marker, leaving none for a later sign-in to decode on
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("axiom:arrival"))).toBeNull();
});

test("after a departure's navigation is stopped, the next press goes at once", async ({ page }) => {
  // held back before the page opens: the homepage asks for it once its first screen is drawn
  await departOnly(page);
  await open(page);
  await running(page);
  const asked = watchDeparture(page);
  await hang(page, /\/console\/sign-in$/);
  await signIn(page).click();
  await expect.poll(() => asked.length).toBe(1);
  // the browser's stop button, and a press on another way in straight after it
  await (await page.context().newCDPSession(page)).send("Page.stopLoading");
  await signUp(page).click();
  await expect(page).toHaveURL(/\/console\/register$/);
  expect(asked).toHaveLength(2);
});

test("a departure whose navigation is stopped puts the page back", async ({ page }) => {
  await departOnly(page);
  await open(page);
  await running(page);
  const asked = watchDeparture(page);
  await hang(page, /\/console\/sign-in$/);
  await signIn(page).click();
  await expect.poll(() => asked.length).toBe(1);
  await (await page.context().newCDPSession(page)).send("Page.stopLoading");
  await expect(signIn(page)).toBeVisible();
  await expect(page.locator(".tr > canvas[aria-hidden]:last-child")).not.toBeAttached();
});
