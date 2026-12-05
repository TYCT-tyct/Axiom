import type { Page } from "@playwright/test";

// The errors the page logs to its console or throws, collected as they happen.
export function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

// The 401 the session read draws for a guest is the browser's own report of a response, not an error of the page: the
// website reads the session to tell a guest from a member (the browser's language bubble). guestSessionErrors watches
// the page's responses and returns a filter that takes out of the collected errors one 401 report for each 401 the
// session endpoint answered, and nothing else: a 401 from any other address, or any other error, stays.
export function guestSessionErrors(page: Page) {
  const denied: string[] = [];
  page.on("response", (response) => {
    if (response.status() === 401) denied.push(new URL(response.url()).pathname);
  });
  return (errors: readonly string[]) => {
    let allowed = denied.filter((path) => path === "/api/console/v1/session").length;
    const others = denied.filter((path) => path !== "/api/console/v1/session");
    const left = errors.filter((error) => {
      if (allowed > 0 && error.includes("status of 401")) {
        allowed -= 1;
        return false;
      }
      return true;
    });
    return [...left, ...others.map((path) => `401 from ${path}`)];
  };
}

// Some private modes, and blocked site data, make even reading the storage throw.
export function blockStorage(page: Page, storage: "localStorage" | "sessionStorage") {
  return page.addInitScript((name) => {
    Object.defineProperty(window, name, {
      get: () => {
        throw new DOMException("The site's data is blocked", "SecurityError");
      },
    });
  }, storage);
}
