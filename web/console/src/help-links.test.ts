import { describe, expect, it } from "vitest";
import { externalLink, helpLinkValues } from "./help-links";

describe("helpLinkValues", () => {
  it("opens the site's own docs and hides the other two while the site sets none", () => {
    expect(helpLinkValues({}, "https://console.example")).toEqual({
      to_docs: "https://console.example/docs",
      hide_docs: false,
      to_status: "",
      hide_status: true,
      to_contact: "",
      hide_contact: true,
    });
  });

  it("is the same before the site has answered", () => {
    expect(helpLinkValues(undefined, "https://console.example")).toMatchObject({
      to_docs: "https://console.example/docs",
      hide_status: true,
      hide_contact: true,
    });
  });

  it("follows the addresses the site sets", () => {
    expect(
      helpLinkValues(
        {
          docs_url: "https://docs.example",
          status_url: "https://status.example",
          contact_url: "mailto:help@example.com",
        },
        "https://console.example",
      ),
    ).toEqual({
      to_docs: "https://docs.example",
      hide_docs: false,
      to_status: "https://status.example",
      hide_status: false,
      to_contact: "mailto:help@example.com",
      hide_contact: false,
    });
  });
});

describe("externalLink", () => {
  it.each([
    ["https://docs.example", { target: "_blank", rel: "noopener noreferrer" }],
    ["mailto:help@example.com", {}],
    ["/models", undefined],
    ["javascript:alert(1)", undefined],
    [undefined, undefined],
  ])("%s", (href, expected) => {
    expect(externalLink(href)).toEqual(expected);
  });
});
