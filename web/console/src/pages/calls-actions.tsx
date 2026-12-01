import type { Schemas } from "@axiom/api";
import { siteQuery } from "@axiom/login";
import { ActionButton, ButtonRow } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { callCurl } from "./calls-curl";
import "../locales/lazy/calls";

type CopyState = "idle" | "copied" | "failed";

// A copy's result is worth showing for a moment; a failure stays until the next try.
function useCopy(text: string | undefined) {
  const [state, setState] = useState<CopyState>("idle");
  useEffect(() => {
    if (state !== "copied") return;
    const timer = setTimeout(() => setState("idle"), 3000);
    return () => clearTimeout(timer);
  }, [state]);
  const copy = () => {
    if (!text || !navigator.clipboard) return setState("failed");
    navigator.clipboard.writeText(text).then(
      () => setState("copied"),
      () => setState("failed"),
    );
  };
  return { state, copy };
}

// The buttons under a call's details: its request as a cURL line, the report that is not built yet, and, for a call
// that failed, the page that says which routes are healthy.
function CallActions({ call, t }: { call: Schemas["Call"]; t: TFunction }) {
  const site = useQuery(siteQuery);
  const curl = callCurl(call, site.data?.api_base_url ?? "");
  const { state, copy } = useCopy(curl);
  return (
    <ButtonRow>
      <ActionButton
        size="sm"
        disabled={!curl}
        aria-live="polite"
        title={t("callsBoard.detail.actions.curlHint")}
        onClick={copy}
      >
        {t(
          state === "copied"
            ? "callsBoard.detail.actions.curlCopied"
            : state === "failed"
              ? "callsBoard.detail.actions.curlFailed"
              : "callsBoard.detail.actions.copyCurl",
        )}
      </ActionButton>
      <ActionButton size="sm" disabled title={t("callsBoard.detail.actions.reportHint")}>
        {`${t("callsBoard.detail.actions.report")} · ${t("callsBoard.detail.actions.reportPending")}`}
      </ActionButton>
      {call.error_kind !== "" ? (
        <ActionButton size="sm" asChild>
          <Link to="/routing-presets">{t("callsBoard.detail.actions.routes")}</Link>
        </ActionButton>
      ) : null}
    </ButtonRow>
  );
}

// WithCallActions puts the actions at the end of the board's detail body, where the design has them: the board slice
// draws the detail and has no place for buttons that are built, so they are portalled into its body.
export function WithCallActions({ call, t, children }: { call: Schemas["Call"]; t: TFunction; children: ReactNode }) {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [body, setBody] = useState<Element | null>(null);
  useEffect(() => {
    const found = root?.querySelector(".lgd .lgdb") ?? null;
    setBody((prev) => (prev === found ? prev : found));
  });
  return (
    <div ref={setRoot}>
      {children}
      {body ? createPortal(<CallActions call={call} t={t} />, body) : null}
    </div>
  );
}
