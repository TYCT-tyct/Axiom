import { type KeyboardEvent, useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { type Language, languageNames } from "../i18n";
import { browserLanguage, languageChoices, recentLanguages } from "../language";
import { Glyph } from "./glyph";
import { Icon } from "./icon";
import s from "./language-list.module.css";
import { shared } from "./shared";

// Where a missing language is asked for: an address the site gives, or what the site does itself (opens its form).
export type Ask = string | (() => void);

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
