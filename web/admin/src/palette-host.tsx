import { CommandPalette, paletteText } from "@axiom/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { usePaletteSections } from "./palette";

// The command palette with its sources, apart from the layout so that the first screen does not carry them: the layout
// loads this when the palette is first opened, and keeps it mounted after that.
export default function PaletteHost({
  open,
  onOpenChange,
  nav,
  signOut,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nav: Parameters<typeof usePaletteSections>[0];
  signOut: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const sections = usePaletteSections(nav, signOut, open, query);
  return (
    <CommandPalette
      open={open}
      onOpenChange={onOpenChange}
      sections={sections}
      text={paletteText(t)}
      onQuery={setQuery}
    />
  );
}
