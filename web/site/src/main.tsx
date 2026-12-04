import "./main.css";
import { crossDocuments, prepareArrival } from "@axiom/fx";
import { startApp } from "@axiom/ui";
import { Home } from "./home";
import en from "./locales/en";
import zh from "./locales/zh";
import { modelPage } from "./model-pages/routes";

// The website has a few pages; a plain path switch keeps the console's router out of its bundle, and loading the others
// on demand keeps the AxApp shared stylesheet out of the public home page.
crossDocuments();
prepareArrival();
const path = window.location.pathname.replace(/\/+$/, "");
const page = /^\/docs(\/|$)/.test(path) ? "docs" : path.split("/").pop();
const modelsPage = modelPage(window.location.pathname);
if (modelsPage) {
  void modelsPage().then((app) => startApp("site", { zh, en }, app));
} else if (/^\/models(\/|$)/.test(window.location.pathname)) {
  void import("./models").then(({ Models }) => startApp("site", { zh, en }, <Models />));
} else if (page === "docs" || page === "terms" || page === "privacy") {
  void import("./home/reserved").then(({ Reserved }) => startApp("site", { zh, en }, <Reserved kind={page} />));
} else {
  startApp("site", { zh, en }, <Home />);
}
