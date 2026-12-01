import i18next from "i18next";

// A page's words, added to the console's catalog in both languages when the page's code loads, so the first screen
// carries only the shell's and the first page's (docs/frontend.md「前端性能指标」). Every module that shows a message
// of a page imports that page's module in this folder; lazy.test.ts finds the ones that do not.
// i18next has no store to add to before init, and a page's module may load first (the first page is preloaded while
// the app starts), so a bundle that arrives early waits for init.
export function registerMessages(zh: object, en: object) {
  const add = () => {
    i18next.addResourceBundle("zh", "console", zh, true);
    i18next.addResourceBundle("en", "console", en, true);
  };
  if (i18next.isInitialized) {
    add();
  } else {
    i18next.on("initialized", add);
  }
}
