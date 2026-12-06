import Desktop from "@axiom/boards/AxApp/regions/Prefs";
import DesktopEn from "@axiom/boards/AxApp/regions/Prefs.en";
import DesktopZh from "@axiom/boards/AxApp/regions/Prefs.zh";
import Phone from "@axiom/boards/AxAppPhone/regions/Prefs";
import PhoneEn from "@axiom/boards/AxAppPhone/regions/Prefs.en";
import PhoneZh from "@axiom/boards/AxAppPhone/regions/Prefs.zh";
import { siteQuery } from "@axiom/login";
import { LanguageSelect, LookIcon, SegmentedControl, SelectBox, Switch, usePageTitle, usePreferences } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { chooseDisplay, densities, useDisplayPreferences } from "../display-preferences";
import { helpLinkValues } from "../help-links";
import { boardPageStyle, makeBoardT, useEnglish, useWide } from "./account-board";
import { zoneChoices } from "./settings-data";
import "../locales/lazy/settings";

const themes = ["system", "light", "dark"] as const;

// 外观和语言 (the board's own page of the account level): what only this browser keeps. The theme, the language and the
// display choices apply at once. The board draws the language as two buttons and the zone as a picker of five; the page
// keeps the language list the account menu opens (the site offers more than two) and the zones the settings offered.
export default function Preferences() {
  const { t, i18n } = useTranslation();
  const wide = useWide();
  const english = useEnglish();
  const { theme, chooseTheme } = usePreferences();
  const display = useDisplayPreferences();
  const site = useQuery(siteQuery);
  usePageTitle(t("nav.preferences"));
  const Region = wide ? Desktop : Phone;
  // The zone's hint also says what the zone does not move: the daily statistics stay on UTC days.
  const boardT = makeBoardT(english, wide ? DesktopEn : PhoneEn, wide ? DesktopZh : PhoneZh, {
    mad336f7791: t("settings.appearance.zoneHint"),
  });
  const zones = zoneChoices(t, i18n.language, new Date());
  return (
    <Region
      t={boardT}
      values={{ pageStyle: boardPageStyle(wide, { first: true, last: true }) }}
      look={
        <SegmentedControl
          label={t("settings.appearance.themeTitle")}
          value={theme}
          options={themes.map((value) => ({
            value,
            label: t(`settings.appearance.${value}`),
            mark: <LookIcon look={value} />,
          }))}
          onChange={chooseTheme}
        />
      }
      language={<LanguageSelect ask={helpLinkValues(site.data, window.location.origin).to_contact || undefined} />}
      zone={
        <SelectBox
          label={t("settings.appearance.zoneLabel")}
          value={display.timeZone}
          options={zones.map(({ key, label }) => ({ value: key, label }))}
          onChange={(timeZone) => chooseDisplay({ timeZone })}
        />
      }
      icons={
        <Switch
          label={t("settings.appearance.pathIconsTitle")}
          checked={display.pathIcons}
          onChange={(pathIcons) => chooseDisplay({ pathIcons })}
        />
      }
      density={
        <SegmentedControl
          label={t("settings.appearance.densityTitle")}
          value={display.density}
          options={densities.map((value) => ({ value, label: t(`settings.appearance.${value}`) }))}
          onChange={(density) => chooseDisplay({ density })}
        />
      }
    />
  );
}
