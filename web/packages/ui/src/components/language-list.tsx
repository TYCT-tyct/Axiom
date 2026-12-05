import { type KeyboardEvent, useEffect, useId, useReducer, useRef } from "react";
import { useTranslation } from "react-i18next";
import { type MenuState, menuStep } from "../account-menu-state";
import { board } from "../board-classes";
import { classes } from "../classes";
import { type Language, languageNames } from "../i18n";
import { browserLanguage, languageChoices, recentLanguages, switchLanguage } from "../language";
import { Glyph } from "./glyph";
import { Icon } from "./icon";
import s from "./language-list.module.css";
import { Popover } from "./popover";
import { shared } from "./shared";

// Where a missing language is asked for: an address the site gives, or what the site does itself (opens its form).
export type Ask = string | (() => void);

// LanguageSelect is the language on the 外观和语言 settings page (topbar design 「语言列表」): one select showing the
// page's language, which opens the same list as the account menu's and the guest's button; on a phone it is a sheet
// from the bottom. A language added later needs no change here.
export function LanguageSelect({ ask }: { ask?: Ask }) {
  const { t, i18n } = useTranslation("common");
  const language = i18n.language as Language;
  return (
    <Popover
      label={t("preferences.language")}
      align="end"
      sheet
      trigger={(props) => (
        <button
          type="button"
          className={classes(board.qin, s.select)}
          aria-label={t("preferences.chooseLanguage", { name: languageNames[language] })}
          {...props}
        >
          <span data-rewrite="roll">{languageNames[language]}</span>
          <Icon name="down" />
        </button>
      )}
    >
      {(close) => <LanguagePanel ask={ask} language={language} close={close} />}
    </Popover>
  );
}

// LanguagePanel is the list in a panel of its own (the guest's button, the phone's menu, the settings' select): a pick
// closes it and switches from the page's language; Escape closes it.
export function LanguagePanel({ ask, language, close }: { ask?: Ask; language: Language; close: () => void }) {
  const [state, step] = useReducer(menuStep, { view: "languages", query: "", at: 0 } as MenuState);
  return (
    <div className={s.panel}>
      <LanguageList
        query={state?.query ?? ""}
        at={state?.at ?? 0}
        ask={
          typeof ask === "function"
            ? () => {
                close();
                ask();
              }
            : ask
        }
        onQuery={(query) => step({ type: "query", query })}
        onMove={(by, count) => step({ type: "move", by, count })}
        onEscape={close}
        onPick={(picked) => {
          close();
          switchLanguage(picked, language);
        }}
      />
    </div>
  );
}

type ListProps = {
  query: string;
  at: number;
  onQuery: (query: string) => void;
  onMove: (by: number, count: number) => void;
  onPick: (language: Language) => void;
  onEscape: () => void;
  ask?: Ask;
};

// LanguageList is the language panel's body (topbar board): the cursor is already in the search, which matches a
// language's own name, its name in the page's language or its code; the suggestions (the page's language, the
// browser's, the ones used before) come first, then every other language; ↑↓ move, Enter picks, Escape is the
// caller's (back, or close). The last row asks for a language that is missing, where the site has somewhere to ask.
export function LanguageList({ query, at, onQuery, onMove, onPick, onEscape, ask }: ListProps) {
  const { t, i18n } = useTranslation("common");
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const current = i18n.language as Language;
  const named = (language: Language) => t(`preferences.languageNames.${language}`);
  const { suggested, rest } = languageChoices(query, current, browserLanguage(), recentLanguages(), named);
  const rows = [...suggested, ...rest];
  useEffect(() => input.current?.focus({ preventScroll: true }), []);
  const row = (language: Language) => (
    <Row
      key={language}
      id={`${id}-${language}`}
      language={language}
      other={named(language)}
      current={language === current}
      highlighted={rows.indexOf(language) === at}
      onPick={onPick}
    />
  );
  return (
    <>
      <label className={s.search}>
        <Glyph name="search" />
        <input
          className={shared.bareInput}
          ref={input}
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={rows[at] ? `${id}-${rows[at]}` : undefined}
          aria-label={t("preferences.searchLanguages")}
          placeholder={t("preferences.searchLanguages")}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={(event) => listKeys(event, rows, { at, onMove, onPick, onEscape })}
        />
      </label>
      <div id={`${id}-list`} role="listbox" aria-label={t("preferences.language")} className={s.list}>
        {rows.length === 0 ? <p className={s.none}>{t("preferences.noLanguage", { query: query.trim() })}</p> : null}
        {!query.trim() && suggested.length ? <span className={s.group}>{t("preferences.suggested")}</span> : null}
        {suggested.map(row)}
        {!query.trim() && rest.length ? <span className={s.group}>{t("preferences.allLanguages")}</span> : null}
        {rest.map(row)}
      </div>
      {typeof ask === "string" ? (
        <a className={s.ask} href={ask} target="_blank" rel="noopener noreferrer">
          {t("preferences.askLanguage")}
        </a>
      ) : ask ? (
        <button type="button" className={s.askButton} onClick={ask}>
          {t("preferences.askLanguage")}
        </button>
      ) : null}
    </>
  );
}

// The search box's keys move the highlight, pick the highlighted language and step back; the rest are typing.
function listKeys(
  event: KeyboardEvent,
  rows: Language[],
  list: Pick<ListProps, "at" | "onMove" | "onPick" | "onEscape">,
) {
  const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  const picked = rows[list.at];
  if (by) list.onMove(by, rows.length);
  else if (event.key === "Enter" && picked) list.onPick(picked);
  else if (event.key === "Escape") list.onEscape();
  else return;
  event.preventDefault();
  event.stopPropagation();
}

// A language in the list: its own name, and below it its name in the page's language where that differs.
function Row({
  id,
  language,
  other,
  current,
  highlighted,
  onPick,
}: {
  id: string;
  language: Language;
  other: string;
  current: boolean;
  highlighted: boolean;
  onPick: (language: Language) => void;
}) {
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the keys are the search box's, which keeps focus (aria-activedescendant).
    <div
      id={id}
      role="option"
      tabIndex={-1}
      aria-selected={current}
      data-at={highlighted || undefined}
      className={s.row}
      onClick={() => onPick(language)}
    >
      <span className={s.names}>
        <span lang={language === "zh" ? "zh-CN" : "en"} className={s.name}>
          {languageNames[language]}
        </span>
        {other !== languageNames[language] ? <span className={s.other}>{other}</span> : null}
      </span>
      {current ? <Icon name="check" /> : null}
    </div>
  );
}
