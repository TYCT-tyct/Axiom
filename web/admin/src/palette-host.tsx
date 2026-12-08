import { paletteText } from "@axiom/ui";
import { CommandPalette } from "@axiom/ui/command-palette";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { usePaletteSections } from "./palette";

// The command palette with its sources, apart from the layout so that the first screen does not carry them: the layout
// loads this when the palette is first opened, and keeps it mounted after that. The layout owns the shortcut and the
// recent pages, so the first press and the pages visited before it are not lost.
export default function PaletteHost({
  open,
  onOpenChange,
  nav,
  signOut,
  recent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nav: Parameters<typeof usePaletteSections>[0];
  signOut: () => void;
  recent: readonly string[];
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const sections = usePaletteSections(nav, signOut, open, query, recent);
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
